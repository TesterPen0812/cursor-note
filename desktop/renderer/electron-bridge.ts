import type { BridgeEventHandler, DesktopBridge } from '@workspace/session-core';

/**
 * Renderer-side DesktopBridge.
 *
 * Every method is a thin proxy that forwards to the main process over the
 * `window.sessionAgent` channel exposed by preload.ts. Live events flow the
 * other way: the main process pushes BridgeEvents which `subscribe` receives.
 * The renderer never touches Electron, Node, or native APIs directly.
 */

// The IPC boundary is untyped by nature; we re-assert the DesktopBridge types
// at the call sites via the returned object's annotation.
function invoke(method: string, args: unknown[] = []): Promise<any> {
  return window.sessionAgent.invoke(method, args) as Promise<any>;
}

export function createElectronBridge(): DesktopBridge {
  return {
    getEnvironment: () => invoke('getEnvironment'),
    getSettings: () => invoke('getSettings'),
    updateSettings: (patch) => invoke('updateSettings', [patch]),
    getPermissions: () => invoke('getPermissions'),
    requestPermission: (kind) => invoke('requestPermission', [kind]),
    listSessions: () => invoke('listSessions'),
    getSession: (id) => invoke('getSession', [id]),
    startSession: (opts) => invoke('startSession', [opts]),
    pauseSession: (id) => invoke('pauseSession', [id]),
    resumeSession: (id) => invoke('resumeSession', [id]),
    stopSession: (id) => invoke('stopSession', [id]),
    deleteSession: (id) => invoke('deleteSession', [id]),
    triggerCapture: (id, reason) => invoke('triggerCapture', [id, reason]),
    generateArtifacts: (id) => invoke('generateArtifacts', [id]),
    regenerateArtifacts: (id) => invoke('regenerateArtifacts', [id]),
    updateArtifact: (sessionId, artifactId, markdown) =>
      invoke('updateArtifact', [sessionId, artifactId, markdown]),
    createArtifact: (sessionId, input) =>
      invoke('createArtifact', [sessionId, input]),
    renameArtifact: (sessionId, artifactId, title) =>
      invoke('renameArtifact', [sessionId, artifactId, title]),
    deleteArtifact: (sessionId, artifactId) =>
      invoke('deleteArtifact', [sessionId, artifactId]),
    updateNote: (sessionId, noteId, patch) =>
      invoke('updateNote', [sessionId, noteId, patch]),
    sendAgentMessage: (sessionId, text, context) =>
      invoke('sendAgentMessage', [sessionId, text, context]),
    undoArtifactRevision: (sessionId, revisionId) =>
      invoke('undoArtifactRevision', [sessionId, revisionId]),
    exportArtifact: (sessionId, artifactId, format) =>
      invoke('exportArtifact', [sessionId, artifactId, format]),
    subscribe: (handler: BridgeEventHandler) =>
      window.sessionAgent.onEvent(handler),
  };
}
