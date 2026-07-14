import { useEffect, useState } from "react";
import {
  PiArrowClockwise,
  PiBug,
  PiCaretRight,
  PiCheck,
  PiCheckCircle,
  PiCopy,
  PiCursor,
  PiDotsThree,
  PiDownloadSimple,
  PiFileCode,
  PiFileText,
  PiFolder,
  PiImage,
  PiMagnifyingGlass,
  PiMicrophone,
  PiMonitor,
  PiNote,
  PiPencilSimple,
  PiShieldCheck,
  PiSparkle,
  PiTerminal,
  PiTrash,
  PiWaveform,
  PiX,
} from "react-icons/pi";
import { formatClock, formatDuration } from "@workspace/session-core";
import type {
  EvidenceAsset,
  FinalArtifact,
  NoteCandidate,
  NoteCategory,
  TimelineEntry,
} from "@workspace/session-core";
import { useBridge, useEnvironment, useSessionDetail } from "../bridge-context";
import { cn } from "../cn";
import { Layout } from "../components/Layout";
import { MarkdownView } from "../components/MarkdownView";
import { useNav } from "../navigation";

type FilterKey = "all" | "bugs" | "questions" | "actions";

const filters: Array<{ key: FilterKey; label: string; categories: NoteCategory[] | null }> = [
  { key: "all", label: "All notes", categories: null },
  { key: "bugs", label: "Bugs", categories: ["bug", "ux_issue"] },
  { key: "questions", label: "Questions", categories: ["question"] },
  { key: "actions", label: "Actions", categories: ["task"] },
];

