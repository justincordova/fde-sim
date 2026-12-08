import type { Metadata } from "next";
import { SettingsView } from "@/components/settings/settings-view";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <main className="mx-auto max-w-[1180px] px-8 pt-12 pb-24">
      <h1 className="text-[28px] font-semibold tracking-tight">Settings</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-ink-muted">
        Check that Docker and at least one AI provider work, then choose a model for each role.
      </p>
      <SettingsView />
    </main>
  );
}
