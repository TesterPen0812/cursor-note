/**
 * @workspace/session-ui — the shared React renderer for the session capture
 * agent. Re-exports the core domain (so screens have a single import), the
 * bridge provider + hooks, and the top-level app component.
 */

export * from "@workspace/session-core";
export * from "./bridge-context";
export { cn } from "./cn";
export { SessionAgentApp } from "./session-agent-app";