export function ReviewScreen({ sessionId }: { sessionId: string }) {
  const bridge = useBridge();
  const env = useEnvironment();
  const { navigate } = useNav();
  const { detail, loading, regenerate, updateNote, updateArtifact, exportArtifact } = useSessionDetail(sessionId);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [contextWidth, setContextWidth] = useState(372);
  const [exportOpen, setExportOpen] = useState(false);
  const [artifactId, setArtifactId] = useState<string | null>(null);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [evidenceId, setEvidenceId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const saved = window.localStorage.getItem("cursornote.context-width");
    const parsed = saved ? Number(saved) : NaN;
    if (Number.isFinite(parsed)) setContextWidth(Math.min(470, Math.max(330, parsed)));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key !== "Escape") return;
      if (artifactId) setArtifactId(null);
      else if (evidenceId) setEvidenceId(null);
      else if (timelineOpen) setTimelineOpen(false);
      else if (transcriptOpen) setTranscriptOpen(false);
      else if (exportOpen) setExportOpen(false);
      else if (contextOpen) setContextOpen(false);
      else if (moreOpen) setMoreOpen(false);
      else if (searchOpen) {
        setSearch("");
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [artifactId, contextOpen, evidenceId, exportOpen, moreOpen, searchOpen, timelineOpen, transcriptOpen]);

  if (loading || !detail) {
    return (
      <Layout>
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Loading session…</div>
      </Layout>
    );
  }

  const selectedEvidence = detail.evidence.find((asset) => asset.id === evidenceId) ?? null;
  const selectedArtifact = detail.artifacts.find((artifact) => artifact.id === artifactId) ?? null;
  const activeFilter = filters.find((item) => item.key === filter) ?? filters[0];
  const normalizedSearch = search.trim().toLowerCase();
  const visibleNotes = detail.notes.filter((note) => {
    const matchesFilter = !activeFilter.categories || activeFilter.categories.includes(note.category);
    const haystack = `${note.inferredMeaning} ${note.userWords} ${note.category}`.toLowerCase();
    return matchesFilter && (!normalizedSearch || haystack.includes(normalizedSearch));
  });

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 1800);
  };

  const openAfterMenu = (open: () => void) => {
    setMoreOpen(false);
    window.setTimeout(open, 0);
  };

  const copyArtifact = async (kind: FinalArtifact["kind"], label: string) => {
    const artifact = detail.artifacts.find((item) => item.kind === kind);
    if (!artifact) return;
    const result = await exportArtifact(artifact.id, kind === "coding_agent_prompt" ? "text" : "markdown");
    if (!result) return;
    await navigator.clipboard.writeText(result.content);
    setMoreOpen(false);
    showToast(`${label} copied`);
  };

  const exportOne = async (artifact: FinalArtifact) => {
    const format = artifact.kind === "session_json" ? "json" : artifact.kind === "coding_agent_prompt" ? "text" : "markdown";
    const result = await exportArtifact(artifact.id, format);
    if (!result) return;
    if (format === "text") {
      await navigator.clipboard.writeText(result.content);
      showToast("Prompt copied");
    } else {
      const blob = new Blob([result.content], { type: result.mime });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename;
      anchor.click();
      URL.revokeObjectURL(url);
      showToast(`${result.filename} exported`);
    }
  };

  const deleteSession = async () => {
    if (!window.confirm("Delete this session and its local evidence? This cannot be undone.")) return;
    await bridge.deleteSession(sessionId);
    navigate({ name: "home" });
  };

  const beginContextResize = (event: React.PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = contextWidth;
    const onMove = (moveEvent: PointerEvent) => {
      setContextWidth(Math.min(470, Math.max(330, startWidth + startX - moveEvent.clientX)));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setContextWidth((width) => {
        window.localStorage.setItem("cursornote.context-width", String(width));
        return width;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <Layout>
      <div className="relative flex h-full min-h-0 flex-col bg-white dark:bg-[#111]">
        <header className="relative flex h-[64px] shrink-0 items-center border-b border-black/[0.055] px-5 sm:px-7 dark:border-white/[0.07]">
          <h1 className="min-w-0 truncate text-[16px] font-semibold tracking-[-0.018em]">{detail.session.title}</h1>
          <div className="relative ml-auto">
            <button
              type="button"
              onClick={() => setMoreOpen((value) => !value)}
              className={cn(
                "cn-icon-button h-9 w-9 border border-black/[0.065] bg-white text-foreground shadow-[0_1px_1px_rgba(0,0,0,0.025)] dark:border-white/[0.09] dark:bg-[#171717]",
                moreOpen && "bg-black/[0.045] dark:bg-white/[0.07]",
              )}
              aria-label="More session options"
              aria-expanded={moreOpen}
            >
              <PiDotsThree />
            </button>
            {moreOpen && (
              <>
                <button type="button" className="fixed inset-0 z-20 cursor-default" aria-label="Close menu" onClick={() => setMoreOpen(false)} />
                <MoreMenu
                  onContext={() => openAfterMenu(() => setContextOpen(true))}
                  onCopyNotes={() => void copyArtifact("structured_notes", "Notes")}
                  onCopyPrompt={() => void copyArtifact("coding_agent_prompt", "Coding-agent prompt")}
                  onExport={() => openAfterMenu(() => setExportOpen(true))}
                  onRegenerate={() => { void regenerate(); setMoreOpen(false); showToast("Notes regenerated"); }}
                  onTranscript={() => openAfterMenu(() => setTranscriptOpen(true))}
                  onTimeline={() => openAfterMenu(() => setTimelineOpen(true))}
                  onDelete={() => void deleteSession()}
                />
              </>
            )}
          </div>
        </header>

        <div className="flex h-[56px] shrink-0 items-center gap-1 overflow-x-auto border-b border-black/[0.045] px-4 sm:px-7 dark:border-white/[0.06]">
          {filters.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={cn(
                "shrink-0 rounded-[11px] px-3 py-2 text-[13px] transition-colors",
                filter === item.key
                  ? "bg-black/[0.045] font-medium text-foreground shadow-[inset_0_0_0_1px_rgba(0,0,0,0.045)] dark:bg-white/[0.07]"
                  : "text-muted-foreground hover:bg-black/[0.025] hover:text-foreground dark:hover:bg-white/[0.04]",
              )}
            >
              {item.label}
            </button>
          ))}
          <div className="ml-auto flex shrink-0 items-center">
            {searchOpen ? (
              <label className="flex h-8 w-[min(220px,42vw)] items-center gap-2 rounded-[10px] bg-black/[0.035] px-2.5 text-muted-foreground dark:bg-white/[0.05]">
                <PiMagnifyingGlass className="shrink-0" />
                <input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search notes" className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground" />
                <button type="button" onClick={() => { setSearch(""); setSearchOpen(false); }} className="rounded-md p-0.5 hover:bg-black/[0.05] dark:hover:bg-white/[0.07]" aria-label="Close search"><PiX /></button>
              </label>
            ) : (
              <button type="button" onClick={() => setSearchOpen(true)} className="cn-icon-button" aria-label="Search notes"><PiMagnifyingGlass /></button>
            )}
          </div>
        </div>

        <main className="min-h-0 flex-1 overflow-y-auto">
          <SessionDocument
            detail={detail}
            filter={filter}
            search={search}
            notes={visibleNotes}
            selectedNoteId={selectedNoteId}
            onSelectNote={(note) => setSelectedNoteId((current) => current === note.id ? null : note.id)}
            onUpdateNote={(note, patch) => updateNote(note.id, patch)}
            onOpenEvidence={setEvidenceId}
          />
        </main>

        {contextOpen && (
          <SessionContextPanel
            detail={detail}
            environment={env}
            width={contextWidth}
            onResize={beginContextResize}
            onClose={() => setContextOpen(false)}
            onEvidence={setEvidenceId}
            onTranscript={() => setTranscriptOpen(true)}
            onTimeline={() => setTimelineOpen(true)}
          />
        )}

        {toast && <div className="pointer-events-none absolute bottom-5 left-1/2 z-[70] -translate-x-1/2 rounded-full bg-[#171717] px-4 py-2 text-xs font-medium text-white shadow-lg">{toast}</div>}
      </div>

      {exportOpen && (
        <ExportDialog
          artifacts={detail.artifacts}
          onClose={() => setExportOpen(false)}
          onPreview={(artifact) => {
            setExportOpen(false);
            window.setTimeout(() => setArtifactId(artifact.id), 0);
          }}
          onExport={(artifact) => void exportOne(artifact)}
        />
      )}
      {selectedArtifact && (
        <ArtifactDialog
          artifact={selectedArtifact}
          onClose={() => setArtifactId(null)}
          onUpdate={(markdown) => updateArtifact(selectedArtifact.id, markdown)}
          onExport={() => void exportOne(selectedArtifact)}
        />
      )}
      {transcriptOpen && <TranscriptDialog detail={detail} onClose={() => setTranscriptOpen(false)} />}
      {timelineOpen && <TimelineDialog timeline={detail.timeline} onClose={() => setTimelineOpen(false)} />}
      {selectedEvidence && <EvidenceDialog evidence={selectedEvidence} segments={detail.segments} onClose={() => setEvidenceId(null)} />}
    </Layout>
  );
}

