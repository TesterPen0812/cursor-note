import assert from "node:assert/strict";
import test from "node:test";
import {
  AgentSessionQueue,
  ArtifactConflictError,
  ArtifactValidationError,
  MockDesktopBridge,
  MockAIProvider,
  applyArtifactActions,
  createArtifact,
  deleteArtifact,
  normalizeAgentState,
  renameArtifact,
  runAgentMessage,
  undoArtifactRevision,
  updateArtifactContent,
  type AIProvider,
  type AgentProviderResult,
  type FinalArtifact,
  type SessionDetail,
} from "../src/index";

function artifact(id: string, title: string, markdown = `# ${title}`): FinalArtifact {
  return {
    id,
    sessionId: "session-1",
    kind: title.includes("Bug") ? "bug_report" : "structured_notes",
    title,
    markdown,
    createdAt: "2026-07-11T00:00:00.000Z",
    edited: false,
    modelInfo: { provider: "test", model: "test" },
  };
}

function detail(): SessionDetail {
  return normalizeAgentState({
    session: {
      id: "session-1",
      mode: "bug_report",
      status: "review",
      title: "Checkout review",
      startedAt: "2026-07-11T00:00:00.000Z",
      endedAt: "2026-07-11T00:02:00.000Z",
      durationMs: 120_000,
      localPath: "/tmp/session-1",
      settings: {
        hotkey: "⌥⌘S",
        captureScreen: true,
        captureMic: true,
        captureCursor: true,
        autoCapture: true,
        redactSensitive: true,
        aiQuality: "mock",
        storagePath: "/tmp",
      },
      stats: { eventCount: 0, evidenceCount: 0, noteCount: 0, transcriptSegments: 0 },
    },
    segments: [],
    evidence: [],
    notes: [],
    assistantMessages: [],
    cursorSamples: [],
    clicks: [],
    timeline: [],
    artifacts: [
      artifact("notes", "Structured notes"),
      artifact("bugs", "Bug report"),
    ],
    summary: null,
    agentTurns: [],
    agentTasks: [],
    artifactRevisions: [],
  });
}

test("artifact lifecycle records revisions and restores a deletion", () => {
  const session = detail();
  const created = createArtifact(session, { title: "Follow-up", markdown: "# Follow-up\n\nInitial" });
  assert.equal(created.artifact.version, 1);
  assert.equal(created.revision.operation, "create");

  const renamed = renameArtifact(session, created.artifact.id, "Follow-up actions", {
    expectedVersion: 1,
  });
  assert.equal(renamed.artifact.title, "Follow-up actions");
  assert.equal(renamed.artifact.version, 2);

  const updated = updateArtifactContent(session, created.artifact.id, "# Follow-up actions\n\nDone", {
    expectedVersion: 2,
  });
  assert.equal(updated.artifact.version, 3);
  assert.equal(updated.revision.previousMarkdown, "# Follow-up\n\nInitial");

  const deletion = deleteArtifact(session, created.artifact.id, { expectedVersion: 3 });
  assert.equal(session.artifacts.some((item) => item.id === created.artifact.id), false);
  const restored = undoArtifactRevision(session, deletion.id);
  assert.equal(restored.title, "Follow-up actions");
  assert.equal(restored.markdown, "# Follow-up actions\n\nDone");
  assert.equal(session.artifacts.some((item) => item.id === restored.id), true);
});

test("stale undo refuses to overwrite a newer edit", () => {
  const session = detail();
  const first = updateArtifactContent(session, "notes", "# Notes\n\nFirst", { expectedVersion: 1 });
  updateArtifactContent(session, "notes", "# Notes\n\nSecond", { expectedVersion: 2 });
  assert.throws(() => undoArtifactRevision(session, first.revision.id), ArtifactConflictError);
  assert.equal(session.artifacts.find((item) => item.id === "notes")?.markdown, "# Notes\n\nSecond");
});

