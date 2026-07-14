/**
 * Domain model for the session capture agent.
 *
 * These types are the shared vocabulary between the capture pipeline, the
 * storage layer, the AI provider, and the React renderer. They are pure data
 * (no methods, no platform dependencies) so the exact same shapes flow through
 * the real macOS desktop app and the mocked Replit preview.
 */

export type SessionMode = "bug_report" | "notes" | "research" | "freeform";

export type SessionStatus =
  | "idle"
  | "starting"
  | "active"
  | "paused"
  | "processing"
  | "review"
  | "error";

export interface SessionSettings {
  /** Global start/stop shortcut, e.g. "⌥⌘S" (desktop only). */
  hotkey: string;
  captureScreen: boolean;
  captureMic: boolean;
  captureCursor: boolean;
  /** When true, moment detection auto-captures evidence without a command. */
  autoCapture: boolean;
  /** Redact obvious secrets (emails, tokens) from captured text. */
  redactSensitive: boolean;
  aiQuality: "mock" | "balanced" | "high";
  /** Where sessions are written on disk (desktop). Informational in preview. */
  storagePath: string;
}

export interface SessionStats {
  eventCount: number;
  evidenceCount: number;
  noteCount: number;
  transcriptSegments: number;
}

export interface Session {
  id: string;
  mode: SessionMode;
  status: SessionStatus;
  title: string;
  /** ISO timestamp when capture began. */
  startedAt: string;
  /** ISO timestamp when capture ended, if it has. */
  endedAt?: string;
  /** Elapsed capture time in ms (excludes paused time). */
  durationMs: number;
  /** Local folder for this session's assets (desktop). */
  localPath: string;
  settings: SessionSettings;
  stats: SessionStats;
}

// ---------------------------------------------------------------------------
// Transcript
// ---------------------------------------------------------------------------

export type CommandKind =
  | "capture"
  | "note"
  | "bug"
  | "expected"
  | "actual"
  | "ignore"
  | "pause"
  | "resume"
  | "end";

export interface DetectedCommand {
  kind: CommandKind;
  /** The phrase in the transcript that matched. */
  phrase: string;
  confidence: number;
}

export interface TranscriptSegment {
  id: string;
  sessionId: string;
  /** ms relative to session start. */
  timestampMs: number;
  endMs: number;
  text: string;
  confidence: number;
  /** Low-confidence STT output the UI should visually flag. */
  uncertain: boolean;
  isCommand: boolean;
  command?: DetectedCommand;
}

// ---------------------------------------------------------------------------
// Cursor / clicks
// ---------------------------------------------------------------------------

export interface CursorPoint {
  x: number;
  y: number;
  /** 0..1 position within the captured frame. */
  normalizedX: number;
  normalizedY: number;
}

export interface CursorSample extends CursorPoint {
  timestampMs: number;
}

export interface ClickEvent extends CursorPoint {
  id: string;
  timestampMs: number;
  button: "left" | "right";
  targetLabel?: string;
}

// ---------------------------------------------------------------------------
// Evidence
// ---------------------------------------------------------------------------

export type EvidenceType =
  | "screenshot"
  | "crop"
  | "before_after"
  | "video_clip";

export type TriggerReason =
  | "explicit_command"
  | "bug_language"
  | "cursor_dwell"
  | "click_then_comment"
  | "visual_diff"
  | "manual";

export interface EvidenceAsset {
  id: string;
  sessionId: string;
  type: EvidenceType;
  timestampMs: number;
  /** Data URI in preview; file path (file://) on desktop. */
  imageUrl: string;
  thumbnailUrl?: string;
  /** For before/after evidence. */
  beforeUrl?: string;
  afterUrl?: string;
  width: number;
  height: number;
  cursor?: CursorPoint;
  triggerReason: TriggerReason;
  triggerPhrase?: string;
  transcriptExcerpt?: string;
  aiDescription?: string;
  relatedSegmentIds: string[];
  redactionApplied: boolean;
  windowTitle?: string;
  appName?: string;
}

// ---------------------------------------------------------------------------
// Note candidates
// ---------------------------------------------------------------------------

export type NoteCategory =
  | "bug"
  | "ux_issue"
  | "research_note"
  | "question"
  | "task"
  | "unknown";

export type NoteStatus = "draft" | "accepted" | "dismissed";

export interface NoteCandidate {
  id: string;
  sessionId: string;
  timestampMs: number;
  category: NoteCategory;
  /** Verbatim (cleaned) user words. */
  userWords: string;
  /** Model's interpretation of intent. */
  inferredMeaning: string;
  confidence: number;
  evidenceAssetIds: string[];
  /** Evidence the model thinks is still missing, for the "needs" surface. */
  neededEvidence: string[];
  status: NoteStatus;
}

// ---------------------------------------------------------------------------
// Assistant (live confirmations / questions)
// ---------------------------------------------------------------------------

export interface AssistantMessage {
  id: string;
  sessionId: string;
  timestampMs: number;
  kind: "confirmation" | "clarifying_question" | "status" | "error";
  text: string;
}

