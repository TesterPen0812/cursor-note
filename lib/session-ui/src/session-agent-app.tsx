import type { DesktopBridge } from "@workspace/session-core";
import { ActiveSessionProvider, BridgeProvider } from "./bridge-context";
import { NavProvider, useNav } from "./navigation";

import { OnboardingScreen } from "./screens/OnboardingScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { LiveCaptureScreen } from "./screens/LiveCaptureScreen";
import { AgentReviewScreen } from "./screens/AgentReviewScreen";
import { SettingsScreen } from "./screens/SettingsScreen";

function AppRouter() {
  const { screen } = useNav();

  switch (screen.name) {
    case "onboarding":
      return <OnboardingScreen />;
    case "home":
      return <HomeScreen />;
    case "live":
      return <LiveCaptureScreen />;
    case "review":
      return <AgentReviewScreen sessionId={screen.sessionId} />;
    case "settings":
      return <SettingsScreen />;
    default:
      return <HomeScreen />;
  }
}

export function SessionAgentApp({ bridge }: { bridge: DesktopBridge }) {
  return (
    <BridgeProvider bridge={bridge}>
      <ActiveSessionProvider>
        <NavProvider initialScreen={{ name: "onboarding" }}>
          <AppRouter />
        </NavProvider>
      </ActiveSessionProvider>
    </BridgeProvider>
  );
}
