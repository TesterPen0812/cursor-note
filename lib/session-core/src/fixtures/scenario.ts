/**
 * Scripted content for the mock bridge: one "live" scenario that plays out in
 * real time when you start a session in the preview, plus a couple of
 * pre-recorded sessions for the history list. Timestamps are real ms offsets
 * from session start so the timer and timeline share one clock.
 */

import type {
  AssistantMessage,
  ClickEvent,
  CommandKind,
  CursorSample,
  EvidenceAsset,
  EvidenceType,
  NoteCandidate,
  NoteCategory,
  Session,
  SessionSettings,
  TranscriptSegment,
  TriggerReason,
} from "../types";
import { createId } from "../util";
import {
  generateScreenshot,
  type Highlight,
  type SceneKey,
} from "./screenshots";

export interface ScenarioCapture {
  type: EvidenceType;
  reason: TriggerReason;
  scene: SceneKey;
  beforeScene?: SceneKey;
  afterScene?: SceneKey;
  highlight?: Highlight;
  cursor?: { normalizedX: number; normalizedY: number };
  description: string;
  triggerPhrase?: string;
  note?: {
    category: NoteCategory;
    inferredMeaning: string;
    neededEvidence?: string[];
    confidence?: number;
  };
}

export interface Beat {
  atMs: number;
  text: string;
  uncertain?: boolean;
  forceCommand?: CommandKind;
  click?: { normalizedX: number; normalizedY: number; targetLabel: string };
  capture?: ScenarioCapture;
  assistant?: { kind: AssistantMessage["kind"]; text: string };
}

export interface RawSessionParts {
  session: Session;
  segments: TranscriptSegment[];
  evidence: EvidenceAsset[];
  notes: NoteCandidate[];
  clicks: ClickEvent[];
  assistantMessages: AssistantMessage[];
  cursorSamples: CursorSample[];
}

export const DEFAULT_SETTINGS: SessionSettings = {
  hotkey: "⌥⌘S",
  captureScreen: true,
  captureMic: true,
  captureCursor: true,
  autoCapture: true,
  redactSensitive: true,
  aiQuality: "mock",
  storagePath: "~/Library/Application Support/CursorNote/sessions",
};

/** The canonical "annual pricing toggle is broken" walkthrough. ~30s. */
export const PRICING_SCENARIO: Beat[] = [
  {
    atMs: 1500,
    text: "Okay, I'm on the pricing page and I want to walk through something.",
  },
  {
    atMs: 4200,
    text: "Let me switch to the annual billing option up here.",
    click: {
      normalizedX: 0.38,
      normalizedY: 0.255,
      targetLabel: "Annual toggle",
    },
  },
  {
    atMs: 7000,
    text: "See how the Pro price still says twenty-nine dollars a month? That looks wrong.",
    capture: {
      type: "before_after",
      reason: "click_then_comment",
      scene: "pricing_annual",
      beforeScene: "pricing",
      afterScene: "pricing_annual",
      highlight: { x: 0.49, y: 0.42, w: 0.17, h: 0.08, label: "Pro price" },
      cursor: { normalizedX: 0.57, normalizedY: 0.46 },
      description:
        "Pro plan price after toggling to Annual — still shows $29/mo.",
      triggerPhrase: "that looks wrong",
      note: {
        category: "bug",
        inferredMeaning: "Annual toggle does not update the Pro plan price",
        neededEvidence: ["network request for plan pricing"],
        confidence: 0.86,
      },
    },
  },
  {
    atMs: 10200,
    text: "That's a bug — the annual price should be discounted.",
    forceCommand: "bug",
  },
  {
    atMs: 13000,
    text: "The expected behavior is the price updates to the discounted annual rate.",
    forceCommand: "expected",
  },
  {
    atMs: 15800,
    text: "The actual behavior is it stays on the monthly price.",
    forceCommand: "actual",
  },
  {
    atMs: 18800,
    text: "Also, the Choose button on the Pro card feels cramped against the edge.",
    capture: {
      type: "crop",
      reason: "cursor_dwell",
      scene: "pricing",
      highlight: { x: 0.52, y: 0.685, w: 0.19, h: 0.06, label: "Choose (Pro)" },
      cursor: { normalizedX: 0.6, normalizedY: 0.71 },
      description:
        "Choose button on the Pro card, tight spacing near the card edge.",
      note: {
        category: "ux_issue",
        inferredMeaning: "Pro card CTA has cramped spacing",
        confidence: 0.71,
      },
    },
    assistant: {
      kind: "confirmation",
      text: "Noted a UX issue on the Pro card CTA and attached a crop.",
    },
  },
  {
    atMs: 22000,
    text: "Note this: we should compare our annual discount against the competitor's.",
    capture: {
      type: "screenshot",
      reason: "explicit_command",
      scene: "pricing_annual",
      cursor: { normalizedX: 0.5, normalizedY: 0.4 },
      description: "Full pricing page for competitor comparison follow-up.",
      note: {
        category: "research_note",
        inferredMeaning: "Compare annual discount vs competitor pricing",
        confidence: 0.64,
      },
    },
  },
  {
    atMs: 25200,
    text: "How much does the team plan cost per seat again?",
    assistant: {
      kind: "clarifying_question",
      text: "Want me to capture the team plan card as well?",
    },
  },
  {
    atMs: 28000,
    text: "Okay, I think that's everything for the pricing page. End session.",
    forceCommand: "end",
  },
];

