import { join } from "node:path";
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import {
  app,
  BrowserWindow,
  globalShortcut,
  Menu,
  nativeImage,
  screen,
  Tray,
} from "electron";

import { MockAIProvider, type BridgeEvent } from "@workspace/session-core";

import { CodexAIProvider } from "./adapters/codex-ai-provider";
import {
  MockCaptureProvider,
  MockCursorProvider,
  MockTranscriptProvider,
} from "./adapters/mock-providers";
import { ElectronDesktopBridge } from "./desktop-bridge";
import { registerBridgeIpc } from "./ipc";
import { MacPermissionsController } from "./permissions";
import { SqliteSessionStore } from "./store/sqlite-store";

let mainWindow: BrowserWindow | null = null;
let indicatorWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let bridge: ElectronDesktopBridge | null = null;
let disposeIpc: (() => void) | null = null;
let activeSessionId: string | null = null;

const RENDERER_DEV_URL = process.env.ELECTRON_RENDERER_URL;

app.setName("Cursor Note");

function migrateLegacySessionStore(): void {
  const currentDirectory = app.getPath("userData");
  const currentDatabase = join(currentDirectory, "sessions.db");
  const currentSize = existsSync(currentDatabase)
    ? statSync(currentDatabase).size
    : 0;
  if (currentSize > 4096) return;

  const appData = app.getPath("appData");
  const candidates = [
    join(appData, "@workspace", "session-agent-desktop", "sessions.db"),
    join(appData, "Session Capture Agent", "sessions.db"),
    join(appData, "Electron", "sessions.db"),
  ].filter((path) => existsSync(path) && statSync(path).size > currentSize);
  const source = candidates.sort(
    (a, b) => statSync(b).size - statSync(a).size,
  )[0];
  if (!source) return;

  mkdirSync(currentDirectory, { recursive: true });
  for (const suffix of ["", "-wal", "-shm"]) {
    const sourceFile = `${source}${suffix}`;
    if (existsSync(sourceFile))
      copyFileSync(sourceFile, `${currentDatabase}${suffix}`);
  }
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

function createMainWindow(): void {
  if (mainWindow) {
    mainWindow.show();
    return;
  }
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: "Cursor Note",
    titleBarStyle: "hiddenInset",
    backgroundColor: "#f8fafc",
    show: false,
    webPreferences: {
      preload: join(app.getAppPath(), "dist-electron", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  if (RENDERER_DEV_URL) {
    void mainWindow.loadURL(RENDERER_DEV_URL);
  } else {
    void mainWindow.loadFile(
      join(app.getAppPath(), "dist", "renderer", "index.html"),
    );
  }
}

const INDICATOR_HTML = `<!doctype html><html><head><meta charset="utf-8" />
<style>
  html,body{margin:0;height:100%;background:transparent;overflow:hidden;
    font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif}
  .pill{display:flex;align-items:center;gap:8px;height:44px;padding:0 16px;
    border-radius:22px;background:rgba(15,23,42,.94);color:#fff;font-size:13px;
    font-weight:600;-webkit-app-region:drag;user-select:none}
  .dot{width:10px;height:10px;border-radius:50%;background:#ef4444;
    animation:pulse 1.5s infinite}
  @keyframes pulse{0%{box-shadow:0 0 0 0 rgba(239,68,68,.6)}
    70%{box-shadow:0 0 0 8px rgba(239,68,68,0)}
    100%{box-shadow:0 0 0 0 rgba(239,68,68,0)}}
</style></head>
<body><div class="pill"><span class="dot"></span>Recording session</div></body></html>`;

function createIndicatorWindow(): void {
  indicatorWindow = new BrowserWindow({
    width: 190,
    height: 44,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    show: false,
    hasShadow: false,
  });
  indicatorWindow.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
  });
  void indicatorWindow.loadURL(
    "data:text/html;charset=utf-8," + encodeURIComponent(INDICATOR_HTML),
  );
  indicatorWindow.on("closed", () => {
    indicatorWindow = null;
  });
}

function showIndicator(): void {
  if (!indicatorWindow) createIndicatorWindow();
  const { workArea } = screen.getPrimaryDisplay();
  indicatorWindow?.setPosition(
    Math.round(workArea.x + workArea.width / 2 - 95),
    workArea.y + 12,
  );
  indicatorWindow?.showInactive();
}

function hideIndicator(): void {
  indicatorWindow?.hide();
}

// ---------------------------------------------------------------------------
// Tray (menu-bar) + global hotkey
// ---------------------------------------------------------------------------

function createTray(): void {
  tray = new Tray(nativeImage.createEmpty());
  updateTray();
  tray.on("click", () => tray?.popUpContextMenu());
}

function updateTray(): void {
  if (!tray) return;
  const running = activeSessionId != null;
  tray.setTitle(running ? "  ● Recording" : "  ◎ Session");
  tray.setToolTip("Cursor Note");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: running ? "Stop session" : "Start session",
        click: () => void toggleSession(),
      },
      { label: "Open window", click: () => createMainWindow() },
      { type: "separator" },
      { label: "Quit", role: "quit" },
    ]),
  );
}

