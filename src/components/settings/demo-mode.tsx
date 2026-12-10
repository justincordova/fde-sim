"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { DEMO_EVENT, type DemoState } from "@/lib/ui/demo";
import { api } from "@/utils/api-client";

export function DemoMode({ onChanged }: { onChanged: () => void }) {
  const [state, setState] = useState<DemoState | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<DemoState>("/api/setup/demo")
      .then(setState)
      .catch(() => setState({ enabled: false, forcedByEnv: false }));
  }, []);

  const change = async (enabled: boolean) => {
    setSaving(true);
    try {
      const next = await api<DemoState>("/api/setup/demo", { method: "PUT", body: { enabled } });
      setState(next);
      window.dispatchEvent(new CustomEvent(DEMO_EVENT, { detail: next.enabled }));
      toast.success(next.enabled ? "Demo mode is on" : "Demo mode is off", { key: "demo-mode" });
      onChanged();
    } catch (error) {
      toast.error("Couldn't change demo mode", { description: (error as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="demo-heading"
      className="flex items-start gap-5 rounded-xl border border-rule bg-sheet px-5 py-4 shadow-card"
    >
      <div className="min-w-0 flex-1">
        <h2 id="demo-heading" className="text-[15px] font-semibold tracking-[-0.015em]">
          Demo mode
        </h2>
        <p className="mt-1 max-w-[70ch] text-[13.5px] leading-relaxed text-ink-muted">
          Try every screen without signing in or an API key. The client, assistant, coach and grader
          give canned replies, and the coach still only hands out code once you've explained a step.
          Docker still runs your code, so sample and hidden tests are real. Scenario generation is
          off.
        </p>
        {state?.forcedByEnv && (
          <p className="mt-2 text-[13px] text-flag">
            On because FDE_SIM_DEMO is set in the environment. Remove it to turn demo mode off.
          </p>
        )}
      </div>
      {state ? (
        <Switch
          checked={state.enabled}
          onChange={(v) => void change(v)}
          label="Demo mode"
          disabled={saving || state.forcedByEnv}
        />
      ) : (
        <Skeleton className="h-5 w-9 rounded-full" />
      )}
    </section>
  );
}
