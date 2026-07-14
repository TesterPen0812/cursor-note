import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type { BridgeEvent } from '@workspace/session-core';

const INVOKE_CHANNEL = 'session:invoke';
const EVENT_CHANNEL = 'session:event';

/**
 * The ONLY surface exposed to the renderer. The renderer's DesktopBridge proxy
 * (renderer/electron-bridge.ts) is built entirely on these two functions.
 */
contextBridge.exposeInMainWorld('sessionAgent', {
  invoke: (method: string, args: unknown[]) =>
    ipcRenderer.invoke(INVOKE_CHANNEL, method, args),
  onEvent: (handler: (event: BridgeEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: BridgeEvent) =>
      handler(payload);
    ipcRenderer.on(EVENT_CHANNEL, listener);
    return () => ipcRenderer.removeListener(EVENT_CHANNEL, listener);
  },
});