function MoreMenu({
  onContext,
  onCopyNotes,
  onCopyPrompt,
  onExport,
  onRegenerate,
  onTranscript,
  onTimeline,
  onDelete,
}: {
  onContext: () => void;
  onCopyNotes: () => void;
  onCopyPrompt: () => void;
  onExport: () => void;
  onRegenerate: () => void;
  onTranscript: () => void;
  onTimeline: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="absolute right-0 top-10 z-30 w-[258px] rounded-[17px] border border-black/[0.07] bg-white p-1.5 shadow-[0_18px_46px_rgba(0,0,0,0.12)] dark:border-white/[0.09] dark:bg-[#242424]">
      <MenuRow icon={<PiFolder />} label="Session context…" onClick={onContext} />
      <div className="my-1 border-t border-black/[0.055] dark:border-white/[0.07]" />
      <MenuRow icon={<PiCopy />} label="Copy notes" onClick={onCopyNotes} />
      <MenuRow icon={<PiTerminal />} label="Copy coding-agent prompt" onClick={onCopyPrompt} />
      <MenuRow icon={<PiDownloadSimple />} label="Export…" onClick={onExport} />
      <div className="my-1 border-t border-black/[0.055] dark:border-white/[0.07]" />
      <MenuRow icon={<PiArrowClockwise />} label="Regenerate notes" onClick={onRegenerate} />
      <MenuRow icon={<PiFileText />} label="View raw transcript" onClick={onTranscript} />
      <MenuRow icon={<PiWaveform />} label="View session timeline" onClick={onTimeline} />
      <MenuRow icon={<PiTrash />} label="Delete session" onClick={onDelete} destructive />
    </div>
  );
}

