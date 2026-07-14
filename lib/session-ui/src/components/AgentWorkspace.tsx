import { useMemo, useState, type FormEvent } from "react";
import {
  PiArrowUp,
  PiBug,
  PiCaretDown,
  PiCaretRight,
  PiCheckCircle,
  PiCircleNotch,
  PiFileText,
  PiFolder,
  PiImage,
  PiNote,
  PiPlus,
  PiRobot,
  PiSparkle,
  PiSpinnerGap,
  PiSubtitles,
  PiUser,
  PiWaveform,
} from "react-icons/pi";
import { formatClock } from "@workspace/session-core";
import type {
  AgentTask,
  AgentTurn,
  ArtifactRevision,
  AssistantMessage,
  EvidenceAsset,
  FinalArtifact,
  NoteCandidate,
  TranscriptSegment,
} from "@workspace/session-core";
import { cn } from "../cn";

export type WorkspaceSurface =
  | { kind: "conversation" }
  | { kind: "transcript" }
  | { kind: "timeline" }
  | { kind: "note"; id: string }
  | { kind: "evidence"; id: string }
  | { kind: "artifact"; id: string }
  | { kind: "task"; id: string };

export function AgentSidebar({
  title,
  notes,
  evidence,
  artifacts,
  tasks,
  selected,
  onSelect,
  variant = "panel",
  showConversation = false,
}: {
  title: string;
  notes: NoteCandidate[];
  evidence: EvidenceAsset[];
  artifacts: FinalArtifact[];
  tasks: AgentTask[];
  selected: WorkspaceSurface;
  onSelect: (surface: WorkspaceSurface) => void;
  variant?: "sidebar" | "panel";
  showConversation?: boolean;
}) {
  const [open, setOpen] = useState({ notes: true, evidence: true, files: true, agents: true });
  const toggle = (key: keyof typeof open) => setOpen((state) => ({ ...state, [key]: !state[key] }));

  return (
    <div className={cn("flex h-full min-h-0 flex-col pb-2", variant === "panel" ? "px-3" : "px-2")}>
      {showConversation && <button
        type="button"
        onClick={() => onSelect({ kind: "conversation" })}
        className={cn(
          "mb-3 flex w-full items-center gap-2 rounded-[11px] px-3 py-2.5 text-left text-[13px] font-medium",
          selected.kind === "conversation" ? "bg-white/85 shadow-[0_1px_2px_rgba(0,0,0,0.035)] dark:bg-white/[0.08]" : "hover:bg-black/[0.035] dark:hover:bg-white/[0.05]",
        )}
      >
        <PiWaveform className="text-[16px]" />
        <span className="min-w-0 flex-1 truncate">{title}</span>
      </button>}

      <div className="cn-scrollbar min-h-0 flex-1 overflow-y-auto pb-5">
        <SidebarGroup variant={variant} title="Notes" count={notes.length} open={open.notes} onToggle={() => toggle("notes")}>
          {notes.map((note) => (
            <SidebarRow
              key={note.id}
              icon={note.category === "bug" ? <PiBug /> : <PiNote />}
              label={note.inferredMeaning}
              meta={formatClock(note.timestampMs)}
              selected={selected.kind === "note" && selected.id === note.id}
              onClick={() => onSelect({ kind: "note", id: note.id })}
            />
          ))}
          {!notes.length && <SidebarEmpty>Notes appear as the agent captures them.</SidebarEmpty>}
        </SidebarGroup>

        <SidebarGroup variant={variant} title="Evidence" count={evidence.length} open={open.evidence} onToggle={() => toggle("evidence")}>
          {evidence.map((item) => (
            <SidebarRow
              key={item.id}
              icon={<PiImage />}
              label={item.aiDescription || "Captured screenshot"}
              meta={formatClock(item.timestampMs)}
              selected={selected.kind === "evidence" && selected.id === item.id}
              onClick={() => onSelect({ kind: "evidence", id: item.id })}
            />
          ))}
          {!evidence.length && <SidebarEmpty>Evidence appears at meaningful moments.</SidebarEmpty>}
        </SidebarGroup>

        <SidebarGroup variant={variant} title="Files" count={artifacts.length} open={open.files} onToggle={() => toggle("files")}>
          {artifacts.map((artifact) => (
            <SidebarRow
              key={artifact.id}
              icon={<PiFileText />}
              label={artifact.title}
              meta={artifact.edited ? "edited" : undefined}
              selected={selected.kind === "artifact" && selected.id === artifact.id}
              onClick={() => onSelect({ kind: "artifact", id: artifact.id })}
            />
          ))}
          {!artifacts.length && <SidebarEmpty>Files are assembled after capture.</SidebarEmpty>}
        </SidebarGroup>

        <SidebarGroup variant={variant} title="Sub-agents" count={tasks.length} open={open.agents} onToggle={() => toggle("agents")}>
          {tasks.map((task) => (
            <SidebarRow
              key={task.id}
              icon={task.status === "running" ? <PiSpinnerGap className="animate-spin" /> : <PiRobot />}
              label={task.title}
              meta={task.status}
              selected={selected.kind === "task" && selected.id === task.id}
              onClick={() => onSelect({ kind: "task", id: task.id })}
            />
          ))}
          {!tasks.length && <SidebarEmpty>Specialists appear only when useful.</SidebarEmpty>}
        </SidebarGroup>
      </div>
    </div>
  );
}

