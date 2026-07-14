import { useEnvironment, useSettings } from "../bridge-context";
import { Layout } from "../components/Layout";
import { Shield, Settings2, Folder, Zap } from "lucide-react";
import { cn } from "../cn";

export function SettingsScreen() {
  const { settings, update } = useSettings();
  const environment = useEnvironment();

  if (!settings) {
    return (
      <Layout>
        <div className="flex h-[80vh] items-center justify-center font-mono text-sm text-muted-foreground">
          LOADING_SETTINGS...
        </div>
      </Layout>
    );
  }

  const handleToggle = (key: keyof typeof settings) => {
    update({ [key]: !settings[key] });
  };

  const handleChange = (key: keyof typeof settings, value: any) => {
    update({ [key]: value });
  };

  return (
    <Layout>
      <div className="h-full overflow-y-auto bg-white dark:bg-[#111]">
        <div className="mx-auto max-w-3xl px-6 py-12 sm:px-10">
          <header className="mb-10">
            <p className="cn-eyebrow">Cursor Note</p>
            <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.035em] text-foreground">
              Settings
            </h1>
            <p className="mt-2 text-muted-foreground">
              Configure capture behavior and AI preferences.
            </p>
          </header>

          <div className="space-y-10">
            <section>
              <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-foreground">
                <Zap className="h-5 w-5 text-primary" /> Capture & Shortcuts
              </h2>
              <div className="overflow-hidden rounded-[18px] bg-[#f7f7f6] dark:bg-white/[0.045]">
                <div className="flex items-center justify-between border-b border-black/[0.055] p-5 dark:border-white/[0.07]">
                  <div>
                    <div className="font-semibold text-card-foreground">
                      Global Hotkey
                    </div>
                    <div className="text-sm text-muted-foreground">
                      Start or stop recording from anywhere.
                    </div>
                  </div>
                  <input
                    type="text"
                    value={settings.hotkey}
                    onChange={(e) => handleChange("hotkey", e.target.value)}
                    className="w-24 rounded-[10px] bg-white px-3 py-1.5 text-center font-mono text-sm outline-none ring-1 ring-black/[0.07] focus:ring-black/[0.16] dark:bg-[#202020] dark:ring-white/[0.09]"
                  />
                </div>
                <ToggleRow
                  title="Auto-Capture Evidence"
                  description="Automatically capture screenshots when cursor dwells or bug words are spoken."
                  checked={settings.autoCapture}
                  onChange={() => handleToggle("autoCapture")}
                />
                <ToggleRow
                  title="Capture Screen"
                  description="Record the screen during sessions."
                  checked={settings.captureScreen}
                  onChange={() => handleToggle("captureScreen")}
                />
                <ToggleRow
                  title="Capture Microphone"
                  description="Record and transcribe audio."
                  checked={settings.captureMic}
                  onChange={() => handleToggle("captureMic")}
                />
                <ToggleRow
                  title="Capture Cursor"
                  description="Track cursor movements and clicks."
                  checked={settings.captureCursor}
                  onChange={() => handleToggle("captureCursor")}
                  isLast
                />
              </div>
            </section>

            <section>
              <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-foreground">
                <Settings2 className="h-5 w-5 text-primary" /> Analysis &
                Processing
              </h2>
              <div className="overflow-hidden rounded-[18px] bg-[#f7f7f6] dark:bg-white/[0.045]">
                <div className="flex items-center justify-between border-b border-black/[0.055] p-5 dark:border-white/[0.07]">
                  <div>
                    <div className="font-semibold text-card-foreground">
                      AI Quality
                    </div>
                    <div className="text-sm text-muted-foreground">
                      Controls how deeply the built-in agent reasons.
                    </div>
                  </div>
                  <select
                    value={settings.aiQuality}
                    onChange={(e) => handleChange("aiQuality", e.target.value)}
                    className="rounded-[10px] bg-white px-3 py-1.5 text-sm outline-none ring-1 ring-black/[0.07] focus:ring-black/[0.16] dark:bg-[#202020] dark:ring-white/[0.09]"
                  >
                    <option value="mock">Economy (Fastest)</option>
                    <option value="balanced">Balanced</option>
                    <option value="high">High (Smartest)</option>
                  </select>
                </div>
                <ToggleRow
                  title="Redact Sensitive Data"
                  description="Attempt to hide API keys, emails, and passwords from captured evidence."
                  checked={settings.redactSensitive}
                  onChange={() => handleToggle("redactSensitive")}
                  icon={<Shield className="h-4 w-4 text-amber-500" />}
                  isLast
                />
              </div>
            </section>

            <section>
              <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-foreground">
                <Folder className="h-5 w-5 text-primary" /> Storage
              </h2>
              <div className="overflow-hidden rounded-[18px] bg-[#f7f7f6] p-5 dark:bg-white/[0.045]">
                <div className="mb-2 font-semibold text-card-foreground">
                  Session Data Location
                </div>
                <div className="text-sm text-muted-foreground mb-4">
                  Where local session files and images are saved.
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={settings.storagePath}
                    disabled
                    className="flex-1 rounded-[10px] bg-black/[0.035] px-3 py-2 font-mono text-sm text-muted-foreground dark:bg-white/[0.055]"
                  />
                  <button
                    disabled
                    className="cn-button cursor-not-allowed opacity-50"
                  >
                    Browse
                  </button>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {environment?.mode === "desktop"
                    ? "Sessions remain on this Mac unless you export them."
                    : "Preview sessions are stored in memory and reset with the preview."}
                </p>
              </div>
            </section>
          </div>
        </div>
      </div>
    </Layout>
  );
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
  icon,
  isLast = false,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: () => void;
  icon?: React.ReactNode;
  isLast?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between p-5",
        !isLast && "border-b border-black/[0.055] dark:border-white/[0.07]",
      )}
    >
      <div>
        <div className="font-semibold text-card-foreground flex items-center gap-2">
          {icon} {title}
        </div>
        <div className="text-sm text-muted-foreground">{description}</div>
      </div>
      <button
        role="switch"
        aria-checked={checked}
        onClick={onChange}
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          checked ? "bg-primary" : "bg-input",
        )}
      >
        <span
          className={cn(
            "pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform",
            checked ? "translate-x-5" : "translate-x-0",
          )}
        />
      </button>
    </div>
  );
}
