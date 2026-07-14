# Cursor Note — macOS Desktop (Electron)

The runnable desktop target. It uses the **same React renderer** as the
Replit preview (`@workspace/session-ui`), but instead of the in-memory mock it is
backed by a real Electron bridge: SQLite storage, a global hotkey, a menu-bar
tray, a floating recording indicator, and a capture **provider seam** ready for
native macOS modules.

> **Why this can't run on Replit:** Replit's container is Linux and cannot build
> or launch Electron or the `better-sqlite3` native addon. This package is
> authored here and **built + run on your Mac**. Everything is typechecked in CI;
> the native pieces are verified locally.

## Architecture

```
                    ┌──────────────────────────────┐
   @workspace/      │        SessionAgentApp        │   one renderer,
   session-ui  ───▶ │  (screens, hooks, bridge ctx) │   two bridges
                    └───────────────┬──────────────┘
                                    │ DesktopBridge (the seam)
              ┌─────────────────────┴────────────────────┐
              ▼                                           ▼
   MockDesktopBridge (preview)              ElectronDesktopBridge (this app)
   in-memory, scripted demo                 IPC ─▶ main process:
                                              • SqliteSessionStore (durable)
                                              • CodexAIProvider (ChatGPT sign-in)
                                              • Capture/Transcript/Cursor providers
```

- **Renderer** (`renderer/`) — mounts `SessionAgentApp` and injects
  `createElectronBridge()`, a thin proxy that forwards every `DesktopBridge`
  call to the main process over one IPC channel and receives live events back.
- **Main** (`electron/`) — owns `ElectronDesktopBridge`, which runs the same
  pipeline as the preview (moment detection → evidence + note candidates →
  review artifacts) but sources capture from injected providers and persists
  every session to SQLite.
- **AI provider** (`electron/adapters/codex-ai-provider.ts`) — runs the bundled
  official Codex client with the user's existing **Sign in with ChatGPT**
  session. Requests are ephemeral, schema-constrained, tool-free, and run in an
  empty read-only directory. Authentication or CLI availability failures use a
  visible local fallback; unsafe or malformed model output never does.
- **Capture provider seam** (`electron/adapters/`) — `mock-providers.ts` works
  with zero permissions and replays the scripted scenario as if it were live
  STT. `macos-native.ts` marks exactly where the native capture modules plug in.

## First-time setup (macOS)

The workspace allows Electron and `better-sqlite3` to run their required native
install scripts. On a Mac, a normal workspace install downloads the Electron
runtime and the matching SQLite binding:

```bash
# from the repo root
pnpm install
pnpm --filter @workspace/session-agent-desktop rebuild:native

# one-time account setup; uses the Codex allowance in your ChatGPT plan
pnpm --dir desktop exec codex login
pnpm --dir desktop exec codex login status
```

The native rebuild compiles `better-sqlite3` against Electron 30.5.1 rather
than the host Node ABI. Repeat it if you wipe `node_modules` or change Electron.

## Run

```bash
# dev: bundles main+preload, starts the Vite renderer, launches Electron
pnpm --filter @workspace/session-agent-desktop dev

# production build (renderer + main) then start
pnpm --filter @workspace/session-agent-desktop build
pnpm --filter @workspace/session-agent-desktop start
```

- **Global hotkey:** the shortcut in Settings (default `⌥⌘S`) starts/stops a
  session from anywhere.
- **Menu bar:** a tray item shows recording state and offers Start/Stop/Open/Quit.
- **Recording indicator:** a floating pill appears while a session is live.
- **Storage:** sessions live in a SQLite DB under Electron's `userData`
  directory and survive restarts.
- **Agent authentication:** the desktop app reuses the local Codex "Sign in
  with ChatGPT" session. No OpenAI API key is required. Set
  `CURSORNOTE_AGENT_PROVIDER=mock` only when you deliberately want the offline
  deterministic provider.
- **Preview boundary:** the browser/Tailscale preview always stays mocked; it
  cannot access desktop credentials.

## Typecheck

```bash
pnpm --filter @workspace/session-agent-desktop typecheck
```

This runs in the workspace like any other package and does **not** require the
native builds (it uses the bundled type declarations), so it passes on Replit.

## Capture modes

| Mode | Screen / screenshots | Transcript | Cursor + clicks |
| --- | --- | --- | --- |
| **Mock** (default) | `generateScreenshot` fixtures | scripted scenario replayed on a timer | synthetic drift |
| **Native** (roadmap) | ScreenCaptureKit | Speech.framework (on-device) | Accessibility API / CGEventTap |

Mock mode makes the whole desktop app demoable on a real Mac with no
permissions. It exercises the real IPC, storage, tray, hotkey, indicator, and
review pipeline — only the raw capture inputs are simulated.

## Native capture roadmap

`electron/adapters/macos-native.ts` implements the `CaptureProvider`,
`TranscriptProvider`, and `CursorProvider` interfaces but throws
"not implemented". Wiring the real modules in is a **one-line swap in
`electron/main.ts`** (construct the `Mac*` providers instead of the `Mock*`
ones). Each requires a native module that must be built and verified on macOS:

1. **Screen capture — ScreenCaptureKit.** `SCStream` / `SCScreenshotManager`
   for full-frame + cropped screenshots. Requires the **Screen Recording**
   permission (queried in `permissions.ts`).
2. **Transcript — Speech.framework.** `SFSpeechRecognizer` on-device recognition
   over mic audio. Requires **Microphone** + Speech Recognition permissions.
   This is also where `AIProvider` would move from mock to a real model.
3. **Cursor + clicks — Accessibility.** A `CGEventTap` for global mouse
   position/clicks and `AXUIElement` for the element under the cursor. Requires
   the **Accessibility** permission (queried in `permissions.ts`).

Permissions are already surfaced end-to-end: `permissions.ts` reads real macOS
status and deep-links to the correct System Settings panes; the onboarding
screen drives them through the bridge.

## Packaging (later)

Not included in the MVP. Add `electron-builder` (or `@electron/forge`) with
hardened-runtime entitlements for Screen Recording / Microphone / Accessibility,
plus notarization, when you're ready to distribute a `.app`/`.dmg`.
