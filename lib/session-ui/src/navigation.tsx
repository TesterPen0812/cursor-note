import { createContext, useContext, useState, type ReactNode } from "react";

export type ScreenState =
  | { name: "onboarding" }
  | { name: "home" }
  | { name: "live" }
  | { name: "review"; sessionId: string }
  | { name: "settings" };

const NavContext = createContext<{
  screen: ScreenState;
  navigate: (s: ScreenState) => void;
}>({ screen: { name: "home" }, navigate: () => {} });

export function NavProvider({ children, initialScreen }: { children: ReactNode; initialScreen: ScreenState }) {
  const [screen, setScreen] = useState<ScreenState>(initialScreen);
  return (
    <NavContext.Provider value={{ screen, navigate: setScreen }}>
      {children}
    </NavContext.Provider>
  );
}

export function useNav() {
  return useContext(NavContext);
}