test("artifact action batches roll back completely when one action is invalid", () => {
  const session = detail();
  const before = structuredClone(session.artifacts);
  assert.throws(() => applyArtifactActions(session, [
    { type: "artifact.create", title: "Temporary", markdown: "# Temporary" },
    { type: "artifact.create", title: "Structured notes", markdown: "# Duplicate" },
  ]), ArtifactValidationError);
  assert.deepEqual(session.artifacts, before);
  assert.equal(session.artifactRevisions.length, 0);
});

test("agent targets the currently open artifact", async () => {
  const session = detail();
  const beforeNotes = session.artifacts.find((item) => item.id === "notes")?.markdown;
  const result = await runAgentMessage(
    session,
    new MockAIProvider(),
    "Add precise reproduction steps",
    {},
    { activeArtifactId: "bugs" },
  );
  assert.equal(result.error, undefined);
  assert.equal(session.artifacts.find((item) => item.id === "notes")?.markdown, beforeNotes);
  assert.match(session.artifacts.find((item) => item.id === "bugs")?.markdown ?? "", /precise reproduction steps/i);
  assert.equal(session.agentTasks[0].status, "completed");
  assert.equal(session.agentTurns.some((turn) => turn.status === "running"), false);
});

test("read-only requests do not create revisions", async () => {
  const session = detail();
  const result = await runAgentMessage(
    session,
    new MockAIProvider(),
    "Explain what is in this file",
    {},
    { activeArtifactId: "notes" },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.revisions.length, 0);
  assert.match(result.turns.at(-1)?.text ?? "", /currently says/i);
});

test("agent can create, rename, and delete a custom artifact", async () => {
  const session = detail();
  await runAgentMessage(session, new MockAIProvider(), "Create a file called Release checklist");
  const custom = session.artifacts.find((item) => item.kind === "custom");
  assert.ok(custom);
  assert.equal(custom.title, "Release checklist");

  await runAgentMessage(
    session,
    new MockAIProvider(),
    "Rename this file to Launch checklist",
    {},
    { activeArtifactId: custom.id },
  );
  assert.equal(session.artifacts.find((item) => item.id === custom.id)?.title, "Launch checklist");

  const deletion = await runAgentMessage(
    session,
    new MockAIProvider(),
    "Delete this file",
    {},
    { activeArtifactId: custom.id },
  );
  assert.equal(deletion.error, undefined);
  assert.equal(session.artifacts.some((item) => item.id === custom.id), false);
  assert.equal(session.artifactRevisions[0].operation, "delete");
});

test("provider failures produce visible failed work without changing artifacts", async () => {
  const session = detail();
  const before = structuredClone(session.artifacts);
  const failingProvider: AIProvider = {
    name: "failing",
    model: "failing",
    analyzeSession: async () => { throw new Error("unused"); },
    respondToMessage: async () => { throw new Error("Provider unavailable"); },
  };
  const result = await runAgentMessage(session, failingProvider, "Update the notes");
  assert.equal(result.error?.code, "agent_provider_error");
  assert.equal(result.error?.retryable, true);
  assert.deepEqual(session.artifacts, before);
  assert.equal(session.agentTasks[0].status, "failed");
  assert.equal(session.agentTurns.some((turn) => turn.activityKind === "error"), true);
});

test("invalid provider actions roll back prior actions in the same response", async () => {
  const session = detail();
  const provider: AIProvider = {
    name: "invalid",
    model: "invalid",
    analyzeSession: async () => { throw new Error("unused"); },
    respondToMessage: async (): Promise<AgentProviderResult> => ({
      reply: "Done",
      task: { title: "Invalid batch", specialist: "notes" },
      activities: [],
      actions: [
        { type: "artifact.create", title: "Should roll back", markdown: "# Temporary" },
        { type: "artifact.update", artifactId: "missing", markdown: "Nope", description: "Invalid" },
      ],
    }),
  };
  const before = structuredClone(session.artifacts);
  const result = await runAgentMessage(session, provider, "Run invalid batch");
  assert.equal(result.error?.code, "artifact_validation");
  assert.deepEqual(session.artifacts, before);
  assert.equal(session.artifactRevisions.length, 0);
});

