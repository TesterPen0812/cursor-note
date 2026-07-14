/**
 * @workspace/session-core — environment-agnostic heart of the session capture
 * agent. Domain model, the DesktopBridge contract + provider interfaces,
 * moment detection, the mock AI provider, export helpers, and the in-memory
 * mock bridge that powers the Replit preview.
 */

export * from "./types";
export * from "./bridge";
export * from "./moment-detection";
export * from "./export";
export * from "./agent-runtime";
export * from "./artifact-runtime";
export { MockAIProvider } from "./ai/mock-ai";
export { MockDesktopBridge } from "./mock/mock-bridge";
export {
  generateScreenshot,
  type GeneratedImage,
  type SceneKey,
  type Highlight,
  type ScreenshotOptions,
} from "./fixtures/screenshots";
export {
  DEFAULT_SETTINGS,
  PRICING_SCENARIO,
  buildDemoSessions,
  type Beat,
  type ScenarioCapture,
  type RawSessionParts,
} from "./fixtures/scenario";
export {
  createId,
  formatDuration,
  formatClock,
  slugify,
  clamp,
} from "./util";
