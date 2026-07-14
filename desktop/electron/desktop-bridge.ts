import {
  classifyText,
  createId,
  DEFAULT_SETTINGS,
  describeTrigger,
  evaluateCapture,
  exportArtifact as buildExport,
  normalizeAgentState,
  AgentSessionQueue,
  runAgentMessage,
  undoAgentRevision,
  createArtifact,
  deleteArtifact,
  renameArtifact,
  updateArtifactContent,
  type AIProvider,
  type AssistantMessage,
  type BridgeEvent,
  type BridgeEventHandler,
  type CaptureProvider,
  type CursorProvider,
  type DesktopBridge,
  type EnvironmentInfo,
  type EvidenceAsset,
  type EvidenceType,
  type ExportFormat,
  type ExportResult,
  type FinalArtifact,
  type NoteCandidate,
  type NotePatch,
  type PermissionKind,
  type PermissionStatus,
  type PermissionsState,
  type Session,
  type SessionDetail,
  type SessionMode,
  type SessionSettings,
  type SessionSummary,
  type TimelineEntry,
  type TranscriptProvider,
  type TranscriptSegment,
  type TriggerReason,
  type CursorSample,
  type ClickEvent,
} from "@workspace/session-core";

import type { PermissionsController } from "./permissions";
import type { SessionStore } from "./store/sqlite-store";

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
const LEGACY_STORAGE_PATH =
  "~/Library/Application Support/SessionCapture/sessions";
const CURSORNOTE_STORAGE_PATH =
  "~/Library/Application Support/CursorNote/sessions";

function recoveredSessionTitle(detail: SessionDetail): string {
  const source =
    detail.notes.find((note) => note.status !== "dismissed")?.inferredMeaning ??
    detail.segments[0]?.text;
  if (source) {
    const compact = source.replace(/\s+/g, " ").trim();
    return compact.length > 52 ? `${compact.slice(0, 49).trimEnd()}…` : compact;
  }
  return `Recovered session · ${new Date(detail.session.startedAt).toLocaleDateString()}`;
}

function createFirstRunWorkspace(settings: SessionSettings): SessionDetail {
  const id = createId("ses");
  const noteId = createId("art");
  const now = new Date().toISOString();
  return {
    session: {
      id,
      mode: "notes",
      status: "review",
      title: "Notes workspace",
      startedAt: now,
      endedAt: now,
      durationMs: 0,
      localPath: `${settings.storagePath}/${id}`,
      settings: { ...settings },
      stats: {
        eventCount: 0,
        evidenceCount: 0,
        noteCount: 1,
        transcriptSegments: 0,
      },
    },
    segments: [],
    evidence: [],
    notes: [],
    assistantMessages: [],
    cursorSamples: [],
    clicks: [],
    timeline: [{ kind: "state", at: 0, status: "review" }],
    artifacts: [{
      id: noteId,
      sessionId: id,
      kind: "custom",
      title: "Untitled note",
      markdown: "Draft your next idea here.\n\n- Capture the context\n- Keep the useful details\n- Ask the agent for a focused next step",
      createdAt: now,
      updatedAt: now,
      version: 1,
      edited: false,
      modelInfo: { provider: "local", model: "first-run" },
    }],
    summary: null,
    agentTurns: [{
      id: createId("turn"),
      sessionId: id,
      timestampMs: 0,
      kind: "assistant",
      text: "I’m ready when you are. I can summarize this note, turn it into a checklist, or create a focused follow-up note.",
      status: "completed",
    }],
    agentTasks: [],
    artifactRevisions: [],
  };
}

export interface DesktopBridgeDeps {
  store: SessionStore;
  ai: AIProvider;
  capture: CaptureProvider;
  transcript: TranscriptProvider;
  cursor: CursorProvider;
  permissions: PermissionsController;
  appVersion: string;
  platform: string;
}

interface ActiveRuntime {
  sessionId: string;
  tickId: ReturnType<typeof setInterval> | null;
  activeElapsedMs: number;
  lastWallMs: number;
  lastEmittedSecond: number;
  paused: boolean;
  lastClickMs: number | null;
  pendingCaptures: Set<Promise<void>>;
}

