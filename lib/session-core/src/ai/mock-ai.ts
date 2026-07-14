/**
 * Mock AI provider.
 *
 * Turns a raw session timeline into a summary, refined note candidates, and
 * the four deliverables (structured notes, bug report, coding-agent prompt,
 * JSON export). It is deterministic and needs no API keys, so the whole review
 * flow works offline in the preview and as the desktop default. A real
 * provider is a later adapter behind the same `AIProvider` interface.
 */

import type {
  AIProvider,
  AIProviderInput,
  AIProviderResult,
  AgentProviderInput,
  AgentProviderResult,
} from "../bridge";
import type {
  FinalArtifact,
  NoteCandidate,
  NoteCategory,
  SessionSummaryReport,
  TranscriptSegment,
} from "../types";
import { createId } from "../util";

const MODEL = "mock-analyst-v1";

const CATEGORY_LABELS: Record<NoteCategory, string> = {
  bug: "Bugs",
  ux_issue: "UX issues",
  research_note: "Research notes",
  question: "Open questions",
  task: "Tasks",
  unknown: "Other observations",
};

function firstWords(text: string, count: number): string {
  const words = text.trim().split(/\s+/).slice(0, count).join(" ");
  return words.replace(/[.,;:]$/, "");
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function commandText(
  segments: TranscriptSegment[],
  kind: "expected" | "actual",
): string | null {
  const seg = segments.find((s) => s.command?.kind === kind);
  if (!seg) return null;
  // Strip the command phrase itself for a cleaner sentence.
  return seg.text.replace(/^(the\s+)?(expected|actual)\s+(behaviou?r|result)\s+is\s*/i, "").trim();
}

function pickPrimaryBug(notes: NoteCandidate[]): NoteCandidate | null {
  const bugs = notes
    .filter((n) => n.category === "bug" && n.status !== "dismissed")
    .sort((a, b) => b.confidence - a.confidence);
  if (bugs.length > 0) return bugs[0];
  const anything = notes.filter((n) => n.status !== "dismissed");
  return anything[0] ?? null;
}

function buildReproSteps(input: AIProviderInput, bug: NoteCandidate | null): string[] {
  const steps: string[] = [];
  const firstEvidence = input.evidence[0];
  const startWindow = firstEvidence?.windowTitle ?? firstEvidence?.appName ?? "the app";
  steps.push(`Open ${startWindow}.`);

  const labelledClicks = input.clicks.filter((c) => c.targetLabel).slice(0, 4);
  for (const click of labelledClicks) {
    steps.push(`Click "${click.targetLabel}".`);
  }

  if (bug) {
    steps.push(`Observe the area described as: ${firstWords(bug.userWords, 12)}.`);
  }
  if (steps.length < 2) {
    steps.push("Reproduce the interaction described in the notes.");
  }
  return steps;
}

function buildSummary(
  notes: NoteCandidate[],
  bugCount: number,
  questionCount: number,
): SessionSummaryReport {
  const active = notes.filter((n) => n.status !== "dismissed");
  const avgConfidence =
    active.length > 0
      ? active.reduce((sum, n) => sum + n.confidence, 0) / active.length
      : 0.5;
  const findings = active.slice(0, 5).map((n) => n.inferredMeaning || n.userWords);
  const headline =
    bugCount > 0
      ? `${bugCount} bug${bugCount === 1 ? "" : "s"} and ${
          active.length - bugCount
        } other note${active.length - bugCount === 1 ? "" : "s"} captured`
      : `${active.length} note${active.length === 1 ? "" : "s"} captured`;

  return {
    headline,
    overview:
      "Session narration was segmented and classified. Evidence was linked to each note by timestamp and cursor position. Review the items below, edit anything that's off, then export.",
    keyFindings: findings,
    bugCount,
    noteCount: active.length,
    questionCount,
    confidence: avgConfidence,
  };
}

function buildStructuredNotes(
  sessionId: string,
  notes: NoteCandidate[],
): FinalArtifact {
  const active = notes.filter((n) => n.status !== "dismissed");
  const groups = new Map<NoteCategory, NoteCandidate[]>();
  for (const note of active) {
    const list = groups.get(note.category) ?? [];
    list.push(note);
    groups.set(note.category, list);
  }

  const order: NoteCategory[] = [
    "bug",
    "ux_issue",
    "question",
    "research_note",
    "task",
    "unknown",
  ];
  const sections: string[] = ["# Session notes", ""];
  for (const category of order) {
    const items = groups.get(category);
    if (!items || items.length === 0) continue;
    sections.push(`## ${CATEGORY_LABELS[category]}`);
    for (const note of items) {
      sections.push(
        `- **${note.inferredMeaning || firstWords(note.userWords, 10)}**`,
      );
      sections.push(`  - You said: "${note.userWords}"`);
      if (note.evidenceAssetIds.length > 0) {
        sections.push(
          `  - Evidence: ${note.evidenceAssetIds.length} attached · confidence ${pct(note.confidence)}`,
        );
      } else {
        sections.push(`  - Confidence ${pct(note.confidence)}`);
      }
      if (note.neededEvidence.length > 0) {
        sections.push(`  - Still needs: ${note.neededEvidence.join(", ")}`);
      }
    }
    sections.push("");
  }

  return {
    id: createId("art"),
    sessionId,
    kind: "structured_notes",
    title: "Structured notes",
    markdown: sections.join("\n").trim(),
    createdAt: new Date().toISOString(),
    edited: false,
    modelInfo: { provider: "mock", model: MODEL },
  };
}

function buildBugReport(
  input: AIProviderInput,
  bug: NoteCandidate | null,
): FinalArtifact {
  const { session, segments, evidence } = input;
  const title = bug
    ? `Bug: ${firstWords(bug.inferredMeaning || bug.userWords, 8)}`
    : `Report: ${session.title}`;
  const steps = buildReproSteps(input, bug);
  const expected =
    commandText(segments, "expected") ??
    (bug ? "The interaction behaves correctly and the UI updates as expected." : "—");
  const actual =
    commandText(segments, "actual") ??
    (bug ? bug.inferredMeaning || bug.userWords : "—");
  const relatedEvidence = evidence.filter(
    (e) => !bug || bug.evidenceAssetIds.includes(e.id) || e.triggerReason !== "manual",
  );

  const lines: string[] = [];
  lines.push(`# ${title}`, "");
  lines.push(`**Summary:** ${bug ? bug.inferredMeaning || bug.userWords : "See notes."}`, "");
  lines.push("## Steps to reproduce");
  steps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
  lines.push("");
  lines.push("## Expected", expected, "");
  lines.push("## Actual", actual, "");
  lines.push("## Evidence");
  if (relatedEvidence.length === 0) {
    lines.push("- No screenshots captured for this item.");
  } else {
    for (const e of relatedEvidence.slice(0, 6)) {
      lines.push(
        `- ${e.aiDescription ?? "Screenshot"} _(at ${Math.round(e.timestampMs / 1000)}s, ${e.triggerReason.replace(/_/g, " ")})_`,
      );
    }
  }
  lines.push("");
  lines.push("## Confidence & assumptions");
  lines.push(`- Confidence: ${pct(bug?.confidence ?? 0.6)}`);
  lines.push(
    "- Assumption: the environment and account state match what was on screen during capture.",
  );
  if (bug && bug.neededEvidence.length > 0) {
    lines.push(`- Missing evidence: ${bug.neededEvidence.join(", ")}`);
  }

  return {
    id: createId("art"),
    sessionId: session.id,
    kind: "bug_report",
    title: "Bug report",
    markdown: lines.join("\n"),
    createdAt: new Date().toISOString(),
    edited: false,
    modelInfo: { provider: "mock", model: MODEL },
  };
}

function buildCodingPrompt(
  input: AIProviderInput,
  bug: NoteCandidate | null,
): FinalArtifact {
  const { session } = input;
  const steps = buildReproSteps(input, bug);
  const expected =
    commandText(input.segments, "expected") ??
    "The described interaction works correctly.";
  const actual =
    commandText(input.segments, "actual") ??
    (bug ? bug.inferredMeaning || bug.userWords : "See notes.");

  const lines: string[] = [];
  lines.push("You are an AI coding agent. Fix the following issue.", "");
  lines.push("## Context");
  lines.push(
    `A user recorded a screen + voice session ("${session.title}") and the following issue was extracted.`,
    "",
  );
  lines.push("## Problem");
  lines.push(bug ? bug.inferredMeaning || bug.userWords : "See the notes below.", "");
  lines.push("## Steps to reproduce");
  steps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
  lines.push("");
  lines.push("## Expected vs actual");
  lines.push(`- Expected: ${expected}`);
  lines.push(`- Actual: ${actual}`, "");
  lines.push("## Relevant evidence");
  const ev = input.evidence.slice(0, 5);
  if (ev.length === 0) {
    lines.push("- (No screenshots attached.)");
  } else {
    ev.forEach((e) =>
      lines.push(`- ${e.aiDescription ?? "Screenshot"} at ~${Math.round(e.timestampMs / 1000)}s`),
    );
  }
  lines.push("");
  lines.push("## Constraints");
  lines.push("- Do not change unrelated behavior.");
  lines.push("- Add or update tests that cover the reproduction steps.", "");
  lines.push("## Acceptance criteria");
  lines.push("- The steps to reproduce no longer produce the actual (buggy) result.");
  lines.push("- The expected behavior is verified by an automated test.");

  return {
    id: createId("art"),
    sessionId: session.id,
    kind: "coding_agent_prompt",
    title: "AI coding-agent prompt",
    markdown: lines.join("\n"),
    createdAt: new Date().toISOString(),
    edited: false,
    modelInfo: { provider: "mock", model: MODEL },
  };
}

function buildJsonArtifact(input: AIProviderInput): FinalArtifact {
  const payload = {
    schema: "session-capture/v1",
    session: {
      id: input.session.id,
      title: input.session.title,
      mode: input.session.mode,
      durationMs: input.session.durationMs,
    },
    notes: input.notes.map((n) => ({
      category: n.category,
      userWords: n.userWords,
      inferredMeaning: n.inferredMeaning,
      confidence: n.confidence,
      evidence: n.evidenceAssetIds,
    })),
    evidence: input.evidence.map((e) => ({
      id: e.id,
      type: e.type,
      at: e.timestampMs,
      triggerReason: e.triggerReason,
      description: e.aiDescription,
    })),
  };
  return {
    id: createId("art"),
    sessionId: input.session.id,
    kind: "session_json",
    title: "JSON export",
    markdown: "```json\n" + JSON.stringify(payload, null, 2) + "\n```",
    json: payload,
    createdAt: new Date().toISOString(),
    edited: false,
    modelInfo: { provider: "mock", model: MODEL },
  };
}

export class MockAIProvider implements AIProvider {
  readonly name = "mock";
  readonly model = MODEL;
  readonly isReal = false;

  async analyzeSession(input: AIProviderInput): Promise<AIProviderResult> {
    const notes = input.notes.map((n) => ({ ...n }));
    const bugCount = notes.filter(
      (n) => n.category === "bug" && n.status !== "dismissed",
    ).length;
    const questionCount = notes.filter(
      (n) => n.category === "question" && n.status !== "dismissed",
    ).length;
    const primaryBug = pickPrimaryBug(notes);

    const title = primaryBug
      ? `Bug: ${firstWords(primaryBug.inferredMeaning || primaryBug.userWords, 7)}`
      : input.session.title;

    const summary = buildSummary(notes, bugCount, questionCount);
    const artifacts: FinalArtifact[] = [
      buildBugReport(input, primaryBug),
      buildStructuredNotes(input.session.id, notes),
      buildCodingPrompt(input, primaryBug),
      buildJsonArtifact(input),
    ];

    return { title, summary, notes, artifacts };
  }

  async respondToMessage(input: AgentProviderInput): Promise<AgentProviderResult> {
    const request = input.message.trim();
    const lower = request.toLowerCase();
    const preferredKind = lower.includes("prompt")
      ? "coding_agent_prompt"
      : lower.includes("bug") || lower.includes("reproduction")
        ? "bug_report"
        : "structured_notes";
    const target = input.artifacts.find((artifact) => artifact.id === input.context?.activeArtifactId)
      ?? input.artifacts.find((artifact) => artifact.kind === preferredKind)
      ?? input.artifacts.find((artifact) => artifact.kind === "structured_notes")
      ?? input.artifacts[0];

    const specialist = preferredKind === "bug_report"
      ? "bugs"
      : preferredKind === "coding_agent_prompt"
        ? "prompt"
        : "notes";
    const targetLabel = target?.title ?? "session notes";
    const explicitDelete = /\b(delete|remove)\b/.test(lower) && /\b(file|artifact|document|this)\b/.test(lower);
    const renameMatch = request.match(/\brename(?:\s+(?:this|the)\s+(?:file|artifact|document))?\s+(?:to\s+)?["“]?([^"”]+?)["”]?[.!]?$/i);
    const createMatch = request.match(/\b(?:create|make|add)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:file|document|artifact)(?:\s+(?:called|named))?\s+["“]?([^"”]+?)["”]?(?:\s+with\s+(.+))?[.!]?$/i);
    const readOnly = /\b(explain|summari[sz]e|what(?:'s| is) in|review)\b/.test(lower)
      && !/\b(edit|change|update|rewrite|add|create|delete|remove|rename)\b/.test(lower);

    if (explicitDelete && target) {
      return {
        reply: `I deleted ${target.title}. The deletion is revision-backed, so it can be undone safely.`,
        task: { title: `Delete ${target.title}`, specialist },
        activities: [
          { kind: "analysis", text: `Confirmed the request explicitly targets ${target.title}` },
          { kind: "write", text: `Deleted ${target.title}` },
        ],
        actions: [{
          type: "artifact.delete",
          artifactId: target.id,
          expectedVersion: target.version ?? 1,
        }],
      };
    }

    if (renameMatch && target) {
      const title = renameMatch[1].trim();
      return {
        reply: `I renamed ${target.title} to ${title}.`,
        task: { title: `Rename ${target.title}`, specialist },
        activities: [
          { kind: "analysis", text: `Checked the requested name against existing files` },
          { kind: "write", text: `Renamed ${target.title}` },
        ],
        actions: [{
          type: "artifact.rename",
          artifactId: target.id,
          title,
          expectedVersion: target.version ?? 1,
        }],
      };
    }

    if (createMatch) {
      const title = createMatch[1].trim().replace(/[.!]+$/, "");
      const body = createMatch[2]?.trim();
      return {
        reply: `I created ${title} and added it to the session files.`,
        task: { title: `Create ${title}`, specialist: "notes" },
        activities: [
          { kind: "analysis", text: "Checked the requested file name and session context" },
          { kind: "write", text: `Created ${title}` },
        ],
        actions: [{
          type: "artifact.create",
          title,
          markdown: `# ${title}\n\n${body || "Created from the agent conversation."}`,
        }],
      };
    }

    if (readOnly) {
      const excerpt = target?.markdown
        .replace(/^#{1,6}\s+/gm, "")
        .split("\n")
        .filter(Boolean)
        .slice(0, 3)
        .join(" ") ?? "There is no generated file to review yet.";
      return {
        reply: `${targetLabel} currently says: ${excerpt}`,
        task: { title: `Review ${targetLabel}`, specialist },
        activities: [
          { kind: "analysis", text: `Read ${targetLabel} without changing it` },
        ],
        actions: [],
      };
    }
    const updateHeading = preferredKind === "bug_report" ? "Agent refinement" : "Requested update";
    const cleanRequest = request.replace(/[.\s]+$/, "");
    const nextMarkdown = target
      ? `${target.markdown.trim()}\n\n## ${updateHeading}\n\n- ${cleanRequest}.\n- Linked evidence and original capture wording were preserved.`
      : `# Session notes\n\n## Requested update\n\n- ${cleanRequest}.`;

    return {
      reply: `I updated ${targetLabel} and kept the original transcript and evidence intact. You can open the file from the sidebar or undo the write here.`,
      task: {
        title: preferredKind === "bug_report"
          ? "Refine bug report"
          : preferredKind === "coding_agent_prompt"
            ? "Refine coding-agent prompt"
            : "Refine session notes",
        specialist,
      },
      activities: [
        { kind: "analysis", text: "Reviewed the request against the session transcript and linked evidence" },
        { kind: "spawn", text: `Started a ${specialist} specialist` },
        { kind: "write", text: `Updated ${targetLabel}` },
      ],
      actions: target ? [{
        type: "artifact.update",
        artifactId: target.id,
        markdown: nextMarkdown,
        description: `Agent update: ${cleanRequest}`,
        expectedVersion: target.version ?? 1,
      }] : [],
    };
  }
}
