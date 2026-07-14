import { ipcMain, webContents } from 'electron';
import type { BridgeEvent, DesktopBridge } from '@workspace/session-core';

const INVOKE_CHANNEL = 'session:invoke';
const EVENT_CHANNEL = 'session:event';

/**
 * Methods on the bridge that may be invoked from the renderer. `subscribe` is
 * intentionally excluded — events flow the other way, pushed to every window.
 */
const ALLOWED_METHODS = new Set<string>([
  'getEnvironment',
  'getSettings',
  'updateSettings',
  'getPermissions',
  'requestPermission',
  'listSessions',
  'getSession',
  'startSession',
  'pauseSession',
  'resumeSession',
  'stopSession',
  'deleteSession',
  'triggerCapture',
  'generateArtifacts',
  'regenerateArtifacts',
  'updateArtifact',
  'createArtifact',
  'renameArtifact',
  'deleteArtifact',
  'updateNote',
  'sendAgentMessage',
  'undoArtifactRevision',
  'exportArtifact',
]);

type InvokableBridge = Record<
  string,
  (...args: unknown[]) => unknown | Promise<unknown>
>;

/**
 * Wires the bridge to IPC and returns a disposer. All method calls arrive on a
 * single `session:invoke` channel and all live events are broadcast on
 * `session:event`.
 */
export function registerBridgeIpc(bridge: DesktopBridge): () => void {
  ipcMain.handle(
    INVOKE_CHANNEL,
    async (_event, method: string, args: unknown[]) => {
      if (!ALLOWED_METHODS.has(method)) {
        throw new Error(`Unknown bridge method: ${method}`);
      }
      const fn = (bridge as unknown as InvokableBridge)[method];
      return await fn.apply(bridge, Array.isArray(args) ? args : []);
    },
  );

  const unsubscribe = bridge.subscribe((event: BridgeEvent) => {
    for (const contents of webContents.getAllWebContents()) {
      if (!contents.isDestroyed()) contents.send(EVENT_CHANNEL, event);
    }
  });

  return () => {
    ipcMain.removeHandler(INVOKE_CHANNEL);
    unsubscribe();
  };
}
