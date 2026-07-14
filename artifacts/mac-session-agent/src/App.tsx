import { MockDesktopBridge, SessionAgentApp } from '@workspace/session-ui';

/**
 * Replit preview entry point.
 *
 * The exact same renderer runs in the macOS desktop app — the only difference
 * is which DesktopBridge implementation is injected. Here we use the in-memory
 * MockDesktopBridge (scripted live session + seeded history, mock AI). On
 * desktop, an Electron-backed bridge is injected instead.
 */
const bridge = new MockDesktopBridge();

export default function App() {
  return <SessionAgentApp bridge={bridge} />;
}
