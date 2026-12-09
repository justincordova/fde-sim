import type { Metadata } from "next";
import { SettingsView } from "@/components/settings/settings-view";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <main className="mx-auto max-w-[1120px] px-8 pt-10 pb-24">
      <PageHeader
        title="Settings"
        description="Check that Docker and at least one AI provider work, then choose a model for each role."
      />
      <SettingsView />
    </main>
  );
}