// ---------------------------------------------------------------------------
// Pre-recorded history sessions
// ---------------------------------------------------------------------------

function seg(
  sessionId: string,
  at: number,
  text: string,
  command?: CommandKind,
): TranscriptSegment {
  return {
    id: createId("seg"),
    sessionId,
    timestampMs: at,
    endMs: at + 2200,
    text,
    confidence: 0.9,
    uncertain: false,
    isCommand: command != null,
    command: command
      ? { kind: command, phrase: text, confidence: 0.9 }
      : undefined,
  };
}

function makeEvidence(
  sessionId: string,
  at: number,
  scene: SceneKey,
  reason: TriggerReason,
  description: string,
  highlight?: Highlight,
): EvidenceAsset {
  const img = generateScreenshot(scene, { highlight, badge: "REC" });
  return {
    id: createId("ev"),
    sessionId,
    type: "screenshot",
    timestampMs: at,
    imageUrl: img.dataUrl,
    width: img.width,
    height: img.height,
    triggerReason: reason,
    transcriptExcerpt: description,
    aiDescription: description,
    relatedSegmentIds: [],
    redactionApplied: false,
    windowTitle: "Acme",
    appName: "Google Chrome",
  };
}

function daysAgoIso(days: number, minutes: number): string {
  const base = new Date("2026-07-09T15:00:00.000Z").getTime();
  return new Date(base - days * 86400000 - minutes * 60000).toISOString();
}