function MenuRow({ icon, label, onClick, destructive = false }: { icon: React.ReactNode; label: string; onClick: () => void; destructive?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex w-full items-center gap-3 rounded-[11px] px-3 py-2.5 text-left text-[13px] transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.06]", destructive && "text-[#d44738]")}>
      <span className="text-[16px]">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

function SessionDocument({
  detail,
  filter,
  search,
  notes,
  selectedNoteId,
  onSelectNote,
  onUpdateNote,
  onOpenEvidence,
}: {
  detail: NonNullable<ReturnType<typeof useSessionDetail>["detail"]>;
  filter: FilterKey;
  search: string;
  notes: NoteCandidate[];
  selectedNoteId: string | null;
  onSelectNote: (note: NoteCandidate) => void;
  onUpdateNote: (note: NoteCandidate, patch: Partial<Pick<NoteCandidate, "status" | "category" | "inferredMeaning">>) => Promise<NoteCandidate | null>;
  onOpenEvidence: (id: string) => void;
}) {
  const summary = detail.summary;
  const showOverview = filter === "all" && !search.trim();
  const grouped = groupNotes(notes);

  return (
    <article className="cn-document mr-auto min-h-full w-full max-w-[980px] px-6 py-10 sm:px-10 lg:px-[104px] lg:py-12">
      {showOverview && (
        <>
          <DocumentSection title="Summary" first>
            <p className="max-w-[720px] text-[15px] leading-7 text-[#555] dark:text-[#c3c3c3]">{summary?.overview || "The session has been captured and is ready to review."}</p>
          </DocumentSection>
          <DocumentSection title="Key findings">
            <ul className="space-y-3">
              {(summary?.keyFindings ?? detail.notes.slice(0, 4).map((note) => note.inferredMeaning)).map((finding) => (
                <li key={finding} className="flex items-start gap-4 text-[15px] leading-6">
                  <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-foreground/50" />
                  <span>{finding}</span>
                </li>
              ))}
            </ul>
          </DocumentSection>
        </>
      )}

      {search.trim() && <p className="mb-7 text-sm text-muted-foreground">{notes.length} result{notes.length === 1 ? "" : "s"} for “{search.trim()}”</p>}

      {grouped.map((group) => (
        <DocumentSection key={group.title} title={group.title} first={!showOverview && grouped[0]?.title === group.title}>
          <div className="space-y-1">
            {group.notes.map((note) => (
              <InlineNote
                key={note.id}
                note={note}
                evidence={detail.evidence.filter((asset) => note.evidenceAssetIds.includes(asset.id))}
                selected={selectedNoteId === note.id}
                onSelect={() => onSelectNote(note)}
                onUpdate={(patch) => onUpdateNote(note, patch)}
                onOpenEvidence={onOpenEvidence}
              />
            ))}
          </div>
        </DocumentSection>
      ))}

      {!notes.length && (
        <div className="py-20 text-center">
          <PiNote className="mx-auto text-2xl text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">No matching notes</p>
          <p className="mt-1 text-xs text-muted-foreground">Try another filter or clear the search.</p>
        </div>
      )}

      {filter === "all" && !search.trim() && (
        <DocumentSection title="Evidence">
          <div className="max-w-[520px] space-y-1">
            {detail.evidence.map((asset) => (
              <button key={asset.id} type="button" onClick={() => onOpenEvidence(asset.id)} className="flex w-full items-center gap-3 rounded-[11px] px-2 py-2.5 text-left text-[13px] transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.04]">
                <PiImage className="shrink-0 text-[16px] text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">Screenshot · {formatClock(asset.timestampMs)}</span>
                <span className="text-[11px] text-muted-foreground">{asset.appName || asset.type.replaceAll("_", " ")}</span>
              </button>
            ))}
          </div>
        </DocumentSection>
      )}
    </article>
  );
}

function InlineNote({
  note,
  evidence,
  selected,
  onSelect,
  onUpdate,
  onOpenEvidence,
}: {
  note: NoteCandidate;
  evidence: EvidenceAsset[];
  selected: boolean;
  onSelect: () => void;
  onUpdate: (patch: Partial<Pick<NoteCandidate, "status" | "category" | "inferredMeaning">>) => Promise<NoteCandidate | null>;
  onOpenEvidence: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.inferredMeaning);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [assistantResult, setAssistantResult] = useState("");

  useEffect(() => setDraft(note.inferredMeaning), [note.inferredMeaning]);

  const assist = (kind: "clarify" | "terminology" | "steps") => {
    if (kind === "clarify") setAssistantResult(`Clearer wording: ${note.inferredMeaning}`);
    if (kind === "terminology") setAssistantResult("Suggested terminology: calculation error, incorrect aggregation, and payment-summary inconsistency.");
    if (kind === "steps") setAssistantResult("1. Add an item to the cart. 2. Continue to checkout. 3. Compare the displayed total with subtotal plus tax.");
    setActionsOpen(false);
  };

  return (
    <div className={cn("group rounded-[14px] transition-colors", selected ? "bg-[#f7f7f6] dark:bg-white/[0.05]" : "hover:bg-black/[0.018] dark:hover:bg-white/[0.025]") }>
      <div className="flex items-start gap-3 px-3 py-3.5">
        <button type="button" onClick={onSelect} className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-foreground/50" aria-label={selected ? "Collapse note" : "Expand note"} />
        <button type="button" onClick={onSelect} className="min-w-0 flex-1 text-left">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] capitalize text-muted-foreground">
            <span>{note.category.replaceAll("_", " ")}</span>
            <span className="tabular-nums">{formatClock(note.timestampMs)}</span>
            {note.confidence < 0.7 && <span className="rounded-full bg-[#fff4dc] px-2 py-0.5 text-[10px] font-medium normal-case text-[#a66700] dark:bg-[#4a3616] dark:text-[#ffc86b]">Needs review</span>}
          </span>
          <span className="mt-1 block text-[15px] font-medium leading-6">{note.inferredMeaning}</span>
        </button>
        <div className={cn("relative flex shrink-0 items-center gap-0.5 transition-opacity", selected ? "opacity-100" : "opacity-0 group-hover:opacity-100")}>
          <button type="button" onClick={() => { setEditing(true); if (!selected) onSelect(); }} className="cn-icon-button h-7 w-7 text-[14px]" aria-label="Edit note"><PiPencilSimple /></button>
          <button type="button" onClick={() => setActionsOpen((value) => !value)} className="cn-icon-button h-7 w-7 text-[14px]" aria-label="More note actions"><PiDotsThree /></button>
          {actionsOpen && (
            <div className="absolute right-0 top-8 z-20 w-56 rounded-[14px] border border-black/[0.07] bg-white p-1.5 shadow-[0_14px_38px_rgba(0,0,0,0.11)] dark:border-white/[0.09] dark:bg-[#242424]">
              <MenuRow icon={<PiSparkle />} label="Clarify wording" onClick={() => assist("clarify")} />
              <MenuRow icon={<PiSparkle />} label="Add technical terminology" onClick={() => assist("terminology")} />
              <MenuRow icon={<PiSparkle />} label="Generate reproduction steps" onClick={() => assist("steps")} />
            </div>
          )}
        </div>
      </div>

      {selected && (
        <div className="px-5 pb-5 pl-9">
          {editing ? (
            <>
              <textarea value={draft} onChange={(event) => setDraft(event.target.value)} className="min-h-24 w-full resize-none rounded-[12px] bg-white p-3 text-[14px] leading-6 outline-none ring-1 ring-black/[0.08] focus:ring-black/[0.16] dark:bg-[#1b1b1b] dark:ring-white/[0.1]" />
              <div className="mt-2 flex justify-end gap-2">
                <button type="button" onClick={() => { setDraft(note.inferredMeaning); setEditing(false); }} className="cn-button">Cancel</button>
                <button type="button" onClick={() => { void onUpdate({ inferredMeaning: draft }); setEditing(false); }} className="cn-button cn-button-primary"><PiCheck />Save</button>
              </div>
            </>
          ) : (
            <p className="max-w-[680px] text-[14px] leading-6 text-[#555] dark:text-[#c3c3c3]">{note.userWords}</p>
          )}

          {assistantResult && <div className="mt-3 rounded-[12px] bg-white px-3.5 py-3 text-[13px] leading-5 ring-1 ring-black/[0.05] dark:bg-[#1b1b1b] dark:ring-white/[0.08]">{assistantResult}</div>}

          {evidence.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {evidence.map((asset) => (
                <button key={asset.id} type="button" onClick={() => onOpenEvidence(asset.id)} className="inline-flex items-center gap-2 rounded-[10px] bg-white px-2.5 py-2 text-[11px] text-muted-foreground ring-1 ring-black/[0.055] hover:text-foreground dark:bg-[#1b1b1b] dark:ring-white/[0.08]">
                  <PiImage /> Screenshot · {formatClock(asset.timestampMs)}
                </button>
              ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void onUpdate({ status: note.status === "accepted" ? "draft" : "accepted" })} className={cn("cn-button", note.status === "accepted" && "bg-[#eaf7ee] text-[#237a41] dark:bg-[#183c25] dark:text-[#7fe39f]")}><PiCheck />{note.status === "accepted" ? "Accepted" : "Accept"}</button>
            <button type="button" onClick={() => void onUpdate({ status: note.status === "dismissed" ? "draft" : "dismissed" })} className={cn("cn-button", note.status === "dismissed" && "bg-[#fff0ee] text-[#b34435] dark:bg-[#44211d] dark:text-[#ff9c8d]")}><PiX />{note.status === "dismissed" ? "Dismissed" : "Dismiss"}</button>
            <label className="ml-auto flex items-center gap-2 text-[11px] text-muted-foreground">
              Type
              <select value={note.category} onChange={(event) => void onUpdate({ category: event.target.value as NoteCategory })} className="rounded-[9px] bg-white px-2 py-1.5 text-[11px] text-foreground outline-none ring-1 ring-black/[0.07] dark:bg-[#1b1b1b] dark:ring-white/[0.09]">
                <option value="bug">Bug</option>
                <option value="ux_issue">UX issue</option>
                <option value="research_note">Note</option>
                <option value="question">Question</option>
                <option value="task">Action</option>
                <option value="unknown">Unclassified</option>
              </select>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

function SessionContextPanel({
  detail,
  environment,
  width,
  onResize,
  onClose,
  onEvidence,
  onTranscript,
  onTimeline,
}: {
  detail: NonNullable<ReturnType<typeof useSessionDetail>["detail"]>;
  environment: ReturnType<typeof useEnvironment>;
  width: number;
  onResize: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onClose: () => void;
  onEvidence: (id: string) => void;
  onTranscript: () => void;
  onTimeline: () => void;
}) {
  const session = detail.session;
  return (
    <>
      <button type="button" className="fixed inset-0 z-30 bg-black/[0.025] lg:hidden" aria-label="Close session context" onClick={onClose} />
      <aside style={{ width }} className="absolute right-4 top-[76px] z-40 hidden max-h-[calc(100%-92px)] flex-col overflow-hidden rounded-[22px] border border-black/[0.07] bg-white shadow-[0_18px_55px_rgba(0,0,0,0.12)] lg:flex dark:border-white/[0.1] dark:bg-[#202020]">
        <button type="button" onPointerDown={onResize} aria-label="Resize session context" className="absolute inset-y-5 -left-1 w-2 cursor-col-resize touch-none" />
        <SessionContextContent detail={detail} environment={environment} onClose={onClose} onEvidence={onEvidence} onTranscript={onTranscript} onTimeline={onTimeline} />
      </aside>
      <aside className="fixed inset-x-3 bottom-3 z-40 flex max-h-[78vh] flex-col overflow-hidden rounded-[22px] border border-black/[0.07] bg-white shadow-[0_18px_55px_rgba(0,0,0,0.14)] lg:hidden dark:border-white/[0.1] dark:bg-[#202020]">
        <SessionContextContent detail={detail} environment={environment} onClose={onClose} onEvidence={onEvidence} onTranscript={onTranscript} onTimeline={onTimeline} />
      </aside>
    </>
  );
}

function SessionContextContent({ detail, environment, onClose, onEvidence, onTranscript, onTimeline }: { detail: NonNullable<ReturnType<typeof useSessionDetail>["detail"]>; environment: ReturnType<typeof useEnvironment>; onClose: () => void; onEvidence: (id: string) => void; onTranscript: () => void; onTimeline: () => void }) {
  const session = detail.session;
  return (
    <>
      <div className="flex h-14 shrink-0 items-center px-5">
        <h2 className="text-[15px] font-semibold">Session context</h2>
        <button type="button" onClick={onClose} className="cn-icon-button ml-auto" aria-label="Close session context"><PiX /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
        <PanelSection title="Session">
          <ContextRow icon={<PiNote />} primary={session.title} />
          <ContextRow icon={<PiFileText />} primary={new Date(session.startedAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })} />
          <ContextRow icon={<PiCheckCircle />} primary={formatDuration(session.durationMs)} secondary={session.status === "review" ? "Ready to review" : session.status.replaceAll("_", " ")} />
          <ContextRow icon={<PiFolder />} primary={session.localPath} muted />
        </PanelSection>
        <PanelSection title="Capture">
          <ContextRow icon={<PiMonitor />} primary={session.settings.captureScreen ? "Entire display" : "Screen capture off"} />
          <ContextRow icon={<PiMicrophone />} primary={session.settings.captureMic ? "Microphone captured" : "Microphone off"} />
          <ContextRow icon={<PiCursor />} primary={session.settings.captureCursor ? "Cursor tracked" : "Cursor tracking off"} />
          <ContextRow icon={<PiShieldCheck />} primary={environment?.mode === "desktop" ? "Local-first" : "Preview data"} />
        </PanelSection>
        <PanelSection title="Sources">
          {detail.evidence.map((asset) => (
            <button key={asset.id} type="button" onClick={() => onEvidence(asset.id)} className="flex w-full items-center gap-3 rounded-[11px] px-1.5 py-2 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.05]">
              <img src={asset.thumbnailUrl || asset.imageUrl} alt="" className="h-10 w-14 rounded-[7px] object-cover ring-1 ring-black/[0.06] dark:ring-white/[0.08]" />
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-medium">Screenshot · {formatClock(asset.timestampMs)}</span>
                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{asset.appName || asset.aiDescription || "Captured evidence"}</span>
              </span>
              <PiCaretRight className="shrink-0 text-xs text-muted-foreground" />
            </button>
          ))}
          <button type="button" onClick={onTranscript} className="flex w-full items-center gap-3 rounded-[11px] px-2 py-2.5 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"><PiFileText className="text-[16px]" /><span className="flex-1 text-[12px] font-medium">Transcript · {detail.segments.length} segments</span><PiCaretRight className="text-xs text-muted-foreground" /></button>
          {session.settings.captureMic && <ContextRow icon={<PiWaveform />} primary={`Audio · ${formatDuration(session.durationMs)}`} />}
          <button type="button" onClick={onTimeline} className="mt-2 flex w-full items-center justify-between border-t border-black/[0.055] px-2 pt-3 text-left text-[12px] font-medium dark:border-white/[0.07]">View full session timeline<PiCaretRight /></button>
        </PanelSection>
      </div>
    </>
  );
}

function ContextRow({ icon, primary, secondary, muted = false }: { icon: React.ReactNode; primary: string; secondary?: string; muted?: boolean }) {
  return (
    <div className="flex items-start gap-3 px-2 py-2 text-[12px]">
      <span className="mt-0.5 shrink-0 text-[16px]">{icon}</span>
      <span className={cn("min-w-0 flex-1", muted && "text-muted-foreground")}>
        <span className="block truncate">{primary}</span>
        {secondary && <span className="mt-0.5 block capitalize text-[11px] text-muted-foreground">{secondary}</span>}
      </span>
    </div>
  );
}

function PanelSection({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="border-t border-black/[0.055] py-4 first:border-t-0 first:pt-1 dark:border-white/[0.07]"><h3 className="mb-2 text-[12px] font-medium text-muted-foreground">{title}</h3>{children}</section>;
}

function ExportDialog({ artifacts, onClose, onPreview, onExport }: { artifacts: FinalArtifact[]; onClose: () => void; onPreview: (artifact: FinalArtifact) => void; onExport: (artifact: FinalArtifact) => void }) {
  return (
    <ModalShell title="Export session" onClose={onClose} width="max-w-[620px]">
      <p className="text-sm leading-6 text-muted-foreground">Choose a prepared output to review or export. Export defaults and integrations remain configurable in Settings.</p>
      <div className="mt-6 divide-y divide-black/[0.055] dark:divide-white/[0.07]">
        {artifacts.map((artifact) => (
          <div key={artifact.id} className="flex items-center gap-3 py-3.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-black/[0.035] text-[17px] dark:bg-white/[0.055]">{artifactGlyph(artifact.kind)}</span>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{artifact.title}</p><p className="mt-0.5 text-[11px] capitalize text-muted-foreground">{artifact.kind.replaceAll("_", " ")}</p></div>
            <button type="button" onClick={() => onPreview(artifact)} className="cn-button">Preview</button>
            <button type="button" onClick={() => onExport(artifact)} className="cn-button"><PiDownloadSimple />Export</button>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}

function ArtifactDialog({ artifact, onClose, onUpdate, onExport }: { artifact: FinalArtifact; onClose: () => void; onUpdate: (markdown: string) => Promise<FinalArtifact | null>; onExport: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(artifact.markdown);
  useEffect(() => { setDraft(artifact.markdown); setEditing(false); }, [artifact.id, artifact.markdown]);
  return (
    <ModalShell title={artifact.title} onClose={onClose} width="max-w-[860px]">
      <div className="mb-5 flex justify-end gap-2">
        {!artifact.json && <button type="button" onClick={() => setEditing((value) => !value)} className="cn-button"><PiPencilSimple />{editing ? "Preview" : "Edit"}</button>}
        <button type="button" onClick={onExport} className="cn-button"><PiDownloadSimple />{artifact.kind === "coding_agent_prompt" ? "Copy" : "Export"}</button>
      </div>
      {editing ? (
        <>
          <textarea value={draft} onChange={(event) => setDraft(event.target.value)} className="min-h-[420px] w-full resize-none rounded-[14px] bg-[#f7f7f6] p-5 font-mono text-sm leading-6 outline-none ring-1 ring-black/[0.06] dark:bg-white/[0.045] dark:ring-white/[0.08]" />
          <div className="mt-3 flex justify-end"><button type="button" onClick={() => { void onUpdate(draft); setEditing(false); }} className="cn-button cn-button-primary"><PiCheck />Save changes</button></div>
        </>
      ) : artifact.json ? <pre className="overflow-auto rounded-[14px] bg-[#f7f7f6] p-5 font-mono text-xs leading-6 dark:bg-white/[0.045]">{JSON.stringify(artifact.json, null, 2)}</pre> : <MarkdownView content={artifact.markdown} />}
    </ModalShell>
  );
}

function TranscriptDialog({ detail, onClose }: { detail: NonNullable<ReturnType<typeof useSessionDetail>["detail"]>; onClose: () => void }) {
  return (
    <ModalShell title="Raw transcript" onClose={onClose} width="max-w-[760px]">
      <div className="space-y-1">
        {detail.segments.map((segment) => (
          <div key={segment.id} className="grid grid-cols-[54px_minmax(0,1fr)] gap-4 rounded-[11px] px-2 py-2.5 hover:bg-black/[0.025] dark:hover:bg-white/[0.04]">
            <span className="pt-0.5 text-xs tabular-nums text-muted-foreground">{formatClock(segment.timestampMs)}</span>
            <p className="text-sm leading-6">{segment.text}</p>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}

function TimelineDialog({ timeline, onClose }: { timeline: TimelineEntry[]; onClose: () => void }) {
  return (
    <ModalShell title="Session timeline" onClose={onClose} width="max-w-[760px]">
      <div className="space-y-1">
        {timeline.map((entry, index) => (
          <div key={`${entry.kind}-${entry.at}-${index}`} className="grid grid-cols-[54px_16px_minmax(0,1fr)] gap-3 py-2.5 text-sm">
            <span className="pt-0.5 text-xs tabular-nums text-muted-foreground">{formatClock(entry.at)}</span>
            <span className={cn("mt-1.5 h-2 w-2 rounded-full", timelineDot(entry.kind))} />
            <div><p className="text-[10px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{entry.kind}</p><p className="mt-1 leading-5">{timelineText(entry)}</p></div>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}

function EvidenceDialog({ evidence, segments, onClose }: { evidence: EvidenceAsset; segments: Array<{ id: string; timestampMs: number; text: string }>; onClose: () => void }) {
  const related = segments.filter((segment) => evidence.relatedSegmentIds.includes(segment.id));
  return (
    <ModalShell title={`Evidence · ${formatClock(evidence.timestampMs)}`} onClose={onClose} width="max-w-[900px]">
      <img src={evidence.imageUrl} alt="Captured session evidence" className="aspect-video w-full rounded-[16px] object-cover ring-1 ring-black/[0.06] dark:ring-white/[0.08]" />
      <div className="mt-5 grid gap-6 sm:grid-cols-[1fr_260px]">
        <div>
          <h3 className="text-sm font-semibold">Transcript context</h3>
          <div className="mt-3 space-y-2">
            {(related.length ? related : segments.filter((segment) => Math.abs(segment.timestampMs - evidence.timestampMs) < 10000)).slice(0, 5).map((segment) => <p key={segment.id} className="text-sm leading-6"><span className="mr-3 text-xs tabular-nums text-muted-foreground">{formatClock(segment.timestampMs)}</span>{segment.text}</p>)}
          </div>
        </div>
        <dl className="space-y-3 text-xs">
          <DetailRow label="Source app" value={evidence.appName || "Unknown"} />
          <DetailRow label="Window" value={evidence.windowTitle || "Not captured"} />
          <DetailRow label="Trigger" value={evidence.triggerReason.replaceAll("_", " ")} />
          <DetailRow label="Redaction" value={evidence.redactionApplied ? "Applied" : "Not needed"} />
        </dl>
      </div>
    </ModalShell>
  );
}

function ModalShell({ title, onClose, width, children }: { title: string; onClose: () => void; width: string; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/15 p-4 backdrop-blur-[2px]" onMouseDown={onClose}>
      <section className={cn("flex max-h-[88vh] w-full flex-col overflow-hidden rounded-[22px] border border-black/[0.07] bg-white shadow-[0_24px_80px_rgba(0,0,0,0.18)] dark:border-white/[0.1] dark:bg-[#202020]", width)} onMouseDown={(event) => event.stopPropagation()}>
        <header className="flex h-14 shrink-0 items-center border-b border-black/[0.055] px-5 dark:border-white/[0.07]"><h2 className="truncate text-[15px] font-semibold">{title}</h2><button type="button" onClick={onClose} className="cn-icon-button ml-auto" aria-label={`Close ${title}`}><PiX /></button></header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">{children}</div>
      </section>
    </div>
  );
}

function DocumentSection({ title, children, first = false }: { title: string; children: React.ReactNode; first?: boolean }) {
  return <section className={cn(first ? "mt-0" : "mt-11")}><h2>{title}</h2><div className="mt-4">{children}</div></section>;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return <div className="grid grid-cols-[84px_1fr] gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 capitalize text-foreground">{value}</dd></div>;
}

function groupNotes(notes: NoteCandidate[]) {
  const groups = [
    { title: "Bug notes", categories: new Set<NoteCategory>(["bug", "ux_issue"]) },
    { title: "Notes", categories: new Set<NoteCategory>(["research_note", "unknown"]) },
    { title: "Questions", categories: new Set<NoteCategory>(["question"]) },
    { title: "Actions", categories: new Set<NoteCategory>(["task"]) },
  ];
  return groups.map((group) => ({ ...group, notes: notes.filter((note) => group.categories.has(note.category)) })).filter((group) => group.notes.length > 0);
}

function artifactGlyph(kind: string) {
  if (kind === "bug_report") return <PiBug />;
  if (kind === "coding_agent_prompt") return <PiTerminal />;
  if (kind === "session_json") return <PiFileCode />;
  return <PiFileText />;
}

function timelineDot(kind: TimelineEntry["kind"]) {
  if (kind === "evidence") return "bg-[#4d7ff4]";
  if (kind === "note") return "bg-[#ff6a5d]";
  if (kind === "assistant") return "bg-[#8c68d8]";
  if (kind === "command") return "bg-[#e7a638]";
  return "bg-foreground/35";
}

function timelineText(entry: TimelineEntry) {
  switch (entry.kind) {
    case "transcript":
    case "command": return entry.segment.text;
    case "evidence": return entry.evidence.aiDescription || entry.evidence.triggerPhrase || "Visual evidence captured";
    case "note": return entry.note.inferredMeaning;
    case "assistant": return entry.message.text;
    case "state": return `Session changed to ${entry.status}.`;
  }
}
