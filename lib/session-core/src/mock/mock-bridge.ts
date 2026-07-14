/**
 * In-memory bridge for the Replit preview (and the desktop app's default
 * "mock" capture mode). It implements the full `DesktopBridge` contract with
 * fake data: seeded history sessions plus a scripted live session that streams
 * transcript, evidence, notes, and assistant messages in real time, then runs
 * the mock AI provider to produce the review artifacts on stop.
 */

import { MockAIProvider } from "../ai/mock-ai";
import type {
  BridgeEvent,
  BridgeEventHandler,
  DesktopBridge,
  ExportFormat,
  ExportResult,
  NotePatch,
} from "../bridge";
import { exportArtifact as buildExport } from "../export";
import { AgentSessionQueue, normalizeAgentState, runAgentMessage, undoAgentRevision } from "../agent-runtime";
import { createArtifact, deleteArtifact, renameArtifact, updateArtifactContent } from "../artifact-runtime";
import {
  buildDemoSessions,
  DEFAULT_SETTINGS,
  PRICING_SCENARIO,
  type Beat,
  type RawSessionParts,
} from "../fixtures/scenario";
import { generateScreenshot } from "../fixtures/screenshots";
import { classifyText, detectCommand } from "../moment-detection";
import type {
  AssistantMessage,
  ClickEvent,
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
  TimelineEntry,
  TranscriptSegment,
  TriggerReason,
} from "../types";
import { createId } from "../util";

interface Runtime {
  sessionId: string;
  remaining: Beat[];
  intervalId: ReturnType<typeof setInterval> | null;
  activeElapsedMs: number;
  lastWallMs: number;
  lastEmittedSecond: number;
  paused: boolean;
  lastClickMs: number | null;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class MockDesktopBridge implements DesktopBridge {
  private settings: SessionSettings = { ...DEFAULT_SETTINGS };
  private permissions: PermissionsState = {
    screen: "not_determined",
    microphone: "not_determined",
    accessibility: "unsupported",
  };
  private readonly sessions = new Map<string, SessionDetail>();
  private readonly handlers = new Set<BridgeEventHandler>();
  private readonly ai = new MockAIProvider();
  private readonly agentQueue = new AgentSessionQueue();
  private readonly ready: Promise<void>;
  private runtime: Runtime | null = null;

  constructor() {
    this.ready = Promise.all(buildDemoSessions().map(async (parts, index) => {
      // Seeded sessions keep their curated titles. Public reads wait for the
      // complete seed set so the preview never flashes an empty session list.
      const detail = await this.finalizeParts(parts, { useAiTitle: false });
      if (index === 0) {
        detail.artifacts.unshift({
          id: createId("art"),
          sessionId: detail.session.id,
          kind: "custom",
          title: "Checkout review",
          markdown: "Reviewing the checkout total before release.\n\n- Confirm the tax calculation\n- Improve payment error visibility\n- Capture a regression test",
          createdAt: detail.session.startedAt,
          updatedAt: detail.session.endedAt,
          version: 1,
          edited: false,
          modelInfo: { provider: "fixture", model: "offline-demo" },
        });
      }
      this.sessions.set(detail.session.id, detail);
    })).then(() => undefined);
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
      mode: "preview",
      platform: "web",
      appVersion: "0.1.0-preview",
      aiProvider: this.ai.name,
      capabilities: {
        globalHotkey: false,
        screenCapture: false,
        micCapture: false,
        cursorTracking: false,
        localStorage: false,
        realAI: false,
      },
    };
  }

  async getSettings(): Promise<SessionSettings> {
    return { ...this.settings };
  }

  async updateSettings(patch: Partial<SessionSettings>): Promise<SessionSettings> {
    this.settings = { ...this.settings, ...patch };
    return { ...this.settings };
  }

  async getPermissions(): Promise<PermissionsState> {
    return { ...this.permissions };
  }

  async requestPermission(kind: PermissionKind): Promise<PermissionStatus> {
    // Preview grants everything so the onboarding flow can be walked end-to-end.
    this.permissions = { ...this.permissions, [kind]: "granted" };
    this.emit({ type: "permissions.changed", permissions: { ...this.permissions } });
    return "granted";
  }

  // -- session list / detail ------------------------------------------------

  async listSessions(): Promise<SessionSummary[]> {
    await this.ready;
    return [...this.sessions.values()]
      .map((detail) => this.toSummary(detail))
      .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
  }