function SidebarGroup({ title, count, open, onToggle, children, variant }: { title: string; count: number; open: boolean; onToggle: () => void; children: React.ReactNode; variant: "sidebar" | "panel" }) {
  return (
    <section className={cn("mb-2", variant === "panel" && "rounded-[15px] bg-[#f1f1ef] p-1.5 dark:bg-white/[0.06]")}>
      <button type="button" onClick={onToggle} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] font-medium text-[#777] dark:text-[#aaa]">
        <span className="flex-1">{title}</span>
        <span className="text-[10px] tabular-nums text-muted-foreground">{count}</span>
        {open ? <PiCaretDown /> : <PiCaretRight />}
      </button>
      {open && <div className="mt-1 space-y-0.5">{children}</div>}
    </section>
  );
}

function SidebarRow({ icon, label, meta, selected, onClick }: { icon: React.ReactNode; label: string; meta?: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex w-full items-start gap-2.5 rounded-[10px] px-3 py-2 text-left text-[12px] leading-4 transition-colors",
        selected ? "bg-white/90 text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.035)] dark:bg-white/[0.08]" : "text-[#555] hover:bg-black/[0.035] dark:text-[#bdbdbd] dark:hover:bg-white/[0.05]",
      )}
    >
      <span className="mt-px shrink-0 text-[15px] text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 line-clamp-2">{label}</span>
      {meta && <span className="shrink-0 text-[9px] capitalize text-muted-foreground">{meta}</span>}
    </button>
  );
}

function SidebarEmpty({ children }: { children: React.ReactNode }) {
  return <p className="px-3 py-2 text-[11px] leading-4 text-muted-foreground">{children}</p>;
}

type StreamItem =
  | { id: string; at: number; kind: "user"; text: string }
  | { id: string; at: number; kind: "assistant"; text: string }
  | { id: string; at: number; kind: "activity"; turn: AgentTurn }
  | { id: string; at: number; kind: "tool"; turn: AgentTurn };

function groupTranscript(segments: TranscriptSegment[]): StreamItem[] {
  const groups: TranscriptSegment[][] = [];
  for (const segment of segments) {
    const previous = groups.at(-1)?.at(-1);
    if (!previous || segment.timestampMs - previous.endMs > 3600 || groups.at(-1)!.length >= 3) groups.push([segment]);
    else groups.at(-1)!.push(segment);
  }
  return groups.map((group) => ({
    id: `speech-${group[0].id}`,
    at: group[0].timestampMs,
    kind: "user" as const,
    text: group.map((segment) => segment.text).join(" "),
  }));
}

