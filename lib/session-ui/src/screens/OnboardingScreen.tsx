import { useEffect } from "react";
import { usePermissions } from "../bridge-context";
import { useNav } from "../navigation";
import { Layout } from "../components/Layout";
import { Monitor, Mic, Accessibility, ArrowRight } from "lucide-react";
import { cn } from "../cn";
import type { PermissionKind } from "@workspace/session-core";
import { BrandMark } from "../components/BrandMark";

export function OnboardingScreen() {
  const { permissions, request } = usePermissions();
  const { navigate } = useNav();

  useEffect(() => {
    if (
      permissions?.screen === "granted" &&
      permissions?.microphone === "granted" &&
      permissions?.accessibility === "granted"
    ) {
      navigate({ name: "home" });
    }
  }, [permissions, navigate]);

  if (!permissions) {
    return <div className="flex h-screen items-center justify-center bg-background"><span className="text-muted-foreground">Loading...</span></div>;
  }

  const allGranted = permissions.screen === "granted" && permissions.microphone === "granted" && permissions.accessibility === "granted";

  const handleRequest = async (kind: PermissionKind) => {
    await request(kind);
  };

  return (
    <Layout hideNav>
      <div className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center px-6 py-16">
        <BrandMark size={48} className="mb-8 opacity-80" />

        <h1 className="mb-2 text-center text-3xl font-bold tracking-tight text-foreground">
          Welcome to Cursor Note
        </h1>
        <p className="mb-10 text-center text-muted-foreground">
          Grant only the permissions needed for explicit capture sessions. Nothing is recorded before you start or after you stop.
        </p>

        <div className="w-full space-y-4">
          <PermissionCard
            icon={<Monitor className="h-5 w-5" />}
            title="Screen Recording"
            description="Required to capture visual evidence when you say 'capture' or encounter a bug."
            status={permissions.screen}
            onRequest={() => handleRequest("screen")}
          />
          <PermissionCard
            icon={<Mic className="h-5 w-5" />}
            title="Microphone"
            description="Required to generate transcripts and detect voice commands."
            status={permissions.microphone}
            onRequest={() => handleRequest("microphone")}
          />
          <PermissionCard
            icon={<Accessibility className="h-5 w-5" />}
            title="Accessibility"
            description="Required to track your cursor position globally."
            status={permissions.accessibility}
            onRequest={() => handleRequest("accessibility")}
          />
        </div>

        <div className="mt-12 w-full">
          <button
            onClick={() => navigate({ name: "home" })}
            disabled={!allGranted}
            className="group flex w-full items-center justify-center gap-2 rounded-[14px] bg-primary py-3.5 text-sm font-semibold text-primary-foreground transition-all hover:opacity-90 disabled:opacity-40"
          >
            Continue to App
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </button>
        </div>
      </div>
    </Layout>
  );
}

function PermissionCard({
  icon,
  title,
  description,
  status,
  onRequest,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  status: string;
  onRequest: () => void;
}) {
  const isGranted = status === "granted";

  return (
    <div className={cn("flex flex-col gap-4 rounded-[18px] p-5 transition-colors", isGranted ? "bg-[#f7f7f6] dark:bg-white/[0.055]" : "bg-[#fafaf9] dark:bg-white/[0.035]")}>
      <div className="flex items-start gap-4">
        <div className={cn("mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px]", isGranted ? "bg-white text-foreground shadow-sm dark:bg-white/[0.08]" : "bg-black/[0.035] text-muted-foreground dark:bg-white/[0.045]")}>
          {icon}
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-foreground">{title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="flex items-center justify-end">
        {isGranted ? (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-green-100 px-2.5 py-1 text-xs font-medium text-green-700 dark:bg-green-900/30 dark:text-green-400">
            Granted
          </span>
        ) : (
          <button onClick={onRequest} className="cn-button">
            Grant Access
          </button>
        )}
      </div>
    </div>
  );
}
