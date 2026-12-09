"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/utils/cn";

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
  if (result.state === "running")
    return <span className="text-ink-faint">Waiting for a reply…</span>;
  if (result.state === "ok") {
    return (
      <span className="text-ledger">
        Replied in {(result.latencyMs / 1000).toFixed(1)} s{" "}
        <span className="font-mono text-[12.5px] text-ink-muted">({result.modelUsed})</span>
      </span>
    );
  }
  return <span className="text-stop">{result.message}</span>;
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
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [tests, setTests] = useState<Partial<Record<Role, TestResult>>>({});
  // Bumped whenever a role's assignment changes, so a Test that finishes late is ignored.
  const assignmentVersion = useRef<Partial<Record<Role, number>>>({});

  useEffect(() => {
    if (response?.config && !dirty) setDraft(response.config);
  }, [response, dirty]);

  const update = (role: Role, next: RoleAssignment) => {
    if (!draft) return;
    setDraft({ ...draft, roles: { ...draft.roles, [role]: next } });
    setDirty(true);
    setSaveMessage(null);
    assignmentVersion.current[role] = (assignmentVersion.current[role] ?? 0) + 1;
    setTests((t) => ({ ...t, [role]: undefined }));
  };

  const invalid = draft
    ? ROLES.filter((r) => !ModelNameSchema.safeParse(draft.roles[r].model).success)
    : [];

  const save = async () => {
    if (!draft || invalid.length > 0) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const { config } = await api<{ config: RoleConfig }>("/api/config", {
        method: "PUT",
        body: draft,
      });
      setDirty(false);
      onSaved(config);
      setSaveMessage({ ok: true, text: "Saved" });
    } catch (err) {
      setSaveMessage({ ok: false, text: (err as Error).message });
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
    <section aria-labelledby="models-heading">
      <div className="flex items-baseline justify-between border-b border-rule-strong pb-3">
        <h2 id="models-heading" className="text-[18px] font-semibold">
          Models for each role
        </h2>
        {draft && (
          <div className="flex items-center gap-4">
            {saveMessage && (
              <span
                role="status"
                className={cn("text-[13px]", saveMessage.ok ? "text-ledger" : "text-stop")}
              >
                {saveMessage.text}
              </span>
            )}
            <Button
              variant="primary"
              onClick={save}
              disabled={!dirty || saving || invalid.length > 0}
            >
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-center justify-between rounded-md bg-stop-soft px-4 py-3 text-[14px] text-stop"
        >
          <span>{error}</span>
          <Button onClick={onRetry}>Try again</Button>
        </div>
      )}

      {response?.autoConfigured && draft && !dirty && (
        <p className="mt-4 text-[14px] text-ink-muted">
          Set up automatically for {PROVIDER_LABELS[draft.roles.client.provider]}. Test each role
          before your first session.
        </p>
      )}

      {response && !response.config && !draft && (
        <div className="mt-6 max-w-[70ch]">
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
        <table className="mt-2 w-full border-collapse text-left text-[14px]">
          <thead>
            <tr className="text-[13px] text-ink-muted">
              <th scope="col" className="w-[26%] py-3 font-medium">
                Role
              </th>
              <th scope="col" className="w-[31%] py-3 font-medium">
                Provider
              </th>
              <th scope="col" className="w-[16%] py-3 font-medium">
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
                    <select
                      aria-label={`${ROLE_LABELS[role].name} provider`}
                      value={assignment.provider}
                      onChange={(e) => {
                        const provider = e.target.value as ProviderId;
                        update(role, { provider, model: DEFAULT_MODELS[provider][role] });
                      }}
                      className="w-full rounded-md border border-rule-strong bg-sheet px-2.5 py-1.5 text-[14px]"
                    >
                      {PROVIDERS.map((p) => (
                        <option key={p} value={p}>
                          {PROVIDER_LABELS[p]}
                          {providers && !providers[p].available ? " (not ready)" : ""}
                        </option>
                      ))}
                    </select>
                    {providers && available === false && (
                      <span className="mt-1 block text-[13px] text-flag">
                        Not ready. See the setup check.
                      </span>
                    )}
                  </td>
                  <td className="py-4 pr-4">
                    <input
                      aria-label={`${ROLE_LABELS[role].name} model`}
                      aria-invalid={modelInvalid}
                      value={assignment.model}
                      onChange={(e) => update(role, { ...assignment, model: e.target.value })}
                      spellCheck={false}
                      className={cn(
                        "w-full rounded-md border bg-sheet px-2.5 py-1.5 font-mono text-[13px]",
                        modelInvalid ? "border-stop" : "border-rule-strong"
                      )}
                    />
                  </td>
                  <td className="py-4">
                    <div className="flex items-start gap-4">
                      <Button
                        onClick={() => test(role)}
                        disabled={tests[role]?.state === "running" || modelInvalid}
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
    </section>
  );
}
