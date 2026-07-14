import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SessionAgentApp } from '@workspace/session-ui';
import { createElectronBridge } from './electron-bridge';
import './index.css';

/**
 * Desktop renderer entry point.
 *
 * This is the SAME renderer that runs in the Replit preview — the only
 * difference is the bridge: here we inject the Electron-backed bridge, which
 * forwards every call to the main process over IPC (see electron/ipc.ts).
 */
const bridge = createElectronBridge();

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root was not found in index.html');
}

createRoot(container).render(
  <StrictMode>
    <SessionAgentApp bridge={bridge} />
  </StrictMode>,
);