export function ConversationStream({
  segments,
  assistantMessages,
  agentTurns,
  notes,
  evidence,
  artifacts,
  revisions,
  onOpenArtifact,
  onOpenEvidence,
  onUndo,
  live = false,
}: {
  segments: TranscriptSegment[];
  assistantMessages: AssistantMessage[];
  agentTurns: AgentTurn[];
  notes: NoteCandidate[];
  evidence: EvidenceAsset[];
  artifacts: FinalArtifact[];
  revisions: ArtifactRevision[];
  onOpenArtifact: (id: string) => void;
  onOpenEvidence: (id: string) => void;
  onUndo: (id: string) => void;
  live?: boolean;
}) {
  const items = useMemo(() => {
    const stream: StreamItem[] = groupTranscript(segments);
    for (const message of assistantMessages) stream.push({ id: message.id, at: message.timestampMs + 5, kind: "assistant", text: message.text });
    for (const item of evidence) stream.push({
      id: `capture-${item.id}`,
      at: item.timestampMs + 2,
      kind: "activity",
      turn: { id: `capture-${item.id}`, sessionId: item.sessionId, timestampMs: item.timestampMs, kind: "activity", activityKind: "capture", text: item.aiDescription || "Captured evidence", evidenceId: item.id, status: "completed" },
    });
    for (const note of notes) stream.push({
      id: `note-${note.id}`,
      at: note.timestampMs + 4,
      kind: "activity",
      turn: { id: `note-${note.id}`, sessionId: note.sessionId, timestampMs: note.timestampMs, kind: "activity", activityKind: "note", text: `Created ${note.category.replaceAll("_", " ")} note`, status: "completed" },
    });
    if (!live && artifacts.length) {
      const base = Math.max(0, ...segments.map((segment) => segment.endMs)) + 100;
      const finalizedArtifacts = artifacts.filter((artifact) => !revisions.some(
        (revision) => revision.artifactId === artifact.id && revision.operation === "create",
      ));
      finalizedArtifacts.forEach((artifact, index) => stream.push({
        id: `file-${artifact.id}`,
        at: base + index,
        kind: "activity",
        turn: { id: `file-${artifact.id}`, sessionId: artifact.sessionId, timestampMs: base + index, kind: "activity", activityKind: "write", text: `Prepared ${artifact.title}`, artifactId: artifact.id, status: "completed" },
      }));
    }
    for (const turn of agentTurns) {
      stream.push(turn.kind === "user"
        ? { id: turn.id, at: turn.timestampMs, kind: "user", text: turn.text }
        : turn.kind === "assistant"
          ? { id: turn.id, at: turn.timestampMs, kind: "assistant", text: turn.text }
          : { id: turn.id, at: turn.timestampMs, kind: turn.kind, turn });
    }
    return stream.sort((a, b) => a.at - b.at);
  }, [agentTurns, artifacts, assistantMessages, evidence, live, notes, revisions, segments]);

  return (
    <div className="space-y-7 pb-8">
      {!items.length && (
        <div className="py-24 text-center">
          <PiSparkle className="mx-auto text-2xl text-muted-foreground" />
          <h2 className="mt-4 text-[20px] font-semibold tracking-[-0.025em]">Talk and point naturally</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">Your narration becomes a conversation. Notes, evidence, and agent work appear quietly as they happen.</p>
        </div>
      )}
      {items.map((item) => {
        if (item.kind === "user") return <UserTurn key={item.id} text={item.text} />;
        if (item.kind === "assistant") return <AssistantTurn key={item.id} text={item.text} />;
        return (
          <ActivityTurn
            key={item.id}
            turn={item.turn}
            artifact={item.turn.artifactId ? artifacts.find((artifact) => artifact.id === item.turn.artifactId) : undefined}
            revision={item.turn.revisionId ? revisions.find((revision) => revision.id === item.turn.revisionId) : undefined}
            onOpenArtifact={onOpenArtifact}
            onOpenEvidence={onOpenEvidence}
            onUndo={onUndo}
          />
        );
      })}
    </div>
  );
}

function UserTurn({ text }: { text: string }) {
  return (
    <div className="flex justify-end pl-16">
      <div className="max-w-[520px] rounded-[18px] bg-[#efefed] px-4 py-3 text-[14px] leading-6 text-[#292929] dark:bg-white/[0.09] dark:text-[#eee]">{text}</div>
    </div>
  );
}

function AssistantTurn({ text }: { text: string }) {
  return (
    <div className="flex max-w-[680px] gap-3 text-[14px] leading-6">
      <PiSparkle className="mt-1.5 shrink-0 text-[15px] text-muted-foreground" />
      <p>{text}</p>
    </div>
  );
}