export function buildDemoSessions(): RawSessionParts[] {
  const results: RawSessionParts[] = [];

  // --- Session 1: checkout tax bug -----------------------------------------
  {
    const id = createId("ses");
    const ev1 = makeEvidence(
      id,
      6400,
      "checkout",
      "bug_language",
      "Checkout total does not include tax line in the summary.",
      { x: 0.52, y: 0.55, w: 0.2, h: 0.07, label: "Total" },
    );
    const notes: NoteCandidate[] = [
      {
        id: createId("note"),
        sessionId: id,
        timestampMs: 6400,
        category: "bug",
        userWords:
          "the total at the bottom doesn't add the tax, it's off by five bucks",
        inferredMeaning:
          "Checkout total omits tax, undercharging by the tax amount",
        confidence: 0.83,
        evidenceAssetIds: [ev1.id],
        neededEvidence: [],
        status: "draft",
      },
      {
        id: createId("note"),
        sessionId: id,
        timestampMs: 11800,
        category: "ux_issue",
        userWords: "the payment error message is really easy to miss up there",
        inferredMeaning: "Payment error placement has low visibility",
        confidence: 0.68,
        evidenceAssetIds: [],
        neededEvidence: ["screenshot of the error state"],
        status: "draft",
      },
    ];
    results.push({
      session: baseSession(
        id,
        "Checkout total ignores tax",
        "bug_report",
        138000,
        daysAgoIso(1, 20),
      ),
      segments: [
        seg(id, 1200, "I'm going to run through the checkout flow."),
        seg(id, 4000, "Adding a couple items and heading to payment."),
        seg(
          id,
          6400,
          "Wait — the total at the bottom doesn't add the tax, it's off by five bucks.",
          "bug",
        ),
        seg(
          id,
          9200,
          "The expected behavior is the total includes tax.",
          "expected",
        ),
        seg(
          id,
          11800,
          "Also the payment error message is really easy to miss up there.",
        ),
        seg(id, 14500, "End session.", "end"),
      ],
      evidence: [ev1],
      notes,
      clicks: [
        {
          id: createId("clk"),
          timestampMs: 3800,
          x: 900,
          y: 620,
          normalizedX: 0.7,
          normalizedY: 0.77,
          button: "left",
          targetLabel: "Continue to payment",
        },
      ],
      assistantMessages: [
        {
          id: createId("ast"),
          sessionId: id,
          timestampMs: 6600,
          kind: "confirmation",
          text: "Captured the checkout summary and logged a bug.",
        },
      ],
      cursorSamples: [],
    });
  }

  // --- Session 2: settings research notes ----------------------------------
  {
    const id = createId("ses");
    const ev1 = makeEvidence(
      id,
      5200,
      "settings",
      "cursor_dwell",
      "Notification settings — Push toggle is off by default.",
      { x: 0.24, y: 0.42, w: 0.42, h: 0.08, label: "Push: Off" },
    );
    const notes: NoteCandidate[] = [
      {
        id: createId("note"),
        sessionId: id,
        timestampMs: 5200,
        category: "research_note",
        userWords:
          "interesting that push is off by default, most competitors have it on",
        inferredMeaning: "Consider enabling push notifications by default",
        confidence: 0.6,
        evidenceAssetIds: [ev1.id],
        neededEvidence: [],
        status: "draft",
      },
      {
        id: createId("note"),
        sessionId: id,
        timestampMs: 9000,
        category: "question",
        userWords: "do we even send SMS anywhere in the product right now",
        inferredMeaning: "Is SMS notification actually implemented?",
        confidence: 0.55,
        evidenceAssetIds: [],
        neededEvidence: [],
        status: "draft",
      },
    ];
    results.push({
      session: baseSession(
        id,
        "Notification defaults review",
        "research",
        96000,
        daysAgoIso(3, 240),
      ),
      segments: [
        seg(id, 1400, "Looking at the notification settings screen."),
        seg(
          id,
          5200,
          "Interesting that push is off by default, most competitors have it on.",
        ),
        seg(id, 9000, "Do we even send SMS anywhere in the product right now?"),
        seg(id, 12000, "That's it for now.", "end"),
      ],
      evidence: [ev1],
      notes,
      clicks: [],
      assistantMessages: [],
      cursorSamples: [],
    });
  }

  return results;
}

function baseSession(
  id: string,
  title: string,
  mode: Session["mode"],
  durationMs: number,
  startedAt: string,
): Session {
  return {
    id,
    mode,
    status: "review",
    title,
    startedAt,
    endedAt: new Date(new Date(startedAt).getTime() + durationMs).toISOString(),
    durationMs,
    localPath: `${DEFAULT_SETTINGS.storagePath}/${id}`,
    settings: { ...DEFAULT_SETTINGS },
    stats: {
      eventCount: 0,
      evidenceCount: 0,
      noteCount: 0,
      transcriptSegments: 0,
    },
  };
}