async function toggleSession(): Promise<void> {
  if (!bridge) return;
  try {
    if (activeSessionId) {
      await bridge.stopSession(activeSessionId);
    } else {
      await bridge.startSession({ mode: "bug_report" });
      createMainWindow();
    }
  } catch (err) {
    console.error("[main] toggleSession failed:", err);
  }
}

/** Converts a display hotkey like "⌥⌘S" into an Electron accelerator. */
function toAccelerator(hotkey: string): string {
  return hotkey
    .replace(/⌘/g, "Command+")
    .replace(/⌥/g, "Alt+")
    .replace(/⌃/g, "Control+")
    .replace(/⇧/g, "Shift+")
    .replace(/\s+/g, "")
    .replace(/\+$/, "");
}

function handleBridgeEvent(event: BridgeEvent): void {
  if (event.type !== "session.state") return;
  const status = event.session.status;
  const live =
    status === "starting" ||
    status === "active" ||
    status === "paused" ||
    status === "processing";
  if (live) {
    activeSessionId = event.sessionId;
    showIndicator();
  } else {
    if (activeSessionId === event.sessionId) activeSessionId = null;
    hideIndicator();
  }
  updateTray();
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

app.whenReady().then(async () => {
  migrateLegacySessionStore();
  const store = new SqliteSessionStore(
    join(app.getPath("userData"), "sessions.db"),
  );
  const mockAI = new MockAIProvider();
  const ai =
    process.env.CURSORNOTE_AGENT_PROVIDER === "mock"
      ? mockAI
      : new CodexAIProvider({
          workingDirectory: join(app.getPath("userData"), "agent-runtime"),
          fallback: mockAI,
          model: process.env.CURSORNOTE_CODEX_MODEL,
          onFallback: (error) => {
            console.warn(`[agent] ${error.code}; using the local fallback`);
          },
        });
  bridge = new ElectronDesktopBridge({
    store,
    ai,
    capture: new MockCaptureProvider(),
    transcript: new MockTranscriptProvider(),
    cursor: new MockCursorProvider(),
    permissions: new MacPermissionsController(),
    appVersion: app.getVersion(),
    platform: process.platform,
  });
  await bridge.init();

  disposeIpc = registerBridgeIpc(bridge);
  bridge.subscribe(handleBridgeEvent);

  createMainWindow();
  createTray();

  const settings = await bridge.getSettings();
  const accelerator = toAccelerator(settings.hotkey);
  if (accelerator) {
    const ok = globalShortcut.register(accelerator, () => void toggleSession());
    if (!ok)
      console.warn("[main] failed to register global shortcut", accelerator);
  }

  app.on("activate", () => createMainWindow());
});

// Keep running in the menu bar when all windows are closed (macOS behavior).
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  bridge?.flush();
  globalShortcut.unregisterAll();
  disposeIpc?.();
});
