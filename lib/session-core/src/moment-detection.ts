/**
 * Moment detection: the rules that decide when narration should turn into a
 * captured moment (a screenshot/crop + a note candidate) without the user
 * having to click anything.
 *
 * This is deliberately a set of pure functions with no timers or I/O so the
 * exact same logic drives the mocked preview and the real desktop capture
 * pipeline — only the inputs (real STT vs scripted transcript) differ.
 */

import type {
  CommandKind,
  DetectedCommand,
  EvidenceType,
  NoteCategory,
  TriggerReason,
} from "./types";

interface PhraseRule {
  kind: CommandKind;
  phrases: string[];
}

// Ordered by priority — control commands win over content commands.
const COMMAND_RULES: PhraseRule[] = [
  {
    kind: "end",
    phrases: [
      "end session",
      "end the session",
      "stop session",
      "stop the session",
      "finish session",
      "that's it for now",
      "we're done here",
      "wrap it up",
    ],
  },
  {
    kind: "pause",
    phrases: ["pause capture", "pause recording", "stop listening", "hold on pause"],
  },
  {
    kind: "resume",
    phrases: ["resume capture", "resume recording", "start listening again", "continue capture"],
  },
  {
    kind: "ignore",
    phrases: [
      "ignore that",
      "ignore this",
      "don't save this",
      "do not save this",
      "scratch that",
      "forget that",
    ],
  },
  {
    kind: "capture",
    phrases: [
      "capture this",
      "screenshot this",
      "take a screenshot",
      "grab this",
      "save this screen",
      "capture the screen",
    ],
  },
  {
    kind: "note",
    phrases: ["note this", "make a note", "take a note", "jot this down", "add a note"],
  },
  {
    kind: "expected",
    phrases: ["expected behavior", "expected behaviour", "should be", "supposed to", "i expected"],
  },
  {
    kind: "actual",
    phrases: ["actual behavior", "actual behaviour", "actual result", "instead it", "what actually happens"],
  },
  {
    kind: "bug",
    phrases: [
      "this is a bug",
      "that's a bug",
      "there's a bug",
      "this is broken",
      "it's broken",
      "not working",
      "doesn't work",
      "this is wrong",
      "that's wrong",
      "shouldn't happen",
    ],
  },
];

const BUG_WORDS = [
  "bug",
  "broken",
  "wrong",
  "error",
  "crash",
  "fail",
  "failing",
  "doesn't work",
  "not working",
  "should not",
  "shouldn't",
  "glitch",
  "incorrect",
  "unexpected",
];

const UX_WORDS = [
  "confusing",
  "hard to",
  "difficult",
  "cluttered",
  "misaligned",
  "overlapping",
  "cut off",
  "too small",
  "too big",
  "spacing",
  "hidden",
  "can't find",
  "cant find",
  "awkward",
];

const RESEARCH_WORDS = [
  "compare",
  "versus",
  " vs ",
  "cheaper",
  "pricing",
  "competitor",
  "how much",
  "which one",
  "interesting",
  "note that",
];

const QUESTION_STARTS = ["how ", "what ", "why ", "when ", "where ", "can we ", "should we ", "is there "];

function normalize(text: string): string {
  return ` ${text.toLowerCase().replace(/[^a-z0-9']+/g, " ").replace(/\s+/g, " ").trim()} `;
}

/** Detect an explicit voice command in a transcript line, if any. */
export function detectCommand(text: string): DetectedCommand | null {
  const haystack = normalize(text);
  for (const rule of COMMAND_RULES) {
    for (const phrase of rule.phrases) {
      if (haystack.includes(` ${phrase} `) || haystack.includes(phrase)) {
        return { kind: rule.kind, phrase, confidence: 0.92 };
      }
    }
  }
  return null;
}

function containsAny(haystack: string, words: string[]): boolean {
  return words.some((w) => haystack.includes(w.trim()));
}

export interface Classification {
  category: NoteCategory;
  confidence: number;
}

/** Classify a free-form utterance into a note category. */
export function classifyText(text: string): Classification {
  const raw = text.toLowerCase();
  const haystack = normalize(text);

  if (containsAny(haystack, BUG_WORDS)) {
    return { category: "bug", confidence: 0.82 };
  }
  if (containsAny(haystack, UX_WORDS)) {
    return { category: "ux_issue", confidence: 0.74 };
  }
  if (raw.trim().endsWith("?") || QUESTION_STARTS.some((q) => haystack.includes(q))) {
    return { category: "question", confidence: 0.7 };
  }
  if (containsAny(raw, RESEARCH_WORDS)) {
    return { category: "research_note", confidence: 0.66 };
  }
  return { category: "unknown", confidence: 0.4 };
}

export interface CaptureContext {
  /** ms since the most recent click, or null if none yet. */
  msSinceLastClick: number | null;
  /** Whether the cursor has been dwelling in one spot. */
  dwelling: boolean;
  autoCapture: boolean;
}

export interface CaptureDecision {
  capture: boolean;
  reason: TriggerReason;
  type: EvidenceType;
}

/**
 * Decide whether a transcript line (plus cursor context) should trigger an
 * automatic evidence capture, and what kind.
 */
export function evaluateCapture(
  text: string,
  command: DetectedCommand | null,
  context: CaptureContext,
): CaptureDecision {
  if (command && (command.kind === "capture" || command.kind === "note")) {
    return { capture: true, reason: "explicit_command", type: "screenshot" };
  }
  if (command && command.kind === "bug") {
    return { capture: true, reason: "bug_language", type: "crop" };
  }

  if (!context.autoCapture) {
    return { capture: false, reason: "manual", type: "screenshot" };
  }

  const { category } = classifyText(text);

  if (
    category === "bug" &&
    context.msSinceLastClick != null &&
    context.msSinceLastClick < 2600
  ) {
    return { capture: true, reason: "click_then_comment", type: "before_after" };
  }
  if (category === "bug") {
    return { capture: true, reason: "bug_language", type: "crop" };
  }
  if (category === "ux_issue" && context.dwelling) {
    return { capture: true, reason: "cursor_dwell", type: "crop" };
  }
  if (category === "ux_issue") {
    return { capture: true, reason: "bug_language", type: "crop" };
  }

  return { capture: false, reason: "manual", type: "screenshot" };
}

const REASON_LABELS: Record<TriggerReason, string> = {
  explicit_command: "You asked to capture this",
  bug_language: "Bug language detected",
  cursor_dwell: "Cursor dwell on element",
  click_then_comment: "Click followed by a comment",
  visual_diff: "Screen changed significantly",
  manual: "Captured manually",
};

export function describeTrigger(reason: TriggerReason): string {
  return REASON_LABELS[reason];
}
