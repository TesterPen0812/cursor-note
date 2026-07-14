import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  PiArrowUp,
  PiCaretDown,
  PiCheck,
  PiCircleNotch,
  PiCode,
  PiFile,
  PiFolder,
  PiList,
  PiNotePencil,
  PiPlus,
  PiRobot,
  PiSidebar,
  PiSparkle,
  PiTrash,
  PiWarningCircle,
  PiX,
} from "react-icons/pi";
import type { AgentTurn, FinalArtifact } from "@workspace/session-core";
import { useEnvironment, useSessionDetail } from "../bridge-context";
import { cn } from "../cn";
import { Layout } from "../components/Layout";

type SaveState = "saved" | "dirty" | "saving" | "error";

export function AgentReviewScreen({ sessionId }: { sessionId: string }) {
  const env = useEnvironment();
  const {
    detail,
    loading,
    createArtifact,
    renameArtifact,
    updateArtifact,
    deleteArtifact,
    sendAgentMessage,
  } = useSessionDetail(sessionId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(min-width: 900px)").matches,
  );
  const [providerOpen, setProviderOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const selectedIdRef = useRef<string | null>(null);
  const titleRef = useRef("");
  const bodyRef = useRef("");
  const persistedRef = useRef({ id: "", title: "", body: "" });
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const editorRef = useRef<HTMLTextAreaElement>(null);

  const notes = useMemo(
    () => detail?.artifacts.filter((artifact) => artifact.kind !== "session_json") ?? [],
    [detail?.artifacts],
  );
  const activeNote = notes.find((note) => note.id === selectedId) ?? notes[0] ?? null;

  useEffect(() => {
    if (!notes.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !notes.some((note) => note.id === selectedId)) {
      setSelectedId(notes[0].id);
    }
  }, [notes, selectedId]);

  useEffect(() => {
    if (!activeNote) return;
    const changedNote = persistedRef.current.id !== activeNote.id;
    const safeToAcceptRemote = saveState === "saved";
    if (!changedNote && !safeToAcceptRemote) return;
    setTitle(activeNote.title);
    setBody(activeNote.markdown);
    titleRef.current = activeNote.title;
    bodyRef.current = activeNote.markdown;
    selectedIdRef.current = activeNote.id;
    persistedRef.current = {
      id: activeNote.id,
      title: activeNote.title,
      body: activeNote.markdown,
    };
    setHydratedId(activeNote.id);
  }, [activeNote?.id, activeNote?.markdown, activeNote?.title, saveState]);

  useEffect(() => {
    titleRef.current = title;
    bodyRef.current = body;
    selectedIdRef.current = activeNote?.id ?? null;
  }, [activeNote?.id, body, title]);

  const persistCurrent = useCallback(() => {
    const id = selectedIdRef.current;
    if (!id) return Promise.resolve();
    const nextTitle = titleRef.current.trim() || "Untitled note";
    const nextBody = bodyRef.current;
    const previous = persistedRef.current;
    if (previous.id === id && previous.title === nextTitle && previous.body === nextBody) {
      setSaveState("saved");
      return Promise.resolve();
    }

    setSaveState("saving");
    const save = async () => {
      try {
        if (previous.id !== id || previous.title !== nextTitle) {
          await renameArtifact(id, nextTitle);
        }
        if (previous.id !== id || previous.body !== nextBody) {
          await updateArtifact(id, nextBody);
        }
        persistedRef.current = { id, title: nextTitle, body: nextBody };
        if (titleRef.current === nextTitle && bodyRef.current === nextBody) {
          setSaveState("saved");
        } else {
          setSaveState("dirty");
        }
      } catch (error) {
        setSaveState("error");
        setStatusMessage(error instanceof Error ? error.message : "Could not save this note");
        throw error;
      }
    };

    const queued = saveQueueRef.current.then(save, save);
    saveQueueRef.current = queued.catch(() => undefined);
    return queued;
  }, [renameArtifact, updateArtifact]);

  useEffect(() => {
    if (!activeNote) return;
    if (hydratedId !== activeNote.id) return;
    // A bridge refresh can replace the active artifact and synchronize the refs
    // before React commits the matching controlled-input render. Ignore that
    // one stale render so accepted agent writes are not re-saved as user edits.
    if (titleRef.current !== title || bodyRef.current !== body) return;
    const persisted = persistedRef.current;
    if (persisted.id === activeNote.id && persisted.title === title && persisted.body === body) return;
    setSaveState("dirty");
    const timer = window.setTimeout(() => void persistCurrent(), 650);
    return () => window.clearTimeout(timer);
  }, [activeNote, body, hydratedId, persistCurrent, title]);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(null), 3000);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const chooseNote = async (id: string) => {
    await persistCurrent().catch(() => undefined);
    setSelectedId(id);
    setNotesOpen(false);
    setFilesOpen(false);
  };

  const createNote = async () => {
    await persistCurrent().catch(() => undefined);
    try {
      const created = await createArtifact({
        title: "Untitled note",
        markdown: "Start writing here…",
      });
      if (created) {
        persistedRef.current = { id: "", title: "", body: "" };
        setSelectedId(created.id);
        setNotesOpen(false);
        setFilesOpen(false);
        setStatusMessage("New note created");
        window.setTimeout(() => editorRef.current?.focus(), 50);
      }
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not create a note");
    }
  };

  const removeNote = async () => {
    if (!activeNote || notes.length < 2) return;
    if (!window.confirm(`Delete “${activeNote.title}”? You can still undo agent edits, but not this manual deletion.`)) return;
    const fallback = notes.find((note) => note.id !== activeNote.id) ?? null;
    try {
      await deleteArtifact(activeNote.id);
      persistedRef.current = { id: "", title: "", body: "" };
      setSelectedId(fallback?.id ?? null);
      setStatusMessage("Note deleted");
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not delete the note");
    }
  };

  if (loading) {
    return (
      <Layout hideNav>
        <WorkspaceState icon={<PiCircleNotch className="animate-spin" />} title="Opening your notes" body="Loading the local workspace…" />
      </Layout>
    );
  }

  if (!detail) {
    return (
      <Layout hideNav>
        <WorkspaceState icon={<PiWarningCircle />} title="Workspace unavailable" body="Cursor Note could not load this local workspace. Restart the app and try again." />
      </Layout>
    );
  }

  const providerLabel = env?.capabilities.realAI
    ? "Codex CLI"
    : env?.mode === "preview"
      ? "Offline demo"
      : "Offline fallback";
  const editedLabel = saveState === "saving"
    ? "Saving…"
    : saveState === "dirty"
      ? "Unsaved changes"
      : saveState === "error"
        ? "Save failed"
        : "Saved locally";

  return (
    <Layout hideNav>
      <div className="cn-workspace relative flex h-full min-h-0 flex-col overflow-hidden bg-[#f6f7f8] text-[#17181b] dark:bg-[#191918] dark:text-[#ecece8]">
        <header className="pointer-events-none absolute inset-x-0 top-0 z-50 flex items-center gap-2 bg-gradient-to-b from-[#f6f7f8] from-60% to-transparent px-3 pb-6 pt-3 sm:gap-3 sm:px-5 dark:from-[#191918]">
          <TopButton label="Open notes and projects" onClick={() => setNotesOpen(true)}>
            <PiSidebar />
          </TopButton>
          <span className="pointer-events-auto hidden text-[14px] font-semibold tracking-[-0.01em] sm:inline">Cursor Note</span>
          <div className="pointer-events-auto min-w-0 truncate text-[12px] text-[#9aa0a6] sm:text-[12.5px]">
            <span className="hidden sm:inline">{detail.session.title}&nbsp;&nbsp;/&nbsp;&nbsp;</span>
            <span className="text-[#52555a] dark:text-[#ababa4]">{activeNote?.title ?? "Notes"}</span>
          </div>
          <div className="ml-auto hidden text-[12px] text-[#b4b9bf] md:block">{editedLabel}</div>
          <div className="relative">
            <button
              type="button"
              onClick={() => setProviderOpen((open) => !open)}
              className="pointer-events-auto flex h-8 items-center gap-1.5 rounded-[10px] px-2 text-[11px] text-[#777d83] transition-colors hover:bg-black/[0.045] hover:text-[#17181b] dark:text-[#9c9c95] dark:hover:bg-white/[0.07] dark:hover:text-white sm:px-2.5"
              aria-expanded={providerOpen}
              aria-label="Agent provider details"
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", env?.capabilities.realAI ? "bg-[#4d9b6b]" : "bg-[#c08a2e]")} />
              <span className="hidden sm:inline">{providerLabel}</span>
              <PiCaretDown />
            </button>
            {providerOpen && (
              <ProviderPopover
                live={env?.capabilities.realAI === true}
                mode={env?.mode ?? "preview"}
                provider={env?.aiProvider ?? "Loading provider"}
                onClose={() => setProviderOpen(false)}
              />
            )}
          </div>
          <TopButton label="Open file tree" onClick={() => { setFilesOpen(true); setAgentOpen(false); }} active={filesOpen}>
            <PiFolder />
          </TopButton>
        </header>

        <main className="cn-scrollbar min-h-0 flex-1 overflow-y-auto">
          {activeNote ? (
            <article className="cn-workspace-rise mx-auto box-border w-full max-w-[720px] px-6 pb-[45vh] pt-[104px] sm:px-8">
              <p className="mb-5 text-[11.5px] font-medium uppercase tracking-[0.06em] text-[#b4b9bf] dark:text-[#6b6b65]">
                {formatNoteDate(activeNote)}
              </p>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onBlur={() => void persistCurrent()}
                aria-label="Note title"
                spellCheck={false}
                className="block w-full border-0 bg-transparent font-serif text-[40px] font-medium leading-[1.12] tracking-[-0.015em] text-[#17181b] outline-none placeholder:text-[#b4b9bf] dark:text-[#ecece8] sm:text-[44px]"
                placeholder="Untitled note"
              />
              <textarea
                ref={editorRef}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                onBlur={() => void persistCurrent()}
                aria-label="Note body"
                spellCheck
                className="mt-7 min-h-[440px] w-full resize-none border-0 bg-transparent font-serif text-[18px] leading-[1.75] text-[#2e3033] outline-none placeholder:text-[#b4b9bf] dark:text-[#d2d2cc]"
                placeholder="Start writing…"
              />
            </article>
          ) : (
            <div className="flex min-h-full items-center justify-center px-6">
              <div className="max-w-sm text-center">
                <PiNotePencil className="mx-auto text-3xl text-[#9aa0a6]" />
                <h1 className="mt-4 text-xl font-semibold">A quiet place to think</h1>
                <p className="mt-2 text-sm leading-6 text-[#777d83]">Create your first local note, then ask the agent to organize or revise it.</p>
                <button type="button" onClick={() => void createNote()} className="cn-workspace-primary mt-6"><PiPlus />New note</button>
              </div>
            </div>
          )}
        </main>

        {notesOpen && (
          <NotesDrawer
            notes={notes}
            activeId={activeNote?.id ?? null}
            onClose={() => setNotesOpen(false)}
            onCreate={() => void createNote()}
            onSelect={(id) => void chooseNote(id)}
          />
        )}
        {filesOpen && (
          <FilesDrawer
            notes={notes}
            activeId={activeNote?.id ?? null}
            onClose={() => setFilesOpen(false)}
            onSelect={(id) => void chooseNote(id)}
            onDelete={() => void removeNote()}
            canDelete={notes.length > 1}
          />
        )}

        {agentOpen ? (
          <AgentPanel
            turns={detail.agentTurns ?? []}
            intro={detail.assistantMessages.at(-1)?.text}
            activeNote={activeNote}
            providerLabel={providerLabel}
            sending={sending}
            error={agentError}
            onClose={() => setAgentOpen(false)}
            onSend={async (message) => {
              setSending(true);
              setAgentError(null);
              try {
                await persistCurrent();
                const result = await sendAgentMessage(
                  message,
                  activeNote ? { activeArtifactId: activeNote.id } : undefined,
                );
                if (result?.error) setAgentError(result.error.message);
              } catch (error) {
                setAgentError(error instanceof Error ? error.message : "The agent could not finish that request");
              } finally {
                setSending(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setAgentOpen(true)}
            className="cn-workspace-pop fixed bottom-3 right-3 z-60 flex items-center gap-2.5 rounded-full bg-white px-4 py-2.5 text-[12px] text-[#52555a] shadow-[0_1px_3px_rgba(0,0,0,0.06),0_12px_40px_rgba(0,0,0,0.13)] dark:bg-[#232322] dark:text-[#ababa4] sm:bottom-[18px] sm:right-[18px]"
          >
            <AgentGlyph live={sending} />
            <span className="font-mono">{sending ? "Agent working…" : "Open agent"}</span>
          </button>
        )}

        {statusMessage && (
          <div className="pointer-events-none fixed bottom-5 left-1/2 z-[100] -translate-x-1/2 rounded-full bg-[#17181b] px-4 py-2 text-xs text-white shadow-lg">
            {statusMessage}
          </div>
        )}
      </div>
    </Layout>
  );
}

function TopButton({ label, onClick, active = false, children }: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "pointer-events-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-[17px] text-[#9aa0a6] transition-colors hover:bg-black/[0.045] hover:text-[#17181b] dark:text-[#7c7c76] dark:hover:bg-white/[0.07] dark:hover:text-white",
        active && "bg-black/[0.06] text-[#17181b] dark:bg-white/[0.09] dark:text-white",
      )}
    >
      {children}
    </button>
  );
}

function NotesDrawer({ notes, activeId, onClose, onCreate, onSelect }: {
  notes: FinalArtifact[];
  activeId: string | null;
  onClose: () => void;
  onCreate: () => void;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      <button type="button" className="fixed inset-0 z-70 cursor-default bg-transparent" onClick={onClose} aria-label="Close notes drawer" />
      <aside className="cn-workspace-slide fixed inset-y-0 left-0 z-80 flex w-[288px] flex-col overflow-hidden rounded-r-[24px] bg-white px-4 pb-6 pt-[18px] shadow-[24px_0_80px_rgba(0,0,0,0.1)] dark:bg-[#232322]">
        <div className="mb-5 flex items-center gap-2 px-2">
          <span className="text-[14px] font-semibold">Cursor Note</span>
          <TopButton label="Close notes drawer" onClick={onClose}><PiX /></TopButton>
        </div>
        <button type="button" onClick={onCreate} className="flex items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left text-[13.5px] font-medium transition-colors hover:bg-black/[0.045] dark:hover:bg-white/[0.07]">
          <PiNotePencil />New note
        </button>
        <p className="mb-1 mt-6 px-2.5 text-[11px] font-medium uppercase tracking-[0.04em] text-[#9aa0a6]">Recent</p>
        <div className="cn-scrollbar min-h-0 flex-1 overflow-y-auto">
          {notes.map((note) => (
            <button
              type="button"
              key={note.id}
              onClick={() => onSelect(note.id)}
              className={cn(
                "mb-0.5 block w-full truncate rounded-[10px] px-2.5 py-2 text-left text-[13.5px] text-[#52555a] transition-colors hover:bg-black/[0.045] hover:text-[#17181b] dark:text-[#ababa4] dark:hover:bg-white/[0.07] dark:hover:text-white",
                activeId === note.id && "bg-black/[0.06] font-medium text-[#17181b] dark:bg-white/[0.09] dark:text-white",
              )}
            >
              {note.title}
            </button>
          ))}
          {!notes.length && <p className="px-2.5 py-3 text-xs leading-5 text-[#9aa0a6]">No notes yet. Create one to begin.</p>}
        </div>
        <div className="mt-4 rounded-[14px] bg-[#f6f7f8] px-3 py-3 text-[11px] leading-4 text-[#777d83] dark:bg-white/[0.05] dark:text-[#9c9c95]">
          Notes stay on this Mac. Agent requests only send the bounded note context shown in the activity panel.
        </div>
      </aside>
    </>
  );
}

function FilesDrawer({ notes, activeId, onClose, onSelect, onDelete, canDelete }: {
  notes: FinalArtifact[];
  activeId: string | null;
  onClose: () => void;
  onSelect: (id: string) => void;
  onDelete: () => void;
  canDelete: boolean;
}) {
  return (
    <>
      <button type="button" className="fixed inset-0 z-70 cursor-default bg-transparent" onClick={onClose} aria-label="Close files drawer" />
      <aside className="cn-workspace-slide-right fixed inset-y-0 right-0 z-80 flex w-[296px] flex-col overflow-hidden rounded-l-[24px] bg-white px-3.5 pb-6 pt-[18px] shadow-[-24px_0_80px_rgba(0,0,0,0.1)] dark:bg-[#232322]">
        <div className="mb-4 flex items-center gap-2 px-2">
          <PiFolder className="text-[#9aa0a6]" />
          <span className="text-[14px] font-semibold">Notes</span>
          <div className="ml-auto"><TopButton label="Close file tree" onClick={onClose}><PiX /></TopButton></div>
        </div>
        <div className="cn-scrollbar min-h-0 flex-1 overflow-y-auto text-[13px]">
          <div className="mb-1 flex items-center gap-2 rounded-[9px] px-2 py-2 text-[#52555a] dark:text-[#ababa4]"><PiCaretDown /><PiFolder />notes</div>
          {notes.map((note) => (
            <button
              type="button"
              key={note.id}
              onClick={() => onSelect(note.id)}
              className={cn(
                "mb-0.5 flex w-full items-center gap-2 rounded-[9px] py-2 pl-8 pr-2 text-left text-[#777d83] transition-colors hover:bg-black/[0.045] hover:text-[#17181b] dark:hover:bg-white/[0.07] dark:hover:text-white",
                activeId === note.id && "bg-black/[0.06] font-medium text-[#17181b] dark:bg-white/[0.09] dark:text-white",
              )}
            >
              <PiFile className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">{slugify(note.title)}.md</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onDelete}
          disabled={!canDelete}
          className="mt-4 flex items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-xs text-[#b45143] transition-colors hover:bg-[#b45143]/10 disabled:cursor-not-allowed disabled:opacity-35"
        >
          <PiTrash />Delete current note
        </button>
      </aside>
    </>
  );
}

function ProviderPopover({ live, mode, provider, onClose }: {
  live: boolean;
  mode: "desktop" | "preview";
  provider: string;
  onClose: () => void;
}) {
  return (
    <>
      <button type="button" className="fixed inset-0 z-[89] cursor-default" onClick={onClose} aria-label="Close provider details" />
      <div className="pointer-events-auto absolute right-0 top-10 z-90 w-[270px] rounded-[18px] bg-white p-4 text-left shadow-[0_18px_55px_rgba(0,0,0,0.14)] ring-1 ring-black/[0.05] dark:bg-[#232322] dark:ring-white/[0.08]">
        <div className="flex items-center gap-2 text-[13px] font-semibold">
          <span className={cn("h-2 w-2 rounded-full", live ? "bg-[#4d9b6b]" : "bg-[#c08a2e]")} />
          {live ? "Codex CLI connected" : "Offline / mock path"}
        </div>
        <p className="mt-2 text-[11px] leading-5 text-[#777d83] dark:text-[#9c9c95]">
          {live
            ? "Requests use the bundled Codex CLI route with schema-validated, conflict-safe note actions."
            : mode === "preview"
              ? "This public preview uses deterministic local responses. It does not contact a model or persist after reload."
              : "Codex remains the primary route. Authentication and provider failures fall back to the labelled local responder."}
        </p>
        <p className="mt-3 truncate font-mono text-[10px] text-[#9aa0a6]">{provider}</p>
      </div>
    </>
  );
}

function AgentPanel({ turns, intro, activeNote, providerLabel, sending, error, onClose, onSend }: {
  turns: AgentTurn[];
  intro?: string;
  activeNote: FinalArtifact | null;
  providerLabel: string;
  sending: boolean;
  error: string | null;
  onClose: () => void;
  onSend: (message: string) => Promise<void>;
}) {
  const [message, setMessage] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [sending, turns.length]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = message.trim();
    if (!text || sending) return;
    setMessage("");
    void onSend(text);
  };

  return (
    <section className="cn-workspace-pop fixed bottom-3 right-3 z-60 flex h-[min(660px,calc(100vh-76px))] w-[calc(100vw-24px)] min-w-0 max-w-[408px] flex-col overflow-hidden rounded-[26px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05),0_30px_90px_rgba(0,0,0,0.16)] dark:bg-[#232322] sm:bottom-[18px] sm:right-[18px] sm:h-[min(660px,calc(100vh-90px))] sm:w-[min(408px,calc(100vw-36px))]">
      <header className="flex min-w-0 shrink-0 items-center gap-2.5 px-5 pb-2 pt-4">
        <span className={cn("h-1.5 w-1.5 rounded-full bg-[#17181b] dark:bg-[#ecece8]", sending && "animate-pulse")} />
        <span className="text-[13px] font-medium">Agent</span>
        <span className="min-w-0 flex-1 truncate text-[12px] text-[#9aa0a6]">{sending ? "Working on your note…" : providerLabel}</span>
        <button type="button" onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-[9px] text-[#9aa0a6] hover:bg-black/[0.045] hover:text-[#17181b] dark:hover:bg-white/[0.07] dark:hover:text-white" aria-label="Minimize agent">
          <span className="h-px w-3 bg-current" />
        </button>
      </header>
      <div ref={logRef} className="cn-scrollbar min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-5 py-2">
        <p className="mb-5 min-w-0 [overflow-wrap:anywhere] text-[14px] leading-[1.7] text-[#2e3033] dark:text-[#d2d2cc]">
          {intro ?? `I’m ready to help with ${activeNote?.title ?? "your notes"}. Ask for a summary, rewrite, checklist, or a new note.`}
        </p>
        {turns.map((turn) => <AgentTurnItem key={turn.id} turn={turn} />)}
        {!turns.length && (
          <div className="space-y-1.5 pb-4">
            <ActivityLine icon={<PiSparkle />} text="Reading the active note" />
            <ActivityLine icon={<PiList />} text="Waiting for a bounded instruction" />
          </div>
        )}
        {sending && (
          <div className="flex items-center gap-1.5 py-3" aria-label="Agent is working">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#9aa0a6]" />
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#9aa0a6] [animation-delay:150ms]" />
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#9aa0a6] [animation-delay:300ms]" />
          </div>
        )}
        {error && (
          <div className="my-3 flex min-w-0 gap-2 rounded-[14px] bg-[#b45143]/10 px-3 py-2.5 text-[12px] leading-5 text-[#a44437]">
            <PiWarningCircle className="mt-0.5 shrink-0 text-base" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{error}</span>
          </div>
        )}
      </div>
      <form onSubmit={submit} className="min-w-0 shrink-0 overflow-hidden px-3.5 pb-3.5 pt-2">
        <div className="flex min-w-0 items-end gap-2.5 overflow-hidden rounded-[18px] bg-white py-2.5 pl-4 pr-2.5 ring-1 ring-black/[0.09] dark:bg-[#232322] dark:ring-white/[0.12]">
          <textarea
            rows={1}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Reply to the agent…"
            aria-label="Message the agent"
            className="max-h-28 min-h-6 min-w-0 flex-1 resize-none bg-transparent text-[13.5px] leading-5 text-[#17181b] outline-none placeholder:text-[#9aa0a6] dark:text-[#ecece8]"
          />
          <button
            type="submit"
            disabled={!message.trim() || sending}
            aria-label="Send message"
            className="flex h-[29px] w-[29px] shrink-0 items-center justify-center rounded-full bg-[#17181b] text-[13px] text-white transition-opacity disabled:opacity-30 dark:bg-[#ecece8] dark:text-[#191918]"
          >
            {sending ? <PiCircleNotch className="animate-spin" /> : <PiArrowUp />}
          </button>
        </div>
      </form>
    </section>
  );
}

function AgentTurnItem({ turn }: { turn: AgentTurn }) {
  if (turn.kind === "user") {
    return <div className="my-3 flex min-w-0 justify-end"><p className="min-w-0 max-w-[82%] [overflow-wrap:anywhere] rounded-[16px_16px_5px_16px] bg-[#edeff1] px-3.5 py-2 text-[13.5px] leading-5 dark:bg-[#2c2c2b]">{turn.text}</p></div>;
  }
  if (turn.kind === "assistant") {
    return <p className="my-4 min-w-0 [overflow-wrap:anywhere] text-[14px] leading-[1.7] text-[#2e3033] dark:text-[#d2d2cc]">{turn.text}</p>;
  }
  const icon = turn.activityKind === "write"
    ? <PiFile />
    : turn.activityKind === "complete"
      ? <PiCheck />
      : turn.activityKind === "error"
        ? <PiWarningCircle />
        : turn.kind === "tool"
          ? <PiCode />
          : <PiSparkle />;
  return (
    <div className="flex min-w-0 items-start gap-3 py-1.5 text-[13px] leading-5 text-[#6b6f75] dark:text-[#9c9c95]">
      <span className="mt-0.5 flex w-[18px] shrink-0 justify-center text-[14px] text-[#9aa0a6]">{icon}</span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{turn.text}</span>
      {(turn.additions != null || turn.deletions != null) && (
        <span className="shrink-0 font-mono text-[10px]"><span className="text-[#2f855a]">+{turn.additions ?? 0}</span> <span className="text-[#c4402f]">−{turn.deletions ?? 0}</span></span>
      )}
    </div>
  );
}

function ActivityLine({ icon, text }: { icon: React.ReactNode; text: string }) {
  return <div className="flex items-center gap-3 py-1 text-[13px] text-[#777d83] dark:text-[#9c9c95]"><span className="flex w-[18px] justify-center text-[#9aa0a6]">{icon}</span>{text}</div>;
}

function AgentGlyph({ live }: { live: boolean }) {
  return (
    <span className="grid grid-cols-3 gap-[2.5px]">
      {Array.from({ length: 9 }, (_, index) => <span key={index} className={cn("h-[3px] w-[3px] rounded-full bg-[#17181b] dark:bg-[#ecece8]", live && "animate-pulse")} style={{ animationDelay: `${index * 80}ms` }} />)}
    </span>
  );
}

function WorkspaceState({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex h-screen items-center justify-center bg-[#f6f7f8] px-6 text-center text-[#17181b] dark:bg-[#191918] dark:text-[#ecece8]">
      <div className="max-w-sm">
        <div className="mx-auto text-3xl text-[#9aa0a6]">{icon}</div>
        <h1 className="mt-4 text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-[#777d83]">{body}</p>
      </div>
    </div>
  );
}

function formatNoteDate(note: FinalArtifact): string {
  const date = new Date(note.updatedAt ?? note.createdAt);
  if (Number.isNaN(date.getTime())) return "LOCAL NOTE";
  return new Intl.DateTimeFormat("en", { month: "long", day: "numeric", year: "numeric" }).format(date);
}

function slugify(title: string): string {
  const slug = title.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug || "untitled-note";
}
