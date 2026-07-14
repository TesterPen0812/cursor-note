/**
 * Export helpers. Turn a generated artifact into a downloadable/copyable
 * payload. Used identically by the preview (browser download) and desktop
 * (write to disk) — only how the ExportResult is consumed differs.
 */

import type { ExportFormat, ExportResult } from "./bridge";
import type { FinalArtifact, SessionDetail } from "./types";
import { slugify } from "./util";

function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/`{1,3}([^`]*)`{1,3}/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/^\s*>\s?/gm, "")
    .trim();
}

/** Full structured snapshot of a session, used for the JSON export artifact. */
export function buildSessionExport(detail: SessionDetail): Record<string, unknown> {
  const { session } = detail;
  return {
    schema: "session-capture/v1",
    session: {
      id: session.id,
      title: session.title,
      mode: session.mode,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      durationMs: session.durationMs,
    },
    summary: detail.summary,
    transcript: detail.segments.map((s) => ({
      at: s.timestampMs,
      text: s.text,
      confidence: s.confidence,
      isCommand: s.isCommand,
      command: s.command?.kind,
    })),
    evidence: detail.evidence.map((e) => ({
      id: e.id,
      type: e.type,
      at: e.timestampMs,
      triggerReason: e.triggerReason,
      triggerPhrase: e.triggerPhrase,
      description: e.aiDescription,
      cursor: e.cursor ? { x: e.cursor.normalizedX, y: e.cursor.normalizedY } : null,
    })),
    notes: detail.notes.map((n) => ({
      id: n.id,
      category: n.category,
      userWords: n.userWords,
      inferredMeaning: n.inferredMeaning,
      confidence: n.confidence,
      status: n.status,
      evidence: n.evidenceAssetIds,
    })),
    artifacts: detail.artifacts.map((a) => ({
      kind: a.kind,
      title: a.title,
      markdown: a.markdown,
    })),
  };
}

const EXT: Record<ExportFormat, string> = {
  markdown: "md",
  json: "json",
  text: "txt",
};

const MIME: Record<ExportFormat, string> = {
  markdown: "text/markdown",
  json: "application/json",
  text: "text/plain",
};

export function exportArtifact(
  detail: SessionDetail,
  artifact: FinalArtifact,
  format: ExportFormat,
): ExportResult {
  const base = `${slugify(detail.session.title)}-${artifact.kind}`;
  const filename = `${base}.${EXT[format]}`;

  let content: string;
  if (format === "json") {
    const payload =
      artifact.json ??
      (artifact.kind === "session_json"
        ? buildSessionExport(detail)
        : { title: artifact.title, kind: artifact.kind, markdown: artifact.markdown });
    content = JSON.stringify(payload, null, 2);
  } else if (format === "text") {
    content = stripMarkdown(artifact.markdown);
  } else {
    content = artifact.markdown;
  }

  return { filename, mime: MIME[format], content };
}