test("agent writes without an expected artifact version are rejected", async () => {
  const session = detail();
  const provider: AIProvider = {
    name: "unsafe",
    model: "unsafe",
    analyzeSession: async () => { throw new Error("unused"); },
    respondToMessage: async (): Promise<AgentProviderResult> => ({
      reply: "Done",
      task: { title: "Unsafe write", specialist: "notes" },
      activities: [],
      actions: [{ type: "artifact.update", artifactId: "notes", markdown: "# Overwrite" }],
    }),
  };
  const before = session.artifacts.find((item) => item.id === "notes")?.markdown;
  const result = await runAgentMessage(session, provider, "Overwrite the notes");
  assert.equal(result.error?.code, "artifact_validation");
  assert.equal(session.artifacts.find((item) => item.id === "notes")?.markdown, before);
  assert.equal(session.agentTurns.some((turn) => turn.status === "running"), false);
});

test("session queue serializes work for the same session", async () => {
  const queue = new AgentSessionQueue();
  const order: string[] = [];
  const first = queue.enqueue("same", async () => {
    order.push("first:start");
    await new Promise((resolve) => setTimeout(resolve, 20));
    order.push("first:end");
    return 1;
  });
  const second = queue.enqueue("same", async () => {
    order.push("second:start");
    order.push("second:end");
    return 2;
  });
  assert.deepEqual(await Promise.all([first, second]), [1, 2]);
  assert.deepEqual(order, ["first:start", "first:end", "second:start", "second:end"]);
});

test("empty and overlong agent messages are rejected before mutation", async () => {
  const session = detail();
  await assert.rejects(() => runAgentMessage(session, new MockAIProvider(), "   "), ArtifactValidationError);
  await assert.rejects(() => runAgentMessage(session, new MockAIProvider(), "x".repeat(8_001)), ArtifactValidationError);
  assert.equal(session.agentTurns.length, 0);
  assert.equal(session.agentTasks.length, 0);
});

test("mock desktop bridge preserves the complete agent and artifact flow", async () => {
  const bridge = new MockDesktopBridge();
  await Promise.resolve();
  const sessions = await bridge.listSessions();
  assert.ok(sessions.length > 0);
  const sessionId = sessions[0].id;
  const initial = await bridge.getSession(sessionId);
  assert.ok(initial);
  const focused = initial.artifacts[0];
  assert.ok(focused);

  const events: import("../src/index").BridgeEvent[] = [];
  const unsubscribe = bridge.subscribe((event) => events.push(event));
  const readOnly = await bridge.sendAgentMessage(
    sessionId,
    "Explain what is in this file",
    { activeArtifactId: focused.id },
  );
  assert.equal(readOnly.error, undefined);
  assert.equal(readOnly.revisions.length, 0);

  await bridge.sendAgentMessage(sessionId, "Create a file called Release checklist");
  let current = await bridge.getSession(sessionId);
  const custom = current?.artifacts.find((item) => item.title === "Release checklist");
  assert.ok(custom);

  await bridge.sendAgentMessage(sessionId, "Delete this file", { activeArtifactId: custom.id });
  current = await bridge.getSession(sessionId);
  assert.equal(current?.artifacts.some((item) => item.id === custom.id), false);
  const deletion = current?.artifactRevisions.find((item) => item.artifactId === custom.id && item.operation === "delete");
  assert.ok(deletion);
  assert.equal(events.some((event) => event.type === "artifact.deleted" && event.artifactId === custom.id), true);

  const analysisEvents = events.filter((event): event is Extract<import("../src/index").BridgeEvent, { type: "agent.turn" }> => event.type === "agent.turn" && event.turn.activityKind === "analysis");
  assert.equal(analysisEvents.some((event) => event.turn.status === "running"), true);
  assert.equal(analysisEvents.some((event) => event.turn.status === "completed"), true);

  await bridge.undoArtifactRevision(sessionId, deletion.id);
  current = await bridge.getSession(sessionId);
  assert.equal(current?.artifacts.some((item) => item.id === custom.id), true);
  unsubscribe();
});
