/**
 * The one seam the whole architecture turns on.
 *
 * The React renderer depends ONLY on `DesktopBridge` (plus the provider
 * interfaces below) — never on Electron, native macOS, or browser APIs
 * directly. That gives us two run modes from a single UI:
 *
 *   - Desktop: an Electron-backed bridge that talks to real capture/storage/AI
 *     adapters over IPC.
 *   - Preview: an in-memory mock bridge (see `mock/mock-bridge.ts`) that
 *     simulates a live session with fake data.
 */

import type {
  AgentActivityKind,
  AgentTask,
  AgentTurn,
  ArtifactKind,
  AssistantMessage,
  ClickEvent,
  CursorPoint,
  CursorSample,
  EnvironmentInfo,
  EvidenceAsset,
  FinalArtifact,
  NoteCandidate,
  PermissionKind,
  PermissionsState,
  PermissionStatus,
  Session,
  SessionDetail,
  SessionMode,
  SessionSettings,
  SessionSummary,
  SessionSummaryReport,
  TranscriptSegment,
  TriggerReason,
} from "./types";

// ---------------------------------------------------------------------------
// Live events the bridge streams to the UI while a session runs
// ---------------------------------------------------------------------------

export type BridgeEvent =
  | { type: "session.state"; sessionId: string; session: Session }
  | { type: "session.tick"; sessionId: string; durationMs: number }
  | { type: "transcript.segment"; sessionId: string; segment: TranscriptSegment }
  | { type: "evidence.captured"; sessionId: string; evidence: EvidenceAsset }
  | { type: "note.candidate"; sessionId: string; note: NoteCandidate }
  | { type: "assistant.message"; sessionId: string; message: AssistantMessage }
  | { type: "agent.turn"; sessionId: string; turn: AgentTurn }
  | { type: "agent.task"; sessionId: string; task: AgentTask }
  | { type: "artifact.updated"; sessionId: string; artifact: FinalArtifact }
  | { type: "artifact.deleted"; sessionId: string; artifactId: string }
  | { type: "cursor.sample"; sessionId: string; sample: CursorSample }
  | { type: "permissions.changed"; permissions: PermissionsState };

export type BridgeEventHandler = (event: BridgeEvent) => void;

export type ExportFormat = "markdown" | "json" | "text";

export interface ExportResult {
  filename: string;
  mime: string;
  content: string;
  /** Set on desktop when the file was written to disk. */
  savedPath?: string;
}

export interface AgentMessageResult {
  turns: AgentTurn[];
  tasks: AgentTask[];
  artifacts: FinalArtifact[];
  revisions: import("./types").ArtifactRevision[];
  error?: { code: string; message: string; retryable: boolean };
}

export interface AgentMessageContext {
  activeArtifactId?: string;
  selectedNoteIds?: string[];
  selectedEvidenceIds?: string[];
}

export type NotePatch = Partial<
  Pick<NoteCandidate, "status" | "category" | "inferredMeaning">
>;

/**
 * The contract the renderer consumes. Every method is async so a real
 * implementation can round-trip over IPC without the UI caring.
 */
export interface DesktopBridge {
  getEnvironment(): Promise<EnvironmentInfo>;

  getSettings(): Promise<SessionSettings>;
  updateSettings(patch: Partial<SessionSettings>): Promise<SessionSettings>;

  getPermissions(): Promise<PermissionsState>;
  requestPermission(kind: PermissionKind): Promise<PermissionStatus>;

  listSessions(): Promise<SessionSummary[]>;
  getSession(id: string): Promise<SessionDetail | null>;

  startSession(opts: { mode: SessionMode }): Promise<Session>;
  pauseSession(id: string): Promise<Session>;
  resumeSession(id: string): Promise<Session>;
  stopSession(id: string): Promise<Session>;
  deleteSession(id: string): Promise<void>;

  /** Manually force an evidence capture during an active session. */
  triggerCapture(id: string, reason?: TriggerReason): Promise<EvidenceAsset>;

  generateArtifacts(id: string): Promise<FinalArtifact[]>;
  regenerateArtifacts(id: string): Promise<FinalArtifact[]>;
  updateArtifact(
    sessionId: string,
    artifactId: string,
    markdown: string,
  ): Promise<FinalArtifact>;
  createArtifact(
    sessionId: string,
    input: { title: string; markdown?: string },
  ): Promise<FinalArtifact>;
  renameArtifact(
    sessionId: string,
    artifactId: string,
    title: string,
  ): Promise<FinalArtifact>;
  deleteArtifact(sessionId: string, artifactId: string): Promise<void>;
  updateNote(
    sessionId: string,
    noteId: string,
    patch: NotePatch,
  ): Promise<NoteCandidate>;

  /** Send a conversational instruction to the built-in session agent. */
  sendAgentMessage(
    sessionId: string,
    text: string,
    context?: AgentMessageContext,
  ): Promise<AgentMessageResult>;
  /** Restore the artifact content that existed before an agent write. */
  undoArtifactRevision(
    sessionId: string,
    revisionId: string,
  ): Promise<FinalArtifact>;

