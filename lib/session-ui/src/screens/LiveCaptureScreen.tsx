import { useEffect, useRef, useState } from "react";
import {
  PiCamera,
  PiCircleNotch,
  PiPause,
  PiPlay,
  PiSidebar,
  PiStop,
  PiX,
} from "react-icons/pi";
import { formatClock } from "@workspace/session-core";
import { useActiveSession } from "../bridge-context";
import { cn } from "../cn";
import {
  AgentComposer,
  AgentSidebar,
  ConversationStream,
  type WorkspaceSurface,
} from "../components/AgentWorkspace";
import { Layout } from "../components/Layout";
import { useNav } from "../navigation";

export function LiveCaptureScreen() {
  const { navigate } = useNav();
  const active = useActiveSession();
  const [surface, setSurface] = useState<WorkspaceSurface>({
    kind: "conversation",
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const conversationEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (surface.kind === "conversation")
      conversationEndRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "end",
      });
  }, [active.agentTurns.length, active.segments.length, surface.kind]);

  useEffect(() => {
    if (active.session?.status === "review")
      navigate({ name: "review", sessionId: active.session.id });
  }, [active.session?.status, active.session?.id, navigate]);

  if (!active.session) {
    return (
      <Layout>
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          No active session.
        </div>
      </Layout>
    );
  }

  const isPaused = active.session.status === "paused";
  const isProcessing = active.session.status === "processing";
  const workspaceReady =
    active.notes.length > 0 ||
    active.evidence.length > 0 ||
    active.agentTasks.length > 0;
  const chooseSurface = (next: WorkspaceSurface) => {
    setSurface(next);
    setMobileSidebarOpen(false);
  };
  const sidebar = (
    <AgentSidebar
      title="Live conversation"
      notes={active.notes}
      evidence={active.evidence}
      artifacts={[]}
      tasks={active.agentTasks}
      selected={surface}
      onSelect={chooseSurface}
    />
  );

  if (isProcessing) {
    return (
      <Layout>
        <div className="flex h-full flex-col items-center justify-center gap-4 bg-white dark:bg-[#111]">
          <PiCircleNotch className="animate-spin text-2xl text-muted-foreground" />
          <div className="text-center">
            <h2 className="text-xl font-semibold tracking-[-0.025em]">
              Preparing the agent workspace
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              The conversation is safe. Notes and files are still being
              assembled.
            </p>
          </div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="relative flex h-full min-h-0 flex-col bg-white dark:bg-[#111]">
        <header className="flex min-h-[62px] shrink-0 items-center px-5 py-2 sm:px-7">
          {workspaceReady && (
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="cn-icon-button mr-1 xl:hidden"
              aria-label="Open side panel"
            >
              <PiSidebar />
            </button>
          )}
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              isPaused ? "bg-[#e2a536]" : "animate-pulse bg-[#ff5d4f]",
            )}
          />
          <div className="ml-3 min-w-0">
            <div className="truncate text-[13px] font-semibold">
              {isPaused ? "Session paused" : "Cursor Note is listening"}
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              Conversation, notes, and evidence are local
            </div>
          </div>
          <span className="ml-4 rounded-full bg-black/[0.035] px-2.5 py-1 font-mono text-[11px] tabular-nums text-muted-foreground dark:bg-white/[0.06]">
            {formatClock(active.durationMs)}
          </span>
          <div className="ml-auto flex items-center gap-1 rounded-[13px] bg-[#f7f7f6] p-1 dark:bg-white/[0.05]">
            <button
              onClick={() => void active.triggerCapture()}
              className="cn-icon-button"
              aria-label="Capture evidence"
            >
              <PiCamera />
            </button>
            {isPaused ? (
              <button
                onClick={() => void active.resume()}
                className="cn-button bg-white dark:bg-white/[0.08]"
              >
                <PiPlay />
                Resume
              </button>
            ) : (
              <button
                onClick={() => void active.pause()}
                className="cn-button bg-white dark:bg-white/[0.08]"
              >
                <PiPause />
                Pause
              </button>
            )}
            <button
              onClick={() => void active.stop()}
              className="cn-button bg-[#ffebe8] text-[#a83a2e] hover:bg-[#ffe0dc] dark:bg-[#43201d] dark:text-[#ff9b8d]"
            >
              <PiStop />
              Finish
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <section className="flex min-w-0 flex-1 flex-col">
            <main className="min-h-0 flex-1 overflow-y-auto">
              {surface.kind === "conversation" ? (
                <div className="mx-auto w-full max-w-[820px] px-5 pb-6 pt-8 sm:px-9 sm:pt-12">
                  <ConversationStream
                    segments={active.segments}
                    assistantMessages={active.assistantMessages}
                    agentTurns={active.agentTurns}
                    notes={active.notes}
                    evidence={active.evidence}
                    artifacts={[]}
                    revisions={[]}
                    onOpenArtifact={() => undefined}
                    onOpenEvidence={(id) =>
                      setSurface({ kind: "evidence", id })
                    }
                    onUndo={() => undefined}
                    live
                  />
                  <div ref={conversationEndRef} />
                </div>
              ) : surface.kind === "evidence" ? (
                <LiveEvidence id={surface.id} />
              ) : surface.kind === "note" ? (
                <LiveNote id={surface.id} />
              ) : surface.kind === "task" ? (
                <LiveTask id={surface.id} />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  This item will be available when capture finishes.
                </div>
              )}
            </main>

            {surface.kind === "conversation" && (
              <AgentComposer
                onSend={(text) => active.sendAgentMessage(text)}
                placeholder="Talk to Cursor Note or ask it to organise this session…"
              />
            )}
          </section>

          {workspaceReady && (
            <aside className="hidden w-[350px] shrink-0 overflow-hidden pb-5 pt-6 xl:block">
              {sidebar}
            </aside>
          )}
        </div>

        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-50 xl:hidden">
            <button
              type="button"
              className="absolute inset-0 bg-black/15 backdrop-blur-[1px]"
              onClick={() => setMobileSidebarOpen(false)}
              aria-label="Close session workspace"
            />
            <aside className="absolute inset-y-0 right-0 flex w-[min(88vw,360px)] flex-col bg-white px-2 pb-3 pt-4 shadow-2xl dark:bg-[#171717]">
              <div className="mb-3 flex items-center px-2">
                <span className="text-sm font-semibold">Side panel</span>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  className="cn-icon-button ml-auto"
                >
                  <PiX />
                </button>
              </div>
              <div className="min-h-0 flex-1">{sidebar}</div>
            </aside>
          </div>
        )}
      </div>
    </Layout>
  );

  function LiveEvidence({ id }: { id: string }) {
    const evidence = active.evidence.find((item) => item.id === id);
    if (!evidence) return null;
    return (
      <article className="mx-auto max-w-[900px] px-6 py-10 sm:px-10">
        <button
          type="button"
          onClick={() => setSurface({ kind: "conversation" })}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          Back to conversation
        </button>
        <h2 className="mt-5 text-[24px] font-semibold tracking-[-0.03em]">
          {evidence.aiDescription || "Captured evidence"}
        </h2>
        <div className="mt-7 overflow-hidden rounded-[18px] bg-[#f4f4f2]">
          <img
            src={evidence.imageUrl}
            alt={evidence.aiDescription || "Evidence"}
            className="w-full"
          />
        </div>
      </article>
    );
  }

  function LiveNote({ id }: { id: string }) {
    const note = active.notes.find((item) => item.id === id);
    if (!note) return null;
    return (
      <article className="mx-auto max-w-[760px] px-6 py-14 sm:px-10">
        <button
          type="button"
          onClick={() => setSurface({ kind: "conversation" })}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          Back to conversation
        </button>
        <p className="cn-eyebrow mt-7">
          {note.category.replaceAll("_", " ")} · {formatClock(note.timestampMs)}
        </p>
        <h2 className="mt-3 text-[26px] font-semibold leading-9 tracking-[-0.03em]">
          {note.inferredMeaning}
        </h2>
        <blockquote className="mt-7 border-l-2 border-black/[0.09] pl-4 text-[15px] leading-7 text-muted-foreground">
          {note.userWords}
        </blockquote>
      </article>
    );
  }

  function LiveTask({ id }: { id: string }) {
    const task = active.agentTasks.find((item) => item.id === id);
    if (!task) return null;
    return (
      <article className="mx-auto max-w-[760px] px-6 py-14 sm:px-10">
        <button
          type="button"
          onClick={() => setSurface({ kind: "conversation" })}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          Back to conversation
        </button>
        <p className="cn-eyebrow mt-7">{task.specialist} specialist</p>
        <h2 className="mt-3 text-[26px] font-semibold tracking-[-0.03em]">
          {task.title}
        </h2>
        <p className="mt-7 text-[15px] leading-7">
          {task.summary ||
            "Working with the current transcript, notes, and evidence."}
        </p>
      </article>
    );
  }
}