/**
 * The real (desktop) DesktopBridge. It runs the SAME session pipeline the
 * preview mock runs — moment detection -> evidence + note candidates -> mock AI
 * analysis — but sources capture/transcript/cursor from injected providers and
 * persists every session to SQLite so history survives app restarts.
 *
 * The renderer never sees this class directly; electron/ipc.ts exposes it over
 * IPC and the renderer talks to it through a thin proxy (renderer/electron-bridge.ts).
 */
export class ElectronDesktopBridge implements DesktopBridge {
  private settings: SessionSettings = { ...DEFAULT_SETTINGS };
  private readonly sessions = new Map<string, SessionDetail>();
  private readonly handlers = new Set<BridgeEventHandler>();
  private runtime: ActiveRuntime | null = null;
  private readonly agentQueue = new AgentSessionQueue();

  constructor(private readonly deps: DesktopBridgeDeps) {}

  /** Must be called once before the bridge is used. */
  async init(): Promise<void> {
    this.deps.store.init();
    const saved = this.deps.store.getSettings();
    this.settings = saved
      ? { ...DEFAULT_SETTINGS, ...saved }
      : { ...DEFAULT_SETTINGS };
    if (this.settings.storagePath === LEGACY_STORAGE_PATH) {
      this.settings.storagePath = CURSORNOTE_STORAGE_PATH;
    }
    if (!saved) this.deps.store.saveSettings(this.settings);
    else if (saved.storagePath === LEGACY_STORAGE_PATH)
      this.deps.store.saveSettings(this.settings);
    for (const detail of this.deps.store.listSessions()) {
      normalizeAgentState(detail);
      // Any session left mid-flight by a crash is shown as review-ready.
      const interrupted =
        detail.session.status === "starting" ||
        detail.session.status === "active" ||
        detail.session.status === "paused" ||
        detail.session.status === "processing";
      if (interrupted) {
        detail.session.status = "review";
        detail.session.endedAt ??= new Date().toISOString();
      }
      let recoveredTitle = false;
      if (
        detail.session.title === "Live session" &&
        detail.session.status === "review"
      ) {
        detail.session.title = recoveredSessionTitle(detail);
        recoveredTitle = true;
      }
      this.sessions.set(detail.session.id, detail);
      if (interrupted || recoveredTitle) {
        this.deps.store.upsertSession(detail);
      }
    }
  }

  // -- events ---------------------------------------------------------------

