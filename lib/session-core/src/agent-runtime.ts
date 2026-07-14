import type {
  AgentArtifactAction,
  AgentMessageContext,
  AgentMessageResult,
  AIProvider,
} from "./bridge";
import {
  applyArtifactActions,
  ArtifactConflictError,
  ArtifactValidationError,
  normalizeArtifactState,
  undoArtifactRevision as undoRevision,
  type ArtifactRuntimeHooks,
} from "./artifact-runtime";
import type {
  AgentTask,
  AgentTurn,
  ArtifactRevision,
  FinalArtifact,
  SessionDetail,
} from "./types";
import { createId } from "./util";

const MAX_AGENT_MESSAGE_LENGTH = 8_000;

export interface AgentRuntimeHooks extends ArtifactRuntimeHooks {
  onTurn?(turn: AgentTurn): void;
  onTask?(task: AgentTask): void;
}

function ensureAgentState(detail: SessionDetail): void {
  detail.agentTurns ??= [];
  detail.agentTasks ??= [];
  detail.artifactRevisions ??= [];
  normalizeArtifactState(detail);
}

function nextTimestamp(detail: SessionDetail, increment = 20): number {
  const latest = detail.agentTurns.reduce((value, turn) => Math.max(value, turn.timestampMs), detail.session.durationMs);
  return latest + increment;
}

function pushTurn(detail: SessionDetail, turn: AgentTurn, hooks: AgentRuntimeHooks): void {
  detail.agentTurns.push(turn);
  hooks.onTurn?.(structuredClone(turn));
}

function lineDelta(before: string, after: string): { additions: number; deletions: number } {
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  const beforeCounts = new Map<string, number>();
  for (const line of beforeLines) beforeCounts.set(line, (beforeCounts.get(line) ?? 0) + 1);
  let common = 0;
  for (const line of afterLines) {
    const count = beforeCounts.get(line) ?? 0;
    if (count > 0) {
      common += 1;
      beforeCounts.set(line, count - 1);
    }
  }
  return {
    additions: Math.max(0, afterLines.length - common),
    deletions: Math.max(0, beforeLines.length - common),
  };
}

function normalizeMessage(text: string): string {
  const message = text.trim();
  if (!message) throw new ArtifactValidationError("Agent message cannot be empty");
  if (message.length > MAX_AGENT_MESSAGE_LENGTH) {
    throw new ArtifactValidationError(`Agent message cannot exceed ${MAX_AGENT_MESSAGE_LENGTH} characters`);
  }
  return message;
}

function legacyWriteAction(
  detail: SessionDetail,
  write: NonNullable<Awaited<ReturnType<AIProvider["respondToMessage"]>>["write"]>,
): AgentArtifactAction | null {
  const artifact = detail.artifacts.find((item) => item.kind === write.artifactKind);
  if (!artifact) return null;
  return {
    type: "artifact.update",
    artifactId: artifact.id,
    markdown: write.markdown,
    description: write.description,
    expectedVersion: artifact.version ?? 1,
  };
}

function toolTurnForRevision(
  detail: SessionDetail,
  revision: ArtifactRevision,
  artifact: FinalArtifact,
  taskId: string,
): AgentTurn {
  const delta = lineDelta(revision.previousMarkdown, revision.markdown);
  const operation = revision.operation ?? "update";
  const verb = operation === "create"
    ? "Created"
    : operation === "rename"
      ? "Renamed"
      : operation === "delete"
        ? "Deleted"
        : "Wrote";
  return {
    id: createId("turn"),
    sessionId: detail.session.id,
    timestampMs: nextTimestamp(detail),
    kind: "tool",
    activityKind: "write",
    text: `${verb} ${revision.title ?? artifact.title}`,
    status: "completed",
    artifactId: artifact.id,
    revisionId: revision.id,
    taskId,
    additions: operation === "delete" ? 0 : delta.additions,
    deletions: operation === "create" ? 0 : delta.deletions,
  };
}

function result(detail: SessionDetail, error?: AgentMessageResult["error"]): AgentMessageResult {
  return {
    turns: structuredClone(detail.agentTurns),
    tasks: structuredClone(detail.agentTasks),
    artifacts: structuredClone(detail.artifacts),
    revisions: structuredClone(detail.artifactRevisions),
    error,
  };
}

function errorInfo(error: unknown): NonNullable<AgentMessageResult["error"]> {
  if (error instanceof ArtifactConflictError) {
    return { code: error.code, message: error.message, retryable: true };
  }
  if (error instanceof ArtifactValidationError) {
    return { code: error.code, message: error.message, retryable: false };
  }
  return {
    code: "agent_provider_error",
    message: error instanceof Error ? error.message : "The agent could not complete this request",
    retryable: true,
  };
}

