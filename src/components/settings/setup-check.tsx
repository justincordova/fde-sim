"use client";

import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusMark } from "@/components/ui/status-mark";
import type { CheckItem, SetupReport } from "@/lib/setup/check";

const GROUPS: Array<{ id: CheckItem["group"]; title: string; placeholder: string[] }> = [
  {
    id: "docker",
    title: "Docker and code runs",
    placeholder: ["Executor", "Docker Engine", "Runner image", "Test run"],
  },
  {
    id: "ai",
    title: "AI access",
    placeholder: ["Claude Code CLI", "Codex CLI", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"],
  },
];

function Row({ item }: { item: CheckItem }) {
  return (
    <li className="grid animate-fade-in grid-cols-[20px_200px_1fr] items-start gap-x-4 py-3.5">
      <StatusMark status={item.status} className="mt-px" />
      <span className="text-[14px] font-medium">{item.label}</span>
      <div className="min-w-0">
        <p className="text-[14px] leading-relaxed break-words text-ink-muted">{item.detail}</p>
        {item.fix && (
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-muted">
            Fix:
            <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-[12.5px] break-all text-ink select-all">
              {item.fix}
            </code>
            <CopyButton text={item.fix} what="Command copied" />
          </p>
        )}
      </div>
    </li>
  );
}

function PendingRow({ label }: { label: string }) {
  return (
    <li className="grid grid-cols-[20px_200px_1fr] items-center gap-x-4 py-3.5">
      <StatusMark status="pending" />
      <span className="text-[14px] font-medium text-ink-muted">{label}</span>
      <Skeleton className="h-2.5 w-40" />
    </li>
  );
}

export function SetupCheck({
  report,
  error,
  checking,
  onRecheck,
}: {
  report: SetupReport | null;
  error: string | null;
  checking: boolean;
  onRecheck: () => void;
}) {
  return (
    <section aria-labelledby="setup-heading">
      <div className="flex items-baseline justify-between border-b border-rule-strong pb-3">
        <h2 id="setup-heading" className="text-[18px] font-semibold">
          Setup check
        </h2>
        <div className="flex items-center gap-4">
          {report && !checking && (
            <span className="text-[13px] text-ink-faint">
              Checked {new Date(report.checkedAt).toLocaleTimeString()}
            </span>
          )}
          <Button onClick={onRecheck} busy={checking}>
            Check again
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-md bg-stop-soft px-4 py-3 text-[14px] text-stop">
          The setup check couldn't run: {error}
        </p>
      )}

      <div className="mt-2 grid gap-8 lg:grid-cols-2 lg:gap-12">
        {GROUPS.map((group) => {
          const items = report?.items.filter((i) => i.group === group.id) ?? [];
          return (
            <div key={group.id}>
              <h3 className="pt-5 pb-1 text-[13px] font-medium text-ink-muted">{group.title}</h3>
              <ul className="divide-y divide-rule" aria-busy={checking}>
                {checking && !report
                  ? group.placeholder.map((label) => <PendingRow key={label} label={label} />)
                  : items.map((item) => <Row key={item.id} item={item} />)}
              </ul>
            </div>
          );
        })}
      </div>

      <p className="mt-6 max-w-[70ch] text-[13px] leading-relaxed text-ink-muted">
        After editing <code className="font-mono">.env.local</code>, run{" "}
        <code className="font-mono">docker compose up -d</code>. A plain restart doesn't reload it.
      </p>
    </section>
  );
}
