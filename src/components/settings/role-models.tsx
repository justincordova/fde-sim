"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Select } from "@/components/ui/select";
import { Shimmer } from "@/components/ui/shimmer";
import { toast } from "@/components/ui/toast";
import {
  DEFAULT_MODELS,
  PROVIDER_LABELS,
  PROVIDERS,
  type ProviderId,
  ROLE_LABELS,
  ROLES,
  type Role,
} from "@/constants/roles";
import {
  defaultConfigFor,
  ModelNameSchema,
  type RoleAssignment,
  type RoleConfig,
} from "@/lib/config/schema";
import type { ProviderAvailability } from "@/lib/setup/check";
import { api } from "@/utils/api-client";
import { ModelPicker } from "./model-picker";

type TestResult =
  | { state: "running" }
  | { state: "ok"; latencyMs: number; modelUsed: string }
  | { state: "error"; message: string };

interface TestResponse {
  ok: boolean;
  latencyMs: number;
  modelUsed?: string;
  error?: string;
}

function TestOutcome({ result }: { result: TestResult | undefined }) {
  if (!result) return null;
  if (result.state === "running") return <Shimmer>Waiting for a reply…</Shimmer>;
  if (result.state === "ok") {
    return (
      <span className="animate-fade-in text-ledger">
        Replied in {(result.latencyMs / 1000).toFixed(1)} s{" "}
        <span className="font-mono text-[12.5px] text-ink-muted">({result.modelUsed})</span>
      </span>
    );
  }
  return <span className="animate-fade-in break-words text-stop">{result.message}</span>;
}