  async getSession(id: string): Promise<SessionDetail | null> {
    await this.ready;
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
    // Only one active session at a time in the mock.
    if (this.runtime) this.teardownRuntime();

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
      stats: { eventCount: 0, evidenceCount: 0, noteCount: 0, transcriptSegments: 0 },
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

    this.runtime = {
      sessionId: id,
      remaining: [...PRICING_SCENARIO],
      intervalId: null,
      activeElapsedMs: 0,
      lastWallMs: Date.now(),
      lastEmittedSecond: 0,
      paused: false,
      lastClickMs: null,
    };
    this.runtime.intervalId = setInterval(() => this.tick(), 200);

    this.emit({ type: "session.state", sessionId: id, session: { ...session } });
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
      this.emit({ type: "session.tick", sessionId: rt.sessionId, durationMs: rt.activeElapsedMs });
    }

    while (rt.remaining.length > 0 && rt.remaining[0].atMs <= rt.activeElapsedMs) {
      const beat = rt.remaining.shift()!;
      this.playBeat(detail, beat);
      if (!this.runtime) return; // stop was triggered by the beat
    }
  }

  private playBeat(detail: SessionDetail, beat: Beat): void {
    const sessionId = detail.session.id;
    const at = beat.atMs;
    const command = beat.forceCommand
      ? { kind: beat.forceCommand, phrase: beat.text, confidence: 0.9 }
      : detectCommand(beat.text);

    const segment: TranscriptSegment = {
      id: createId("seg"),
      sessionId,
      timestampMs: at,
      endMs: at + 2000,
      text: beat.text,
      confidence: beat.uncertain ? 0.55 : 0.92,
      uncertain: !!beat.uncertain,
      isCommand: command != null,
      command: command ?? undefined,
    };
    detail.segments.push(segment);
    this.pushTimeline(detail, {
      kind: command ? "command" : "transcript",
      at,
      segment,
    });
    this.emit({ type: "transcript.segment", sessionId, segment });

    if (beat.click) {
      const click: ClickEvent = {
        id: createId("clk"),
        timestampMs: at,
        x: Math.round(beat.click.normalizedX * 1280),
        y: Math.round(beat.click.normalizedY * 800),
        normalizedX: beat.click.normalizedX,
        normalizedY: beat.click.normalizedY,
        button: "left",
        targetLabel: beat.click.targetLabel,
      };
      detail.clicks.push(click);
      this.runtime!.lastClickMs = at;
      this.emit({
        type: "cursor.sample",
        sessionId,
        sample: {
          timestampMs: at,
          x: click.x,
          y: click.y,
          normalizedX: click.normalizedX,
          normalizedY: click.normalizedY,
        },
      });
    }

    if (beat.capture) {
      const evidence = this.buildEvidence(sessionId, beat, at, segment.id);
      detail.evidence.push(evidence);
      this.pushTimeline(detail, { kind: "evidence", at, evidence });
      this.emit({ type: "evidence.captured", sessionId, evidence });

      if (beat.capture.note) {
        const spec = beat.capture.note;
        const classified = classifyText(beat.text);
        const note: NoteCandidate = {
          id: createId("note"),
          sessionId,
          timestampMs: at,
          category: spec.category ?? classified.category,
          userWords: beat.text,
          inferredMeaning: spec.inferredMeaning,
          confidence: spec.confidence ?? classified.confidence,
          evidenceAssetIds: [evidence.id],
          neededEvidence: spec.neededEvidence ?? [],
          status: "draft",
        };
        detail.notes.push(note);
        this.pushTimeline(detail, { kind: "note", at, note });
        this.emit({ type: "note.candidate", sessionId, note });
      }
    }

    if (beat.assistant) {
      const message: AssistantMessage = {
        id: createId("ast"),
        sessionId,
        timestampMs: at,
        kind: beat.assistant.kind,
        text: beat.assistant.text,
      };
      detail.assistantMessages.push(message);
      this.pushTimeline(detail, { kind: "assistant", at, message });
      this.emit({ type: "assistant.message", sessionId, message });
    }

    if (command?.kind === "end") {
      void this.stopSession(sessionId);
    }
  }

  private buildEvidence(
    sessionId: string,
    beat: Beat,
    at: number,
    segmentId: string,
  ): EvidenceAsset {
    const cap = beat.capture!;
    const main = generateScreenshot(cap.scene, {
      highlight: cap.highlight,
      cursor: cap.cursor,
      badge: "REC ●",
    });
    const evidence: EvidenceAsset = {
      id: createId("ev"),
      sessionId,
      type: cap.type,
      timestampMs: at,
      imageUrl: main.dataUrl,
      width: main.width,
      height: main.height,
      cursor: cap.cursor
        ? {
            x: Math.round(cap.cursor.normalizedX * main.width),
            y: Math.round(cap.cursor.normalizedY * main.height),
            normalizedX: cap.cursor.normalizedX,
            normalizedY: cap.cursor.normalizedY,
          }
        : undefined,
      triggerReason: cap.reason,
      triggerPhrase: cap.triggerPhrase,
      transcriptExcerpt: beat.text,
      aiDescription: cap.description,
      relatedSegmentIds: [segmentId],
      redactionApplied: this.settings.redactSensitive,
      windowTitle: "Acme",
      appName: "Google Chrome",
    };

    if (cap.type === "before_after" && cap.beforeScene && cap.afterScene) {
      const before = generateScreenshot(cap.beforeScene, { badge: "before" });
      const after = generateScreenshot(cap.afterScene, {
        highlight: cap.highlight,
        cursor: cap.cursor,
        badge: "after",
      });
      evidence.beforeUrl = before.dataUrl;
      evidence.afterUrl = after.dataUrl;
      evidence.imageUrl = after.dataUrl;
    }
    return evidence;
  }

  private pushTimeline(detail: SessionDetail, entry: TimelineEntry): void {
    detail.timeline.push(entry);
    detail.timeline.sort((a, b) => a.at - b.at);
  }

  async pauseSession(id: string): Promise<Session> {
    const detail = this.requireSession(id);
    if (this.runtime && this.runtime.sessionId === id) {
      this.runtime.paused = true;
    }
    detail.session.status = "paused";
    this.emit({ type: "session.state", sessionId: id, session: { ...detail.session } });
    return { ...detail.session };
  }

  async resumeSession(id: string): Promise<Session> {
    const detail = this.requireSession(id);
    if (this.runtime && this.runtime.sessionId === id) {
      this.runtime.paused = false;
      this.runtime.lastWallMs = Date.now();
    }
    detail.session.status = "active";
    this.emit({ type: "session.state", sessionId: id, session: { ...detail.session } });
    return { ...detail.session };
  }

  async stopSession(id: string): Promise<Session> {
    const detail = this.requireSession(id);
    this.teardownRuntime();

    detail.session.status = "processing";
    detail.session.endedAt = new Date().toISOString();
    this.emit({ type: "session.state", sessionId: id, session: { ...detail.session } });

    // Small delay so the "generating" state is visible in the UI.
    await sleep(700);

    const finalized = await this.finalizeParts(
      {
        session: detail.session,
        segments: detail.segments,
        evidence: detail.evidence,
        notes: detail.notes,
        clicks: detail.clicks,
        assistantMessages: detail.assistantMessages,
        cursorSamples: detail.cursorSamples,
      },
      { useAiTitle: true },
    );
    this.sessions.set(id, finalized);
    this.emit({ type: "session.state", sessionId: id, session: { ...finalized.session } });
    return { ...finalized.session };
  }

  async deleteSession(id: string): Promise<void> {
    if (this.runtime?.sessionId === id) this.teardownRuntime();
    this.sessions.delete(id);
  }

  private teardownRuntime(): void {
    if (this.runtime?.intervalId != null) clearInterval(this.runtime.intervalId);
    this.runtime = null;
  }

  // -- capture / generation -------------------------------------------------

  async triggerCapture(id: string, reason: TriggerReason = "manual"): Promise<EvidenceAsset> {
    const detail = this.requireSession(id);
    const at = detail.session.durationMs;
    const shot = generateScreenshot("pricing", { badge: "REC ●" });
    const evidence: EvidenceAsset = {
      id: createId("ev"),
      sessionId: id,
      type: "screenshot",
      timestampMs: at,
      imageUrl: shot.dataUrl,
      width: shot.width,
      height: shot.height,
      triggerReason: reason,
      transcriptExcerpt: undefined,
      aiDescription: "Manually captured screenshot.",
      relatedSegmentIds: [],
      redactionApplied: this.settings.redactSensitive,
      windowTitle: "Acme",
      appName: "Google Chrome",
    };
    detail.evidence.push(evidence);
    this.pushTimeline(detail, { kind: "evidence", at, evidence });
    this.emit({ type: "evidence.captured", sessionId: id, evidence });
    return evidence;
  }

  async generateArtifacts(id: string): Promise<FinalArtifact[]> {
    return this.regenerateArtifacts(id);
  }

  async regenerateArtifacts(id: string): Promise<FinalArtifact[]> {
    const detail = this.requireSession(id);
    const result = await this.ai.analyzeSession({
      session: detail.session,
      segments: detail.segments,
      evidence: detail.evidence,
      notes: detail.notes,
      clicks: detail.clicks,
    });
    detail.artifacts = result.artifacts;
    detail.summary = result.summary;
    this.emit({ type: "session.state", sessionId: id, session: { ...detail.session } });
    return structuredClone(result.artifacts);
  }

  async updateArtifact(
    sessionId: string,
    artifactId: string,
    markdown: string,
  ): Promise<FinalArtifact> {
    const detail = this.requireSession(sessionId);
    const current = detail.artifacts.find((artifact) => artifact.id === artifactId);
    if (current?.markdown === markdown) return structuredClone(current);
    return updateArtifactContent(detail, artifactId, markdown, { source: "user", description: "Manual edit" }, {
      onArtifact: (artifact) => this.emit({ type: "artifact.updated", sessionId, artifact }),
    }).artifact;
  }

  async createArtifact(sessionId: string, input: { title: string; markdown?: string }): Promise<FinalArtifact> {
    const detail = this.requireSession(sessionId);
    return createArtifact(detail, input, "user", {
      onArtifact: (artifact) => this.emit({ type: "artifact.updated", sessionId, artifact }),
    }).artifact;
  }

  async renameArtifact(sessionId: string, artifactId: string, title: string): Promise<FinalArtifact> {
    const detail = this.requireSession(sessionId);
    return renameArtifact(detail, artifactId, title, { source: "user" }, {
      onArtifact: (artifact) => this.emit({ type: "artifact.updated", sessionId, artifact }),
    }).artifact;
  }

  async deleteArtifact(sessionId: string, artifactId: string): Promise<void> {
    const detail = this.requireSession(sessionId);
    deleteArtifact(detail, artifactId, { source: "user" }, {
      onArtifactDeleted: (deletedId) => this.emit({ type: "artifact.deleted", sessionId, artifactId: deletedId }),
    });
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
    return { ...note };
  }

  async sendAgentMessage(sessionId: string, text: string, context?: import("../bridge").AgentMessageContext) {
    return this.agentQueue.enqueue(sessionId, async () => {
      const detail = normalizeAgentState(this.requireSession(sessionId));
      return runAgentMessage(detail, this.ai, text, {
        onTurn: (turn) => this.emit({ type: "agent.turn", sessionId, turn }),
        onTask: (task) => this.emit({ type: "agent.task", sessionId, task }),
        onArtifact: (artifact) => this.emit({ type: "artifact.updated", sessionId, artifact }),
        onArtifactDeleted: (artifactId) => this.emit({ type: "artifact.deleted", sessionId, artifactId }),
      }, context);
    });
  }

  async undoArtifactRevision(sessionId: string, revisionId: string): Promise<FinalArtifact> {
    const detail = normalizeAgentState(this.requireSession(sessionId));
    return this.agentQueue.enqueue(sessionId, async () => undoAgentRevision(detail, revisionId, {
      onTurn: (turn) => this.emit({ type: "agent.turn", sessionId, turn }),
      onArtifact: (artifact) => this.emit({ type: "artifact.updated", sessionId, artifact }),
      onArtifactDeleted: (artifactId) => this.emit({ type: "artifact.deleted", sessionId, artifactId }),
    }));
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

  private async finalizeParts(
    parts: RawSessionParts,
    opts: { useAiTitle: boolean },
  ): Promise<SessionDetail> {
    const timeline: TimelineEntry[] = [{ kind: "state", at: 0, status: "active" }];
    for (const segment of parts.segments) {
      timeline.push({
        kind: segment.isCommand ? "command" : "transcript",
        at: segment.timestampMs,
        segment,
      });
    }
    for (const evidence of parts.evidence) {
      timeline.push({ kind: "evidence", at: evidence.timestampMs, evidence });
    }
    for (const note of parts.notes) {
      timeline.push({ kind: "note", at: note.timestampMs, note });
    }
    for (const message of parts.assistantMessages) {
      timeline.push({ kind: "assistant", at: message.timestampMs, message });
    }
    timeline.sort((a, b) => a.at - b.at);

    const result = await this.ai.analyzeSession({
      session: parts.session,
      segments: parts.segments,
      evidence: parts.evidence,
      notes: parts.notes,
      clicks: parts.clicks,
    });

    const session: Session = {
      ...parts.session,
      status: "review",
      title: opts.useAiTitle ? result.title : parts.session.title,
      stats: {
        eventCount:
          parts.segments.length + parts.evidence.length + parts.notes.length,
        evidenceCount: parts.evidence.length,
        noteCount: parts.notes.filter((n) => n.status !== "dismissed").length,
        transcriptSegments: parts.segments.length,
      },
    };

    return {
      session,
      segments: parts.segments,
      evidence: parts.evidence,
      notes: result.notes,
      assistantMessages: parts.assistantMessages,
      cursorSamples: parts.cursorSamples,
      clicks: parts.clicks,
      timeline,
      artifacts: result.artifacts,
      summary: result.summary,
      agentTurns: [],
      agentTasks: [],
      artifactRevisions: [],
    };
  }
}
