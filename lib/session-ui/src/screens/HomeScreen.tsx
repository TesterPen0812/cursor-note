import { useEffect } from "react";
import { PiCircleNotch, PiNotePencil } from "react-icons/pi";
import { useSessionList } from "../bridge-context";
import { Layout } from "../components/Layout";
import { useNav } from "../navigation";

export function HomeScreen() {
  const { sessions, loading, refresh } = useSessionList();
  const { navigate } = useNav();

  useEffect(() => {
    if (!loading && sessions[0]) {
      navigate({ name: "review", sessionId: sessions[0].id });
    }
  }, [loading, navigate, sessions]);

  if (loading || sessions[0]) {
    return (
      <Layout hideNav>
        <div className="flex h-screen items-center justify-center bg-[#f6f7f8] text-[#777d83] dark:bg-[#191918] dark:text-[#9c9c95]">
          <div className="text-center">
            <PiCircleNotch className="mx-auto animate-spin text-2xl" />
            <p className="mt-3 text-sm">Opening your notes…</p>
          </div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout hideNav>
      <div className="flex h-screen items-center justify-center bg-[#f6f7f8] px-6 text-[#17181b] dark:bg-[#191918] dark:text-[#ecece8]">
        <div className="max-w-sm text-center">
          <PiNotePencil className="mx-auto text-3xl text-[#9aa0a6]" />
          <h1 className="mt-4 text-xl font-semibold">No local workspace found</h1>
          <p className="mt-2 text-sm leading-6 text-[#777d83]">Cursor Note could not create its first local note. Retry the storage connection or restart the desktop app.</p>
          <button type="button" onClick={() => void refresh()} className="cn-workspace-primary mt-6">Retry</button>
        </div>
      </div>
    </Layout>
  );
}