  subscribe(handler: BridgeEventHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  private emit(event: BridgeEvent): void {
    for (const handler of this.handlers) handler(event);
  }

  // -- environment / settings / permissions ---------------------------------

  async getEnvironment(): Promise<EnvironmentInfo> {
    return {
      mode: "desktop",
      platform: this.deps.platform,
      appVersion: this.deps.appVersion,
      aiProvider: this.deps.ai.name,
      capabilities: {
        globalHotkey: true,
        screenCapture: true,
        micCapture: true,
        cursorTracking: true,
        localStorage: true,
        realAI: this.deps.ai.isReal === true,
      },
    };
  }

  async getSettings(): Promise<SessionSettings> {
    return { ...this.settings };
  }

  async updateSettings(
    patch: Partial<SessionSettings>,
  ): Promise<SessionSettings> {
    this.settings = { ...this.settings, ...patch };
    this.deps.store.saveSettings(this.settings);
    return { ...this.settings };
  }

  async getPermissions(): Promise<PermissionsState> {
    return this.deps.permissions.get();
  }

  async requestPermission(kind: PermissionKind): Promise<PermissionStatus> {
    const status = await this.deps.permissions.request(kind);
    const state = await this.deps.permissions.get();
    this.emit({ type: "permissions.changed", permissions: state });
    return status;
  }

  // -- session list / detail ------------------------------------------------

  async listSessions(): Promise<SessionSummary[]> {
    if (this.sessions.size === 0) {
      const workspace = createFirstRunWorkspace(this.settings);
      this.sessions.set(workspace.session.id, workspace);
      this.deps.store.upsertSession(workspace);
    }
    return [...this.sessions.values()]
      .map((detail) => this.toSummary(detail))
      .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
  }

  async getSession(id: string): Promise<SessionDetail | null> {
    const detail = this.sessions.get(id);
    return detail ? structuredClone(normalizeAgentState(detail)) : null;
  }

  private toSummary(detail: SessionDetail): SessionSummary {
    const activeNotes = detail.notes.filter((n) => n.status !== "dismissed");
    const bug = activeNotes.find((n) => n.category === "bug");
    const primary = bug ?? activeNotes[0] ?? null;
    return {
      id: detail.session.id,
      title: detail.session.title,
      mode: detail.session.mode,
      status: detail.session.status,
      startedAt: detail.session.startedAt,
      endedAt: detail.session.endedAt,
      durationMs: detail.session.durationMs,
      evidenceCount: detail.evidence.length,
      noteCount: activeNotes.length,
      primaryCategory: primary ? primary.category : null,
      preview:
        primary?.inferredMeaning ??
        detail.segments[0]?.text ??
        "No notes captured.",
    };
  }

  // -- lifecycle ------------------------------------------------------------

  async startSession(opts: { mode: SessionMode }): Promise<Session> {
    if (this.runtime) await this.stopSession(this.runtime.sessionId);

    const id = createId("ses");
    const now = new Date();
    const session: Session = {
      id,
      mode: opts.mode,
      status: "active",
      title: "Live session",
      startedAt: now.toISOString(),
      durationMs: 0,
      localPath: `${this.settings.storagePath}/${id}`,
      settings: { ...this.settings },
      stats: {
        eventCount: 0,
        evidenceCount: 0,
        noteCount: 0,
        transcriptSegments: 0,
      },
    };
    const detail: SessionDetail = {
      session,
      segments: [],
      evidence: [],
      notes: [],
      assistantMessages: [],
      cursorSamples: [],
      clicks: [],
      timeline: [{ kind: "state", at: 0, status: "active" }],
      artifacts: [],
      summary: null,
      agentTurns: [],
      agentTasks: [],
      artifactRevisions: [],
    };
    this.sessions.set(id, detail);
    this.deps.store.upsertSession(detail);

    this.runtime = {
      sessionId: id,
      tickId: setInterval(() => this.tick(), 200),
      activeElapsedMs: 0,
      lastWallMs: Date.now(),
      lastEmittedSecond: 0,
      paused: false,
      lastClickMs: null,
      pendingCaptures: new Set(),
    };

    // Start providers. Failures (e.g. native provider not implemented) are
    // surfaced as an in-session error rather than crashing the app.
    await this.deps.capture
      .startScreen(id)
      .catch((err) => this.emitError(id, err));
    await this.deps.cursor
      .start(
        (sample) => this.onCursorSample(id, sample),
        (click) => this.onClick(id, click),
      )
      .catch((err) => this.emitError(id, err));
    await this.deps.transcript
      .start(id, (segment) => this.onSegment(id, segment))
      .catch((err) => this.emitError(id, err));

    this.emit({
      type: "session.state",
      sessionId: id,
      session: { ...session },
    });
    return { ...session };
  }

  private tick(): void {
    const rt = this.runtime;
    if (!rt || rt.paused) return;
    const detail = this.sessions.get(rt.sessionId);
    if (!detail) return;

    const now = Date.now();
    rt.activeElapsedMs += now - rt.lastWallMs;
    rt.lastWallMs = now;
    detail.session.durationMs = rt.activeElapsedMs;

    const second = Math.floor(rt.activeElapsedMs / 1000);
    if (second !== rt.lastEmittedSecond) {
      rt.lastEmittedSecond = second;
      this.emit({
        type: "session.tick",
        sessionId: rt.sessionId,
        durationMs: rt.activeElapsedMs,
      });
    }
  }

  private onSegment(sessionId: string, segment: TranscriptSegment): void {
    const rt = this.runtime;
    const detail = this.sessions.get(sessionId);
    if (!rt || rt.sessionId !== sessionId || !detail) return;

    const command = segment.command ?? null;

    // Control commands are honored even while paused.
    if (command?.kind === "resume") {
      this.recordSegment(detail, segment);
      void this.resumeSession(sessionId);
      return;
    }
    if (command?.kind === "pause") {
      this.recordSegment(detail, segment);
      void this.pauseSession(sessionId);
      return;
    }
    if (command?.kind === "end") {
      this.recordSegment(detail, segment);
      void this.stopSession(sessionId);
      return;
    }

    if (rt.paused) return; // drop content while paused

    this.recordSegment(detail, segment);
    if (command?.kind === "ignore") return;

    const decision = evaluateCapture(segment.text, command, {
      msSinceLastClick:
        rt.lastClickMs != null ? rt.activeElapsedMs - rt.lastClickMs : null,
      dwelling: false,
      autoCapture: this.settings.autoCapture,
    });
    if (decision.capture) {
      const capture = this.performCapture(
        sessionId,
        segment,
        decision.reason,
        decision.type,
      );
      rt.pendingCaptures.add(capture);
      void capture.finally(() => rt.pendingCaptures.delete(capture));
    }
  }

  private recordSegment(
    detail: SessionDetail,
    segment: TranscriptSegment,
  ): void {
    detail.segments.push(segment);
    this.pushTimeline(detail, {
      kind: segment.isCommand ? "command" : "transcript",
      at: segment.timestampMs,
      segment,
    });
    // Persist on every segment so a crash mid-session can't lose the transcript
    // (this also flushes clicks/cursor accumulated since the last write).
    this.deps.store.upsertSession(detail);
    this.emit({
      type: "transcript.segment",
      sessionId: detail.session.id,
      segment,
    });
  }

  private async performCapture(
    sessionId: string,
    segment: TranscriptSegment,
    reason: TriggerReason,
    type: EvidenceType,
  ): Promise<void> {
    const detail = this.sessions.get(sessionId);
    if (!detail) return;

    const cursor = this.deps.cursor.getCurrent() ?? undefined;
    let image;
    try {
      image =
        type === "crop" && cursor
          ? await this.deps.capture.captureCrop({ cursor, reason })
          : await this.deps.capture.captureScreenshot({ cursor, reason });
    } catch (err) {
      this.emitError(sessionId, err);
      return;
    }

    const at = segment.timestampMs;
    const evidence: EvidenceAsset = {
      id: createId("ev"),
      sessionId,
      type,
      timestampMs: at,
      imageUrl: image.dataUrl,
      width: image.width,
      height: image.height,
      cursor: cursor
        ? {
            x: cursor.x,
            y: cursor.y,
            normalizedX: cursor.normalizedX,
            normalizedY: cursor.normalizedY,
          }
        : undefined,
      triggerReason: reason,
      triggerPhrase: segment.command?.phrase,
      transcriptExcerpt: segment.text,
      aiDescription: describeTrigger(reason),
      relatedSegmentIds: [segment.id],
      redactionApplied: this.settings.redactSensitive,
    };
    detail.evidence.push(evidence);
    this.pushTimeline(detail, { kind: "evidence", at, evidence });
    this.emit({ type: "evidence.captured", sessionId, evidence });

    const classified = classifyText(segment.text);
    const commandKind = segment.command?.kind;
    const noteworthy =
      classified.category !== "unknown" ||
      commandKind === "bug" ||
      commandKind === "note" ||
      commandKind === "expected" ||
      commandKind === "actual";
    if (noteworthy) {
      const note: NoteCandidate = {
        id: createId("note"),
        sessionId,
        timestampMs: at,
        category:
          classified.category === "unknown" ? "task" : classified.category,
        userWords: segment.text,
        inferredMeaning: segment.text,
        confidence: classified.confidence,
        evidenceAssetIds: [evidence.id],
        neededEvidence: [],
        status: "draft",
      };
      detail.notes.push(note);
      this.pushTimeline(detail, { kind: "note", at, note });
      this.emit({ type: "note.candidate", sessionId, note });
    }

    this.deps.store.upsertSession(detail);
  }

  private onCursorSample(sessionId: string, sample: CursorSample): void {
    const rt = this.runtime;
    const detail = this.sessions.get(sessionId);
    if (!rt || rt.sessionId !== sessionId || !detail || rt.paused) return;
    detail.cursorSamples.push(sample);
    this.emit({ type: "cursor.sample", sessionId, sample });
  }

  private onClick(sessionId: string, click: ClickEvent): void {
    const rt = this.runtime;
    const detail = this.sessions.get(sessionId);
    if (!rt || rt.sessionId !== sessionId || !detail || rt.paused) return;
    rt.lastClickMs = rt.activeElapsedMs;
    detail.clicks.push(click);
    this.deps.store.upsertSession(detail);
    this.emit({
      type: "cursor.sample",
      sessionId,
      sample: {
        timestampMs: rt.activeElapsedMs,
        x: click.x,
        y: click.y,
        normalizedX: click.normalizedX,
        normalizedY: click.normalizedY,
      },
    });
  }

  async pauseSession(id: string): Promise<Session> {
    const detail = this.requireSession(id);
    if (this.runtime && this.runtime.sessionId === id)
      this.runtime.paused = true;
    detail.session.status = "paused";
    this.deps.store.upsertSession(detail);
    this.emit({
      type: "session.state",
      sessionId: id,
      session: { ...detail.session },
    });
    return { ...detail.session };
  }

  async resumeSession(id: string): Promise<Session> {
    const detail = this.requireSession(id);
    if (this.runtime && this.runtime.sessionId === id) {
      this.runtime.paused = false;
      this.runtime.lastWallMs = Date.now();
    }
    detail.session.status = "active";
    this.deps.store.upsertSession(detail);
    this.emit({
      type: "session.state",
      sessionId: id,
      session: { ...detail.session },
    });
    return { ...detail.session };
  }

  async stopSession(id: string): Promise<Session> {
    const detail = this.requireSession(id);
    const pending =
      this.runtime?.sessionId === id ? [...this.runtime.pendingCaptures] : [];
    await this.teardownRuntime(id);
    // Wait for any capture already in flight so its evidence/notes land BEFORE
    // AI analysis runs — otherwise the generated artifacts would be stale.
    if (pending.length) await Promise.allSettled(pending);

    detail.session.status = "processing";
    detail.session.endedAt = new Date().toISOString();
    this.deps.store.upsertSession(detail);
    this.emit({
      type: "session.state",
      sessionId: id,
      session: { ...detail.session },
    });

    await sleep(500);

    const result = await this.deps.ai.analyzeSession({
      session: detail.session,
      segments: detail.segments,
      evidence: detail.evidence,
      notes: detail.notes,
      clicks: detail.clicks,
    });
    detail.notes = result.notes;
    detail.artifacts = result.artifacts;
    detail.summary = result.summary;
    detail.session.title = result.title;
    detail.session.status = "review";
    detail.session.stats = {
      eventCount:
        detail.segments.length + detail.evidence.length + detail.notes.length,
      evidenceCount: detail.evidence.length,
      noteCount: detail.notes.filter((n) => n.status !== "dismissed").length,
      transcriptSegments: detail.segments.length,
    };

    this.rebuildTimeline(detail);
    this.deps.store.upsertSession(detail);
    this.emit({
      type: "session.state",
      sessionId: id,
      session: { ...detail.session },
    });
    return { ...detail.session };
  }

  async deleteSession(id: string): Promise<void> {
    if (this.runtime?.sessionId === id) await this.teardownRuntime(id);
    this.sessions.delete(id);
    this.deps.store.deleteSession(id);
  }

  /**
   * Synchronously persists the active session's latest in-memory state. Called
   * on app quit so high-frequency data (e.g. cursor samples since the last
   * transcript segment) isn't lost on a graceful shutdown.
   */
  flush(): void {
    if (!this.runtime) return;
    const detail = this.sessions.get(this.runtime.sessionId);
    if (detail) this.deps.store.upsertSession(detail);
  }

  private async teardownRuntime(sessionId: string): Promise<void> {
    const rt = this.runtime;
    if (!rt || rt.sessionId !== sessionId) return;
    if (rt.tickId != null) clearInterval(rt.tickId);
    this.runtime = null;
    await Promise.allSettled([
      this.deps.transcript.stop(),
      this.deps.cursor.stop(),
      this.deps.capture.stopScreen(sessionId),
    ]);
  }

  // -- capture / generation -------------------------------------------------

  async triggerCapture(
    id: string,
    reason: TriggerReason = "manual",
  ): Promise<EvidenceAsset> {
    const detail = this.requireSession(id);
    const cursor = this.deps.cursor.getCurrent() ?? undefined;
    const image = await this.deps.capture.captureScreenshot({ cursor, reason });
    const at = detail.session.durationMs;
    const evidence: EvidenceAsset = {
      id: createId("ev"),
      sessionId: id,
      type: "screenshot",
      timestampMs: at,
      imageUrl: image.dataUrl,
      width: image.width,
      height: image.height,
      cursor: cursor
        ? {
            x: cursor.x,
            y: cursor.y,
            normalizedX: cursor.normalizedX,
            normalizedY: cursor.normalizedY,
          }
        : undefined,
      triggerReason: reason,
      aiDescription: "Manually captured screenshot.",
      relatedSegmentIds: [],
      redactionApplied: this.settings.redactSensitive,
    };
    detail.evidence.push(evidence);
    this.pushTimeline(detail, { kind: "evidence", at, evidence });
    this.deps.store.upsertSession(detail);
    this.emit({ type: "evidence.captured", sessionId: id, evidence });
    return evidence;
  }

  async generateArtifacts(id: string): Promise<FinalArtifact[]> {
    return this.regenerateArtifacts(id);
  }

  async regenerateArtifacts(id: string): Promise<FinalArtifact[]> {
    const detail = this.requireSession(id);
    const result = await this.deps.ai.analyzeSession({
      session: detail.session,
      segments: detail.segments,
      evidence: detail.evidence,
      notes: detail.notes,
      clicks: detail.clicks,
    });
    detail.artifacts = result.artifacts;
    detail.summary = result.summary;
    this.deps.store.upsertSession(detail);
    this.emit({
      type: "session.state",
      sessionId: id,
      session: { ...detail.session },
    });
    return structuredClone(result.artifacts);
  }

  async updateArtifact(
    sessionId: string,
    artifactId: string,
    markdown: string,
  ): Promise<FinalArtifact> {
    const detail = this.requireSession(sessionId);
    const current = detail.artifacts.find(
      (artifact) => artifact.id === artifactId,
    );
    if (current?.markdown === markdown) return structuredClone(current);
    const artifact = updateArtifactContent(
      detail,
      artifactId,
      markdown,
      { source: "user", description: "Manual edit" },
      {
        onArtifact: (updated) =>
          this.emit({ type: "artifact.updated", sessionId, artifact: updated }),
      },
    ).artifact;
    this.deps.store.upsertSession(detail);
    return artifact;
  }

  async createArtifact(
    sessionId: string,
    input: { title: string; markdown?: string },
  ): Promise<FinalArtifact> {
    const detail = this.requireSession(sessionId);
    const artifact = createArtifact(detail, input, "user", {
      onArtifact: (updated) =>
        this.emit({ type: "artifact.updated", sessionId, artifact: updated }),
    }).artifact;
    this.deps.store.upsertSession(detail);
    return artifact;
  }

  async renameArtifact(
    sessionId: string,
    artifactId: string,
    title: string,
  ): Promise<FinalArtifact> {
    const detail = this.requireSession(sessionId);
    const artifact = renameArtifact(
      detail,
      artifactId,
      title,
      { source: "user" },
      {
        onArtifact: (updated) =>
          this.emit({ type: "artifact.updated", sessionId, artifact: updated }),
      },
    ).artifact;
    this.deps.store.upsertSession(detail);
    return artifact;
  }

  async deleteArtifact(sessionId: string, artifactId: string): Promise<void> {
    const detail = this.requireSession(sessionId);
    deleteArtifact(
      detail,
      artifactId,
      { source: "user" },
      {
        onArtifactDeleted: (deletedId) =>
          this.emit({
            type: "artifact.deleted",
            sessionId,
            artifactId: deletedId,
          }),
      },
    );
    this.deps.store.upsertSession(detail);
  }

  async updateNote(
    sessionId: string,
    noteId: string,
    patch: NotePatch,
  ): Promise<NoteCandidate> {
    const detail = this.requireSession(sessionId);
    const note = detail.notes.find((n) => n.id === noteId);
    if (!note) throw new Error(`Note ${noteId} not found`);
    Object.assign(note, patch);
    this.deps.store.upsertSession(detail);
    return { ...note };
  }

  async sendAgentMessage(
    sessionId: string,
    text: string,
    context?: import("@workspace/session-core").AgentMessageContext,
  ) {
    return this.agentQueue.enqueue(sessionId, async () => {
      const detail = normalizeAgentState(this.requireSession(sessionId));
      const result = await runAgentMessage(
        detail,
        this.deps.ai,
        text,
        {
          onTurn: (turn) => this.emit({ type: "agent.turn", sessionId, turn }),
          onTask: (task) => this.emit({ type: "agent.task", sessionId, task }),
          onArtifact: (artifact) =>
            this.emit({ type: "artifact.updated", sessionId, artifact }),
          onArtifactDeleted: (artifactId) =>
            this.emit({ type: "artifact.deleted", sessionId, artifactId }),
        },
        context,
      );
      this.deps.store.upsertSession(detail);
      return result;
    });
  }

  async undoArtifactRevision(
    sessionId: string,
    revisionId: string,
  ): Promise<FinalArtifact> {
    const detail = normalizeAgentState(this.requireSession(sessionId));
    return this.agentQueue.enqueue(sessionId, async () => {
      const artifact = undoAgentRevision(detail, revisionId, {
        onTurn: (turn) => this.emit({ type: "agent.turn", sessionId, turn }),
        onArtifact: (updated) =>
          this.emit({ type: "artifact.updated", sessionId, artifact: updated }),
        onArtifactDeleted: (artifactId) =>
          this.emit({ type: "artifact.deleted", sessionId, artifactId }),
      });
      this.deps.store.upsertSession(detail);
      return artifact;
    });
  }

  async exportArtifact(
    sessionId: string,
    artifactId: string,
    format: ExportFormat,
  ): Promise<ExportResult> {
    const detail = this.requireSession(sessionId);
    const artifact = detail.artifacts.find((a) => a.id === artifactId);
    if (!artifact) throw new Error(`Artifact ${artifactId} not found`);
    return buildExport(detail, artifact, format);
  }

  // -- helpers --------------------------------------------------------------

  private requireSession(id: string): SessionDetail {
    const detail = this.sessions.get(id);
    if (!detail) throw new Error(`Session ${id} not found`);
    return detail;
  }

  private pushTimeline(detail: SessionDetail, entry: TimelineEntry): void {
    detail.timeline.push(entry);
    detail.timeline.sort((a, b) => a.at - b.at);
  }

  private rebuildTimeline(detail: SessionDetail): void {
    const timeline: TimelineEntry[] = [
      { kind: "state", at: 0, status: "active" },
    ];
    for (const segment of detail.segments) {
      timeline.push({
        kind: segment.isCommand ? "command" : "transcript",
        at: segment.timestampMs,
        segment,
      });
    }
    for (const evidence of detail.evidence) {
      timeline.push({ kind: "evidence", at: evidence.timestampMs, evidence });
    }
    for (const note of detail.notes) {
      timeline.push({ kind: "note", at: note.timestampMs, note });
    }
    for (const message of detail.assistantMessages) {
      timeline.push({ kind: "assistant", at: message.timestampMs, message });
    }
    timeline.sort((a, b) => a.at - b.at);
    detail.timeline = timeline;
  }

  private emitError(sessionId: string, err: unknown): void {
    const detail = this.sessions.get(sessionId);
    const message: AssistantMessage = {
      id: createId("ast"),
      sessionId,
      timestampMs: this.runtime?.activeElapsedMs ?? 0,
      kind: "error",
      text: err instanceof Error ? err.message : String(err),
    };
    if (detail) {
      detail.assistantMessages.push(message);
      this.pushTimeline(detail, {
        kind: "assistant",
        at: message.timestampMs,
        message,
      });
      this.deps.store.upsertSession(detail);
    }
    this.emit({ type: "assistant.message", sessionId, message });
  }
}
