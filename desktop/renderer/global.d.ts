import type { BridgeEvent } from '@workspace/session-core';

declare global {
  interface Window {
    /** Exposed by electron/preload.ts via contextBridge. */
    sessionAgent: {
      invoke(method: string, args: unknown[]): Promise<unknown>;
      onEvent(handler: (event: BridgeEvent) => void): () => void;
    };
  }
}

export {};