// ---------------------------------------------------------------------------
// Built-in agent workspace
// ---------------------------------------------------------------------------

export type AgentTurnKind = "user" | "assistant" | "activity" | "tool";

export type AgentActivityKind =
  | "analysis"
  | "capture"
  | "note"
  | "write"
  | "spawn"
  | "complete"
  | "undo"
  | "error";

/** A user-visible conversation or activity item. This intentionally stores
 * concise progress summaries and concrete tool results, never private model
 * reasoning. */
export interface AgentTurn {
  id: string;
  sessionId: string;
  timestampMs: number;
  kind: AgentTurnKind;
  activityKind?: AgentActivityKind;
  text: string;
  status?: "pending" | "running" | "completed" | "error";
  artifactId?: string;
  evidenceId?: string;
  taskId?: string;
  revisionId?: string;
  additions?: number;
  deletions?: number;
}

export interface AgentTask {
  id: string;
  sessionId: string;
  title: string;
  specialist: "notes" | "evidence" | "bugs" | "research" | "prompt";
  status: "queued" | "running" | "completed" | "failed";
  createdAt: string;
  completedAt?: string;
  summary?: string;
}

export interface ArtifactRevision {
  id: string;
  sessionId: string;
  artifactId: string;
  createdAt: string;
  description: string;
  operation?: "create" | "update" | "rename" | "delete" | "restore";
  source?: "agent" | "user" | "system";
  previousTitle?: string;
  title?: string;
  previousMarkdown: string;
  markdown: string;
  versionBefore?: number;
  versionAfter?: number;
  previousArtifact?: FinalArtifact;
  undoneAt?: string;
}

// ---------------------------------------------------------------------------
// Timeline (unified view for the review screen)
// ---------------------------------------------------------------------------

export type TimelineEntry =
  | { kind: "transcript"; at: number; segment: TranscriptSegment }
  | { kind: "command"; at: number; segment: TranscriptSegment }
  | { kind: "evidence"; at: number; evidence: EvidenceAsset }
  | { kind: "note"; at: number; note: NoteCandidate }
  | { kind: "assistant"; at: number; message: AssistantMessage }
  | { kind: "state"; at: number; status: SessionStatus };

// ---------------------------------------------------------------------------
// Generated artifacts / reports
// ---------------------------------------------------------------------------

export type ArtifactKind =
  | "structured_notes"
  | "bug_report"
  | "coding_agent_prompt"
  | "session_json"
  | "custom";

export interface FinalArtifact {
  id: string;
  sessionId: string;
  kind: ArtifactKind;
  title: string;
  /** Human-readable, editable markdown. */
  markdown: string;
  /** Structured payload for the JSON export artifact. */
  json?: Record<string, unknown>;
  createdAt: string;
  updatedAt?: string;
  /** Monotonic title/content version for conflict-safe edits and undo. */
  version?: number;
  edited: boolean;
  modelInfo: { provider: string; model: string };
}

export interface SessionSummaryReport {
  headline: string;
  overview: string;
  keyFindings: string[];
  bugCount: number;
  noteCount: number;
  questionCount: number;
  confidence: number;
}

// ---------------------------------------------------------------------------
// List + detail views the bridge returns to the UI
// ---------------------------------------------------------------------------

export interface SessionSummary {
  id: string;
  title: string;
  mode: SessionMode;
  status: SessionStatus;
  startedAt: string;
  endedAt?: string;
  durationMs: number;
  evidenceCount: number;
  noteCount: number;
  primaryCategory: NoteCategory | null;
  preview: string;
}

export interface SessionDetail {
  session: Session;
  segments: TranscriptSegment[];
  evidence: EvidenceAsset[];
  notes: NoteCandidate[];
  assistantMessages: AssistantMessage[];
  cursorSamples: CursorSample[];
  clicks: ClickEvent[];
  timeline: TimelineEntry[];
  artifacts: FinalArtifact[];
  summary: SessionSummaryReport | null;
  /** Persistent conversation and visible agent work for this session. */
  agentTurns: AgentTurn[];
  agentTasks: AgentTask[];
  artifactRevisions: ArtifactRevision[];
}

// ---------------------------------------------------------------------------
// Permissions / environment
// ---------------------------------------------------------------------------

export type PermissionKind = "screen" | "microphone" | "accessibility";

export type PermissionStatus =
  | "granted"
  | "denied"
  | "not_determined"
  | "unsupported";

export interface PermissionsState {
  screen: PermissionStatus;
  microphone: PermissionStatus;
  accessibility: PermissionStatus;
}

export interface EnvironmentInfo {
  mode: "desktop" | "preview";
  platform: string;
  appVersion: string;
  aiProvider: string;
  capabilities: {
    globalHotkey: boolean;
    screenCapture: boolean;
    micCapture: boolean;
    cursorTracking: boolean;
    localStorage: boolean;
    realAI: boolean;
  };
}
