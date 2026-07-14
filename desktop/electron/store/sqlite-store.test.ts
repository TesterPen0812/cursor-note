import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { DEFAULT_SETTINGS, type SessionDetail } from "@workspace/session-core";
import { SqliteSessionStore } from "./sqlite-store";

function workspaceDetail(): SessionDetail {
  const now = "2026-07-14T12:00:00.000Z";
  return {
    session: {
      id: "workspace-1",
      mode: "notes",
      status: "review",
      title: "Notes workspace",
      startedAt: now,
      endedAt: now,
      durationMs: 0,
      localPath: "/tmp/cursor-note/workspace-1",
      settings: { ...DEFAULT_SETTINGS },
      stats: { eventCount: 0, evidenceCount: 0, noteCount: 1, transcriptSegments: 0 },
    },
    segments: [],
    evidence: [],
    notes: [],
    assistantMessages: [],
    cursorSamples: [],
    clicks: [],
    timeline: [{ kind: "state", at: 0, status: "review" }],
    artifacts: [{
      id: "note-1",
      sessionId: "workspace-1",
      kind: "custom",
      title: "Release checklist",
      markdown: "- Run tests\n- Capture screenshots",
      createdAt: now,
      updatedAt: now,
      version: 2,
      edited: true,
      modelInfo: { provider: "local", model: "test" },
    }],
    summary: null,
    agentTurns: [],
    agentTasks: [],
    artifactRevisions: [],
  };
}

test("SQLite persists note workspace content and settings across process restarts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cursor-note-store-"));
  const databasePath = join(directory, "sessions.db");
  try {
    const first = new SqliteSessionStore(databasePath);
    first.init();
    first.saveSettings({ ...DEFAULT_SETTINGS, aiQuality: "high" });
    first.upsertSession(workspaceDetail());
    first.close();

    const reopened = new SqliteSessionStore(databasePath);
    reopened.init();
    const loaded = reopened.loadSession("workspace-1");
    assert.equal(reopened.getSettings()?.aiQuality, "high");
    assert.equal(loaded?.artifacts[0]?.title, "Release checklist");
    assert.equal(loaded?.artifacts[0]?.markdown, "- Run tests\n- Capture screenshots");
    assert.equal(reopened.listSessions().length, 1);

    reopened.deleteSession("workspace-1");
    assert.equal(reopened.loadSession("workspace-1"), null);
    reopened.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