export function RoleModels({
  response,
  error,
  providers,
  onRetry,
  onSaved,
}: {
  response: { config: RoleConfig | null; autoConfigured: boolean } | null;
  error: string | null;
  providers: Record<ProviderId, ProviderAvailability> | null;
  onRetry: () => void;
  onSaved: (config: RoleConfig) => void;
}) {
  const [draft, setDraft] = useState<RoleConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tests, setTests] = useState<Partial<Record<Role, TestResult>>>({});
  // Bumped whenever a role's assignment changes, so a Test that finishes late is ignored.
  const assignmentVersion = useRef<Partial<Record<Role, number>>>({});

  useEffect(() => {
    if (response?.config && !dirty) setDraft(response.config);
  }, [response, dirty]);

  // Following a link inside the app with unsaved model choices asks first. Captured on the document,
  // before Next's Link handles the click, so the navigation can be held until the user decides.
  const router = useRouter();
  const [leavingTo, setLeavingTo] = useState<string | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const hold = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank") return;
      if (link.hasAttribute("download")) return;
      const url = new URL(link.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname)
        return;
      event.preventDefault();
      event.stopPropagation();
      setLeavingTo(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", hold, true);
    return () => document.removeEventListener("click", hold, true);
  }, [dirty]);

  // Closing or reloading the page with unsaved model choices asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers only prompt when returnValue is set.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (role: Role, next: RoleAssignment) => {
    if (!draft) return;
    setDraft({ ...draft, roles: { ...draft.roles, [role]: next } });
    setDirty(true);
    assignmentVersion.current[role] = (assignmentVersion.current[role] ?? 0) + 1;
    setTests((t) => ({ ...t, [role]: undefined }));
  };

  const invalid = draft
    ? ROLES.filter((r) => !ModelNameSchema.safeParse(draft.roles[r].model).success)
    : [];

  const save = async () => {
    if (!draft || invalid.length > 0) return;
    setSaving(true);
    try {
      const { config } = await api<{ config: RoleConfig }>("/api/config", {
        method: "PUT",
        body: draft,
      });
      setDirty(false);
      onSaved(config);
      toast.success("Models saved", { key: "models" });
    } catch (err) {
      toast.error("Models not saved", { key: "models", description: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const test = async (role: Role) => {
    if (!draft) return;
    const version = assignmentVersion.current[role] ?? 0;
    const current = () => (assignmentVersion.current[role] ?? 0) === version;
    setTests((t) => ({ ...t, [role]: { state: "running" } }));
    try {
      const result = await api<TestResponse>("/api/setup/test", {
        method: "POST",
        body: { role, assignment: draft.roles[role] },
      });
      if (!current()) return;
      setTests((t) => ({
        ...t,
        [role]: result.ok
          ? { state: "ok", latencyMs: result.latencyMs, modelUsed: result.modelUsed ?? "" }
          : { state: "error", message: result.error ?? "Failed" },
      }));
    } catch (err) {
      if (!current()) return;
      setTests((t) => ({ ...t, [role]: { state: "error", message: (err as Error).message } }));
    }
  };

  return (
    <section
      aria-labelledby="models-heading"
      className="rounded-xl border border-rule bg-sheet shadow-card"
    >
      <div className="flex items-center justify-between gap-4 border-b border-rule px-5 py-3.5">
        <h2 id="models-heading" className="text-[15px] font-semibold tracking-[-0.015em]">
          Models for each role
        </h2>
        {draft && (
          <div className="flex items-center gap-4">
            {dirty && (
              <span className="animate-fade-in text-[13px] text-ink-muted">Unsaved changes</span>
            )}
            <Button
              variant="primary"
              onClick={save}
              busy={saving}
              disabled={!dirty || invalid.length > 0}
            >
              Save changes
            </Button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mx-5 mt-4 flex items-center justify-between rounded-lg bg-stop-soft px-4 py-3 text-[14px] text-stop"
        >
          <span>{error}</span>
          <Button onClick={onRetry}>Try again</Button>
        </div>
      )}

      {response?.autoConfigured && draft && !dirty && (
        <p className="mx-5 mt-4 text-[14px] text-ink-muted">
          Set up automatically for {PROVIDER_LABELS[draft.roles.client.provider]}. Test each role
          before your first session.
        </p>
      )}

      {response && !response.config && !draft && (
        <div className="max-w-[70ch] px-5 py-5">
          <p className="text-[15px] leading-relaxed">
            No AI provider is ready yet. Fix one of the AI access checks above and check again, or
            pick a provider to start from.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {PROVIDERS.map((p) => (
              <Button
                key={p}
                onClick={() => {
                  setDraft(defaultConfigFor(p));
                  setDirty(true);
                }}
              >
                {PROVIDER_LABELS[p]}
              </Button>
            ))}
          </div>
        </div>
      )}

      {draft && (
        <table className="w-full border-collapse text-left text-[14px] [&_td:last-child]:pr-5 [&_th:first-child]:pl-5">
          <thead>
            <tr className="text-[12px] text-ink-faint">
              <th scope="col" className="w-[24%] py-3 font-medium">
                Role
              </th>
              <th scope="col" className="w-[28%] py-3 font-medium">
                Provider
              </th>
              <th scope="col" className="w-[24%] py-3 font-medium">
                Model
              </th>
              <th scope="col" className="py-3 font-medium">
                <span className="sr-only">Test</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule border-t border-rule">
            {ROLES.map((role) => {
              const assignment = draft.roles[role];
              const available = providers?.[assignment.provider]?.available;
              const modelInvalid = invalid.includes(role);
              return (
                <tr key={role} className="align-top">
                  <th scope="row" className="py-4 pr-6 font-normal">
                    <span className="block font-medium">{ROLE_LABELS[role].name}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-ink-muted">
                      {ROLE_LABELS[role].job}
                    </span>
                  </th>
                  <td className="py-4 pr-4">
                    <Select
                      label={`${ROLE_LABELS[role].name} provider`}
                      value={assignment.provider}
                      onChange={(provider) =>
                        update(role, { provider, model: DEFAULT_MODELS[provider][role] })
                      }
                      options={PROVIDERS.map((p) => ({
                        value: p,
                        label: PROVIDER_LABELS[p],
                        hint: providers && !providers[p].available ? "not ready" : undefined,
                      }))}
                    />
                    {providers && available === false && (
                      <span className="mt-1 block text-[13px] text-flag">
                        Not ready. See the setup check.
                      </span>
                    )}
                  </td>
                  <td className="py-4 pr-4">
                    <ModelPicker
                      provider={assignment.provider}
                      value={assignment.model}
                      onChange={(model) => update(role, { ...assignment, model })}
                      label={`${ROLE_LABELS[role].name} model`}
                      invalid={modelInvalid}
                    />
                  </td>
                  <td className="py-4">
                    <div className="flex items-start gap-4">
                      <Button
                        onClick={() => test(role)}
                        busy={tests[role]?.state === "running"}
                        disabled={modelInvalid}
                      >
                        Test
                      </Button>
                      <span className="pt-1.5 text-[13px] leading-snug">
                        <TestOutcome result={tests[role]} />
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <ConfirmDialog
        open={leavingTo !== null}
        onClose={() => setLeavingTo(null)}
        onConfirm={() => {
          const to = leavingTo;
          setDirty(false);
          if (to) router.push(to);
        }}
        title="Leave without saving?"
        description="Your model changes aren't saved yet. Leaving drops them."
        confirmLabel="Leave"
        cancelLabel="Stay"
        tone="danger"
      />
    </section>
  );
}
