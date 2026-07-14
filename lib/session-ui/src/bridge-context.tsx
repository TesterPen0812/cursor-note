/**
 * React data layer over the DesktopBridge.
 *
 * The renderer never touches a bridge method directly — it goes through the
 * provider + hooks here. That keeps every screen identical whether it's driven
 * by the mock bridge (preview) or the Electron-backed bridge (desktop).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AgentMessageResult,
  AgentMessageContext,
  AssistantMessage,
  AgentTask,
  AgentTurn,
  ClickEvent,
  DesktopBridge,
  EnvironmentInfo,
  EvidenceAsset,
  ExportFormat,
  ExportResult,
  FinalArtifact,
  NoteCandidate,
  NotePatch,
  PermissionKind,
  PermissionsState,
  Session,
  SessionDetail,
  SessionMode,
  SessionSettings,
  SessionSummary,
  TranscriptSegment,
  CursorSample,
} from "@workspace/session-core";

const BridgeContext = createContext<DesktopBridge | null>(null);

export function BridgeProvider({
  bridge,
  children,
}: {
  bridge: DesktopBridge;
  children: ReactNode;
}) {
  return <BridgeContext.Provider value={bridge}>{children}</BridgeContext.Provider>;
}

export function useBridge(): DesktopBridge {
  const bridge = useContext(BridgeContext);
  if (!bridge) {
    throw new Error("useBridge must be used within a <BridgeProvider>");
  }
  return bridge;
}

export function useEnvironment(): EnvironmentInfo | null {
  const bridge = useBridge();
  const [env, setEnv] = useState<EnvironmentInfo | null>(null);
  useEffect(() => {
    let alive = true;
    bridge.getEnvironment().then((e) => alive && setEnv(e));
    return () => {
      alive = false;
    };
  }, [bridge]);
  return env;
}

export function useSettings() {
  const bridge = useBridge();
  const [settings, setSettings] = useState<SessionSettings | null>(null);
  useEffect(() => {
    let alive = true;
    bridge.getSettings().then((s) => alive && setSettings(s));
    return () => {
      alive = false;
    };
  }, [bridge]);
  const update = useCallback(
    async (patch: Partial<SessionSettings>) => {
      setSettings(await bridge.updateSettings(patch));
    },
    [bridge],
  );
  return { settings, update };
}

export function usePermissions() {
  const bridge = useBridge();
  const [permissions, setPermissions] = useState<PermissionsState | null>(null);
  useEffect(() => {
    let alive = true;
    bridge.getPermissions().then((p) => alive && setPermissions(p));
    const unsub = bridge.subscribe((event) => {
      if (event.type === "permissions.changed") setPermissions(event.permissions);
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [bridge]);
  const request = useCallback(
    (kind: PermissionKind) => bridge.requestPermission(kind),
    [bridge],
  );
  return { permissions, request };
}

export function useSessionList() {
  const bridge = useBridge();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const list = await bridge.listSessions();
    setSessions(list);
    setLoading(false);
  }, [bridge]);

  useEffect(() => {
    void refresh();
    const unsub = bridge.subscribe((event) => {
      if (event.type === "session.state") void refresh();
    });
    return unsub;
  }, [bridge, refresh]);

  return { sessions, loading, refresh };
}

export function useSessionDetail(id: string | null) {
  const bridge = useBridge();
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!id) {
      setDetail(null);
      setLoading(false);
      return;
    }
    setDetail(await bridge.getSession(id));
    setLoading(false);
  }, [bridge, id]);

  useEffect(() => {
    setLoading(true);
    void refresh();
    if (!id) return;
    const unsub = bridge.subscribe((event) => {
      if (
        "sessionId" in event
        && event.sessionId === id
        && ["session.state", "agent.turn", "agent.task", "artifact.updated", "artifact.deleted"].includes(event.type)
      ) void refresh();
    });
    return unsub;
  }, [bridge, id, refresh]);

  const regenerate = useCallback(async () => {
    if (!id) return;
    await bridge.regenerateArtifacts(id);
    await refresh();
  }, [bridge, id, refresh]);

  const updateNote = useCallback(
    async (noteId: string, patch: NotePatch): Promise<NoteCandidate | null> => {
      if (!id) return null;
      const note = await bridge.updateNote(id, noteId, patch);
      await refresh();
      return note;
    },
    [bridge, id, refresh],
  );

  const updateArtifact = useCallback(
    async (artifactId: string, markdown: string): Promise<FinalArtifact | null> => {
      if (!id) return null;
      const artifact = await bridge.updateArtifact(id, artifactId, markdown);
      await refresh();
      return artifact;
    },
    [bridge, id, refresh],
  );

  const createArtifact = useCallback(
    async (input: { title: string; markdown?: string }): Promise<FinalArtifact | null> => {
      if (!id) return null;
      const artifact = await bridge.createArtifact(id, input);
      await refresh();
      return artifact;
    },
    [bridge, id, refresh],
  );

  const renameArtifact = useCallback(
    async (artifactId: string, title: string): Promise<FinalArtifact | null> => {
      if (!id) return null;
      const artifact = await bridge.renameArtifact(id, artifactId, title);
      await refresh();
      return artifact;
    },
    [bridge, id, refresh],
  );

  const deleteArtifact = useCallback(
    async (artifactId: string): Promise<void> => {
      if (!id) return;
      await bridge.deleteArtifact(id, artifactId);
      await refresh();
    },
    [bridge, id, refresh],
  );

  const exportArtifact = useCallback(
    async (artifactId: string, format: ExportFormat): Promise<ExportResult | null> => {
      if (!id) return null;
      return bridge.exportArtifact(id, artifactId, format);
    },
    [bridge, id],
  );

  const sendAgentMessage = useCallback(
    async (text: string, context?: AgentMessageContext): Promise<AgentMessageResult | null> => {
      if (!id) return null;
      const result = await bridge.sendAgentMessage(id, text, context);
      await refresh();
      return result;
    },
    [bridge, id, refresh],
  );

  const undoArtifactRevision = useCallback(
    async (revisionId: string): Promise<FinalArtifact | null> => {
      if (!id) return null;
      const artifact = await bridge.undoArtifactRevision(id, revisionId);
      await refresh();
      return artifact;
    },
    [bridge, id, refresh],
  );

  return { detail, loading, refresh, regenerate, updateNote, updateArtifact, createArtifact, renameArtifact, deleteArtifact, exportArtifact, sendAgentMessage, undoArtifactRevision };
}

export interface ActiveSessionState {
  session: Session | null;
  durationMs: number;
  segments: TranscriptSegment[];
  evidence: EvidenceAsset[];
  notes: NoteCandidate[];
  assistantMessages: AssistantMessage[];
  agentTurns: AgentTurn[];
  agentTasks: AgentTask[];
  clicks: ClickEvent[];
  cursor: CursorSample | null;
  start: (mode: SessionMode) => Promise<Session>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: () => Promise<void>;
  triggerCapture: () => Promise<void>;
  sendAgentMessage: (text: string) => Promise<void>;
  reset: () => void;
}

/**
 * Drives the live capture screen. Starts a session and accumulates the event
 * stream (transcript, evidence, notes, assistant messages) into React state.
 */
