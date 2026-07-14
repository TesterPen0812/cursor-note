import { useState, type ReactNode } from "react";
import {
  PiCaretLeft,
  PiCaretRight,
  PiGearSix,
  PiHouse,
  PiPlusCircle,
  PiRecordFill,
  PiWaveform,
  PiSidebarSimple,
} from "react-icons/pi";
import { useNav } from "../navigation";
import {
  useActiveSession,
  useEnvironment,
  useSessionList,
} from "../bridge-context";
import { cn } from "../cn";
import { BrandMark } from "./BrandMark";

export function Layout({
  children,
  hideNav = false,
}: {
  children: ReactNode;
  hideNav?: boolean;
}) {
  const { screen, navigate } = useNav();
  const active = useActiveSession();
  const env = useEnvironment();
  const { sessions } = useSessionList();
  const [navCollapsed, setNavCollapsed] = useState(false);

  const isRunning =
    active.session?.status === "active" || active.session?.status === "paused";
  const recentSessions = sessions.slice(0, 5);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {!hideNav && (
        <aside
          className={cn(
            "hidden h-full shrink-0 flex-col border-r border-black/[0.055] bg-[#f7f7f6] transition-[width] duration-200 lg:flex dark:border-white/[0.07] dark:bg-[#171717]",
            navCollapsed ? "w-[48px]" : "w-[252px]",
          )}
        >
          {navCollapsed ? (
            <div className="flex h-14 items-center justify-center">
              <button
                type="button"
                onClick={() => setNavCollapsed(false)}
                className="cn-icon-button"
                aria-label="Expand sidebar"
              >
                <PiSidebarSimple />
              </button>
            </div>
          ) : (
            <>
              <div className="flex h-14 items-center gap-2 px-4">
                {/* Electron supplies the native macOS traffic lights. Keep their
                inset clear instead of drawing a second set over them. */}
                {env?.mode === "desktop" && (
                  <div className="w-[58px] shrink-0" aria-hidden="true" />
                )}
                <div className="ml-auto flex items-center gap-1 text-[#969696]">
                  <button
                    onClick={() => navigate({ name: "home" })}
                    className="rounded-lg p-1.5 hover:bg-black/[0.045] hover:text-foreground"
                    aria-label="Back"
                  >
                    <PiCaretLeft className="h-4 w-4" />
                  </button>
                  <button
                    className="rounded-lg p-1.5 opacity-40"
                    aria-label="Forward"
                    disabled
                  >
                    <PiCaretRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setNavCollapsed(true)}
                    className="rounded-lg p-1.5 hover:bg-black/[0.045] hover:text-foreground dark:hover:bg-white/[0.06]"
                    aria-label="Collapse sidebar"
                  >
                    <PiSidebarSimple className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate({ name: "home" })}
                className="flex items-center gap-2 px-4 pb-4 pt-1 text-left"
              >
                <BrandMark size={22} />
                <span className="text-[17px] font-semibold tracking-[-0.02em]">
                  Cursor Note
                </span>
              </button>

              <nav className="px-2">
                <NavButton
                  active={screen.name === "home"}
                  icon={<PiPlusCircle />}
                  label="New session"
                  onClick={() => navigate({ name: "home" })}
                />
                {isRunning && (
                  <NavButton
                    active={screen.name === "live"}
                    icon={<PiRecordFill className="text-[#ff5d4f]" />}
                    label="Live session"
                    trailing={
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff5d4f]" />
                    }
                    onClick={() => navigate({ name: "live" })}
                  />
                )}
                <NavButton
                  active={screen.name === "settings"}
                  icon={<PiGearSix />}
                  label="Settings"
                  onClick={() => navigate({ name: "settings" })}
                />
              </nav>

              <div className="mt-7 px-4 text-[13px] font-medium text-[#9c9c9c]">
                Recent
              </div>
              <div className="mt-2 flex-1 overflow-y-auto px-2">
                {recentSessions.map((session) => (
                  <button
                    key={session.id}
                    onClick={() =>
                      navigate({ name: "review", sessionId: session.id })
                    }
                    className={cn(
                      "mb-0.5 flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-[13px] transition-colors",
                      screen.name === "review" &&
                        screen.sessionId === session.id
                        ? "bg-black/[0.055] text-foreground dark:bg-white/[0.08]"
                        : "text-[#555] hover:bg-black/[0.035] dark:text-[#b6b6b6] dark:hover:bg-white/[0.05]",
                    )}
                  >
                    <PiWaveform className="h-[15px] w-[15px] shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      {session.title}
                    </span>
                    {session.status === "processing" && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[#f2a93b]" />
                    )}
                  </button>
                ))}
                {recentSessions.length === 0 && (
                  <p className="px-2.5 py-2 text-xs text-muted-foreground">
                    Your captured sessions will appear here.
                  </p>
                )}
              </div>

              <div className="px-3 pb-3">
                <div className="flex items-center gap-2 rounded-[12px] px-2 py-2 text-xs text-muted-foreground">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#e9e5ff] text-[10px] font-semibold text-[#6c56c8] dark:bg-[#352d52] dark:text-[#c7baff]">
                    CN
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">
                      Personal
                    </div>
                    <div className="truncate">
                      {env?.mode === "desktop" ? "Local Mac" : "Preview mode"}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {!hideNav && (
          <header className="flex h-12 shrink-0 items-center border-b border-black/[0.055] px-4 lg:hidden dark:border-white/[0.07]">
            <BrandMark size={19} />
            <span className="ml-2 text-sm font-semibold">Cursor Note</span>
            <div className="ml-auto flex gap-1">
              <button
                onClick={() => navigate({ name: "home" })}
                className="rounded-lg p-2 hover:bg-muted"
                aria-label="Home"
              >
                <PiHouse />
              </button>
              <button
                onClick={() => navigate({ name: "settings" })}
                className="rounded-lg p-2 hover:bg-muted"
                aria-label="Settings"
              >
                <PiGearSix />
              </button>
            </div>
          </header>
        )}
        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
      </div>
    </div>
  );
}

function NavButton({
  active,
  icon,
  label,
  trailing,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  trailing?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "mb-0.5 flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[14px] transition-colors",
        active
          ? "bg-black/[0.055] text-foreground dark:bg-white/[0.08]"
          : "text-[#444] hover:bg-black/[0.035] dark:text-[#c6c6c6] dark:hover:bg-white/[0.05]",
      )}
    >
      <span className="text-[17px]">{icon}</span>
      <span className="flex-1">{label}</span>
      {trailing}
    </button>
  );
}