  exportArtifact(
    sessionId: string,
    artifactId: string,
    format: ExportFormat,
  ): Promise<ExportResult>;

  /** Subscribe to live events. Returns an unsubscribe function. */
  subscribe(handler: BridgeEventHandler): () => void;
}

// ---------------------------------------------------------------------------
// Provider interfaces — implemented by desktop adapters (mock + native)
// ---------------------------------------------------------------------------

export interface CapturedImage {
  dataUrl: string;
  width: number;
  height: number;
}

/** Screen + screenshot/crop capture. Native impl uses ScreenCaptureKit. */
export interface CaptureProvider {
  readonly name: string;
  startScreen(sessionId: string): Promise<void>;
  stopScreen(sessionId: string): Promise<void>;
  captureScreenshot(opts: {
    cursor?: CursorPoint;
    reason: TriggerReason;
  }): Promise<CapturedImage>;
  captureCrop(opts: {
    cursor: CursorPoint;
    reason: TriggerReason;
  }): Promise<CapturedImage>;
}

/** Microphone -> transcript segments. Native impl uses on-device STT. */
export interface TranscriptProvider {
  readonly name: string;
  start(
    sessionId: string,
    onSegment: (segment: TranscriptSegment) => void,
  ): Promise<void>;
  stop(): Promise<void>;
}

/** Global cursor position + click stream (needs Accessibility on macOS). */
export interface CursorProvider {
  readonly name: string;
  start(
    onSample: (sample: CursorSample) => void,
    onClick: (click: ClickEvent) => void,
  ): Promise<void>;
  stop(): Promise<void>;
  getCurrent(): CursorPoint | null;
}

export interface AIProviderInput {
  session: Session;
  segments: TranscriptSegment[];
  evidence: EvidenceAsset[];
  notes: NoteCandidate[];
  clicks: ClickEvent[];
}

export interface AIProviderResult {
  title: string;
  summary: SessionSummaryReport;
  notes: NoteCandidate[];
  artifacts: FinalArtifact[];
}

export interface AgentProviderInput {
  message: string;
  session: Session;
  notes: NoteCandidate[];
  evidence: EvidenceAsset[];
  artifacts: FinalArtifact[];
  recentTurns: AgentTurn[];
  context?: AgentMessageContext;
}

export type AgentArtifactAction =
  | { type: "artifact.create"; title: string; markdown: string }
  | {
      type: "artifact.update";
      artifactId: string;
      markdown: string;
      description: string;
      expectedVersion?: number;
    }
  | {
      type: "artifact.rename";
      artifactId: string;
      title: string;
      expectedVersion?: number;
    }
  | {
      type: "artifact.delete";
      artifactId: string;
      expectedVersion?: number;
    };

export interface AgentProviderResult {
  reply: string;
  task: Pick<AgentTask, "title" | "specialist">;
  activities: Array<{
    kind: AgentActivityKind;
    text: string;
  }>;
  actions?: AgentArtifactAction[];
  /** Backward-compatible single-write shape for older provider adapters. */
  write?: {
    artifactKind: ArtifactKind;
    markdown: string;
    description: string;
  };
}

/** Turns a raw session timeline into structured notes + artifacts. */
export interface AIProvider {
  readonly name: string;
  readonly model: string;
  /** True only when requests are handled by a real external/local model. */
  readonly isReal?: boolean;
  analyzeSession(input: AIProviderInput): Promise<AIProviderResult>;
  respondToMessage(input: AgentProviderInput): Promise<AgentProviderResult>;
  liveComment?(input: {
    segment: TranscriptSegment;
    recent: TranscriptSegment[];
  }): Promise<AssistantMessage | null>;
}

/** Persistence for sessions and their assets. */
export interface StorageProvider {
  readonly name: string;
  init(): Promise<void>;
  getSettings(): Promise<SessionSettings | null>;
  saveSettings(settings: SessionSettings): Promise<void>;
  createSession(session: Session): Promise<void>;
  updateSession(session: Session): Promise<void>;
  deleteSession(id: string): Promise<void>;
  listSessions(): Promise<SessionSummary[]>;
  loadSession(id: string): Promise<SessionDetail | null>;
  appendSegment(sessionId: string, segment: TranscriptSegment): Promise<void>;
  appendEvidence(sessionId: string, evidence: EvidenceAsset): Promise<void>;
  appendNote(sessionId: string, note: NoteCandidate): Promise<void>;
  appendAssistant(sessionId: string, message: AssistantMessage): Promise<void>;
  saveArtifacts(sessionId: string, artifacts: FinalArtifact[]): Promise<void>;
  updateArtifact(
    sessionId: string,
    artifactId: string,
    markdown: string,
  ): Promise<FinalArtifact | null>;
}