function useActiveSessionState(): ActiveSessionState {
  const bridge = useBridge();
  const activeIdRef = useRef<string | null>(null);

  const [session, setSession] = useState<Session | null>(null);
  const [durationMs, setDurationMs] = useState(0);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [evidence, setEvidence] = useState<EvidenceAsset[]>([]);
  const [notes, setNotes] = useState<NoteCandidate[]>([]);
  const [assistantMessages, setAssistant] = useState<AssistantMessage[]>([]);
  const [agentTurns, setAgentTurns] = useState<AgentTurn[]>([]);
  const [agentTasks, setAgentTasks] = useState<AgentTask[]>([]);
  const [clicks, setClicks] = useState<ClickEvent[]>([]);
  const [cursor, setCursor] = useState<CursorSample | null>(null);

  useEffect(() => {
    const unsub = bridge.subscribe((event) => {
      if ("sessionId" in event && event.sessionId !== activeIdRef.current) return;
      switch (event.type) {
        case "session.state":
          setSession(event.session);
          break;
        case "session.tick":
          setDurationMs(event.durationMs);
          break;
        case "transcript.segment":
          setSegments((prev) => [...prev, event.segment]);
          break;
        case "evidence.captured":
          setEvidence((prev) => [...prev, event.evidence]);
          break;
        case "note.candidate":
          setNotes((prev) => [...prev, event.note]);
          break;
        case "assistant.message":
          setAssistant((prev) => [...prev, event.message]);
          break;
        case "agent.turn":
          setAgentTurns((prev) => {
            const index = prev.findIndex((item) => item.id === event.turn.id);
            if (index < 0) return [...prev, event.turn];
            const next = [...prev];
            next[index] = event.turn;
            return next;
          });
          break;
        case "agent.task":
          setAgentTasks((prev) => {
            const next = prev.filter((item) => item.id !== event.task.id);
            return [event.task, ...next];
          });
          break;
        case "cursor.sample":
          setCursor(event.sample);
          break;
      }
    });
    return unsub;
  }, [bridge]);

  const reset = useCallback(() => {
    activeIdRef.current = null;
    setSession(null);
    setDurationMs(0);
    setSegments([]);
    setEvidence([]);
    setNotes([]);
    setAssistant([]);
    setAgentTurns([]);
    setAgentTasks([]);
    setClicks([]);
    setCursor(null);
  }, []);

  const start = useCallback(
    async (mode: SessionMode) => {
      reset();
      const started = await bridge.startSession({ mode });
      activeIdRef.current = started.id;
      setSession(started);
      return started;
    },
    [bridge, reset],
  );

  const pause = useCallback(async () => {
    if (activeIdRef.current) await bridge.pauseSession(activeIdRef.current);
  }, [bridge]);

  const resume = useCallback(async () => {
    if (activeIdRef.current) await bridge.resumeSession(activeIdRef.current);
  }, [bridge]);

  const stop = useCallback(async () => {
    if (activeIdRef.current) await bridge.stopSession(activeIdRef.current);
  }, [bridge]);

  const triggerCapture = useCallback(async () => {
    if (activeIdRef.current) {
      await bridge.triggerCapture(activeIdRef.current, "manual");
    }
  }, [bridge]);

  const sendAgentMessage = useCallback(async (text: string) => {
    if (!activeIdRef.current || !text.trim()) return;
    await bridge.sendAgentMessage(activeIdRef.current, text.trim());
  }, [bridge]);

  return {
    session,
    durationMs,
    segments,
    evidence,
    notes,
    assistantMessages,
    agentTurns,
    agentTasks,
    clicks,
    cursor,
    start,
    pause,
    resume,
    stop,
    triggerCapture,
    sendAgentMessage,
    reset,
  };
}

const ActiveSessionContext = createContext<ActiveSessionState | null>(null);

/**
 * Hosts the single live-session state for the whole app. Mounting this ABOVE the
 * router is essential: Home starts a session, then navigates to the Live screen,
 * which is a *different* component. Without a shared provider each screen would
 * get its own hook instance and the Live screen would never see the running
 * session (its activeIdRef would be null and it would drop every event).
 */
export function ActiveSessionProvider({ children }: { children: ReactNode }) {
  const value = useActiveSessionState();
  return (
    <ActiveSessionContext.Provider value={value}>
      {children}
    </ActiveSessionContext.Provider>
  );
}

export function useActiveSession(): ActiveSessionState {
  const ctx = useContext(ActiveSessionContext);
  if (!ctx) {
    throw new Error(
      "useActiveSession must be used within an <ActiveSessionProvider>",
    );
  }
  return ctx;
}