function ActivityTurn({ turn, artifact, revision, onOpenArtifact, onOpenEvidence, onUndo }: { turn: AgentTurn; artifact?: FinalArtifact; revision?: ArtifactRevision; onOpenArtifact: (id: string) => void; onOpenEvidence: (id: string) => void; onUndo: (id: string) => void }) {
  const [expanded, setExpanded] = useState(turn.kind === "tool");
  const displayedArtifact = artifact ?? revision?.previousArtifact;
  const canUndo = !!revision && !revision.undoneAt && (
    revision.operation === "delete"
      ? !artifact
      : !!artifact
        && artifact.version === revision.versionAfter
        && artifact.markdown === revision.markdown
        && (!revision.title || artifact.title === revision.title)
  );
  const icon = turn.status === "running"
    ? <PiCircleNotch className="animate-spin" />
    : turn.activityKind === "capture"
      ? <PiImage />
      : turn.activityKind === "note"
        ? <PiNote />
        : turn.activityKind === "spawn"
          ? <PiRobot />
          : turn.activityKind === "write"
            ? <PiFileText />
            : turn.activityKind === "complete" || turn.activityKind === "undo"
              ? <PiCheckCircle />
              : <PiSubtitles />;
  const clickable = artifact || turn.evidenceId || revision;
  return (
    <div className="relative ml-2 border-l border-black/[0.075] pl-6 dark:border-white/[0.1]">
      <span className="absolute -left-[8px] top-0 flex h-[15px] w-[15px] items-center justify-center bg-white text-[14px] text-[#8b8b8b] dark:bg-[#111] dark:text-[#aaa]">{icon}</span>
      <button
        type="button"
        disabled={!clickable}
        onClick={() => {
          if (turn.kind === "tool") setExpanded((value) => !value);
          else if (artifact) onOpenArtifact(artifact.id);
          else if (turn.evidenceId) onOpenEvidence(turn.evidenceId);
        }}
        className={cn("flex min-h-5 w-full items-start gap-2 text-left text-[13px] leading-5 text-[#777] dark:text-[#aaa]", clickable && "hover:text-foreground")}
      >
        <span>{turn.text}</span>
        {turn.additions != null && <span className="ml-1 text-[#1c9a57]">+{turn.additions}</span>}
        {turn.deletions != null && <span className="text-[#d84b44]">-{turn.deletions}</span>}
        {turn.kind === "tool" && <PiCaretDown className={cn("mt-1 transition-transform", !expanded && "-rotate-90")} />}
      </button>
      {expanded && displayedArtifact && (
        <div className="mt-3 overflow-hidden rounded-[12px] bg-[#f4faf6] ring-1 ring-[#dcece1] dark:bg-[#13231a] dark:ring-[#284a34]">
          <button type="button" disabled={!artifact} onClick={() => artifact && onOpenArtifact(artifact.id)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] text-muted-foreground hover:bg-black/[0.025] disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-white/[0.04]">
            <PiFileText />
            <span className="font-medium text-foreground">{displayedArtifact.title}</span>
            <span className="ml-auto">{artifact ? "Open file" : "Deleted"}</span>
          </button>
          <pre className="max-h-40 overflow-hidden whitespace-pre-wrap border-t border-[#dcece1] px-4 py-3 font-mono text-[11px] leading-5 text-[#395443] dark:border-[#284a34] dark:text-[#aed0b8]">{displayedArtifact.markdown.split("\n").slice(-8).join("\n")}</pre>
          {canUndo && revision && (
            <div className="flex justify-end border-t border-[#dcece1] px-3 py-2 dark:border-[#284a34]">
              <button type="button" onClick={() => onUndo(revision.id)} className="text-[11px] font-medium text-[#53715c] hover:text-foreground dark:text-[#9fc1a9]">{revision.operation === "delete" ? "Restore file" : revision.operation === "create" ? "Undo creation" : revision.operation === "rename" ? "Undo rename" : "Undo write"}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AgentComposer({ onSend, disabled = false, placeholder = "Ask Cursor Note to edit, explain, or organise…" }: { onSend: (text: string) => Promise<void> | void; disabled?: boolean; placeholder?: string }) {
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = value.trim();
    if (!text || disabled || sending) return;
    setValue("");
    setSending(true);
    try { await onSend(text); } finally { setSending(false); }
  };
  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-[780px] px-5 pb-4 sm:px-8">
      <div className="flex min-h-11 items-end gap-2 rounded-[18px] bg-white px-2 py-1.5 shadow-[0_7px_28px_rgba(0,0,0,0.07)] ring-1 ring-black/[0.08] dark:bg-[#1b1b1b] dark:ring-white/[0.1]">
        <button type="button" className="cn-icon-button h-8 w-8 shrink-0" aria-label="Add context"><PiPlus /></button>
        <textarea
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          rows={1}
          placeholder={placeholder}
          className="max-h-28 min-h-8 flex-1 resize-none bg-transparent px-1 py-1.5 text-[13px] leading-5 outline-none placeholder:text-muted-foreground"
        />
        <button type="submit" disabled={!value.trim() || disabled || sending} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#777] text-white transition-colors hover:bg-[#333] disabled:opacity-35 dark:bg-[#ddd] dark:text-[#222]">
          {sending ? <PiSpinnerGap className="animate-spin" /> : <PiArrowUp />}
        </button>
      </div>
      <div className="mt-2 flex items-center gap-4 px-2 text-[10px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><PiFolder /> Local session</span>
        <span className="inline-flex items-center gap-1.5"><PiCheckCircle /> Direct edits with undo</span>
      </div>
    </form>
  );
}