export async function runAgentMessage(
  detail: SessionDetail,
  ai: AIProvider,
  text: string,
  hooks: AgentRuntimeHooks = {},
  context?: AgentMessageContext,
): Promise<AgentMessageResult> {
  ensureAgentState(detail);
  const message = normalizeMessage(text);
  const userTurn: AgentTurn = {
    id: createId("turn"),
    sessionId: detail.session.id,
    timestampMs: nextTimestamp(detail),
    kind: "user",
    text: message,
    status: "completed",
  };
  pushTurn(detail, userTurn, hooks);

  const task: AgentTask = {
    id: createId("task"),
    sessionId: detail.session.id,
    title: "Review request",
    specialist: "notes",
    status: "running",
    createdAt: new Date().toISOString(),
  };
  detail.agentTasks.unshift(task);
  hooks.onTask?.(structuredClone(task));
  const analysisTurn: AgentTurn = {
    id: createId("turn"),
    sessionId: detail.session.id,
    timestampMs: nextTimestamp(detail),
    kind: "activity",
    activityKind: "analysis",
    text: "Reviewing the request and relevant session context",
    status: "running",
    taskId: task.id,
  };
  pushTurn(detail, analysisTurn, hooks);

  try {
    const plan = await ai.respondToMessage({
      message,
      session: detail.session,
      notes: detail.notes,
      evidence: detail.evidence,
      artifacts: detail.artifacts,
      recentTurns: detail.agentTurns.slice(-16),
      context,
    });
    analysisTurn.status = "completed";
    hooks.onTurn?.(structuredClone(analysisTurn));
    task.title = plan.task.title;
    task.specialist = plan.task.specialist;
    hooks.onTask?.(structuredClone(task));

    for (const activity of plan.activities) {
      if (activity.kind === "write") continue;
      pushTurn(detail, {
        id: createId("turn"),
        sessionId: detail.session.id,
        timestampMs: nextTimestamp(detail),
        kind: "activity",
        activityKind: activity.kind,
        text: activity.text,
        status: activity.kind === "error" ? "error" : "completed",
        taskId: task.id,
      }, hooks);
    }

    const actions = [...(plan.actions ?? [])];
    if (!actions.length && plan.write) {
      const legacy = legacyWriteAction(detail, plan.write);
      if (legacy) actions.push(legacy);
    }
    const mutations = applyArtifactActions(detail, actions, hooks);
    for (const mutation of mutations) {
      pushTurn(detail, toolTurnForRevision(detail, mutation.revision, mutation.artifact, task.id), hooks);
    }

    pushTurn(detail, {
      id: createId("turn"),
      sessionId: detail.session.id,
      timestampMs: nextTimestamp(detail),
      kind: "assistant",
      text: plan.reply,
      status: "completed",
      taskId: task.id,
    }, hooks);
    task.status = "completed";
    task.completedAt = new Date().toISOString();
    task.summary = plan.reply;
    hooks.onTask?.(structuredClone(task));
    return result(detail);
  } catch (error) {
    const failure = errorInfo(error);
    analysisTurn.status = "error";
    hooks.onTurn?.(structuredClone(analysisTurn));
    task.status = "failed";
    task.completedAt = new Date().toISOString();
    task.summary = failure.message;
    hooks.onTask?.(structuredClone(task));
    pushTurn(detail, {
      id: createId("turn"),
      sessionId: detail.session.id,
      timestampMs: nextTimestamp(detail),
      kind: "activity",
      activityKind: "error",
      text: failure.message,
      status: "error",
      taskId: task.id,
    }, hooks);
    pushTurn(detail, {
      id: createId("turn"),
      sessionId: detail.session.id,
      timestampMs: nextTimestamp(detail),
      kind: "assistant",
      text: failure.retryable
        ? "I couldn't complete that safely. Your files were left unchanged, and you can retry the request."
        : "I couldn't apply that request because it was invalid. Your files were left unchanged.",
      status: "error",
      taskId: task.id,
    }, hooks);
    return result(detail, failure);
  }
}

export function undoAgentRevision(
  detail: SessionDetail,
  revisionId: string,
  hooks: AgentRuntimeHooks = {},
): FinalArtifact {
  ensureAgentState(detail);
  const artifact = undoRevision(detail, revisionId, hooks);
  pushTurn(detail, {
    id: createId("turn"),
    sessionId: detail.session.id,
    timestampMs: nextTimestamp(detail),
    kind: "activity",
    activityKind: "undo",
    text: `Undid changes to ${artifact.title}`,
    status: "completed",
    artifactId: artifact.id,
    revisionId,
  }, hooks);
  return artifact;
}

export function normalizeAgentState(detail: SessionDetail): SessionDetail {
  ensureAgentState(detail);
  return detail;
}

/** Serializes agent work per session while allowing different sessions to run independently. */
export class AgentSessionQueue {
  private readonly tails = new Map<string, Promise<void>>();

  enqueue<T>(sessionId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(sessionId) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(operation);
    const tail = current.then(() => undefined, () => undefined);
    this.tails.set(sessionId, tail);
    void tail.finally(() => {
      if (this.tails.get(sessionId) === tail) this.tails.delete(sessionId);
    });
    return current;
  }
}
