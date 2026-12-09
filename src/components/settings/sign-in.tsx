"use client";

import { ArrowUpRight, Check } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Dialog } from "@/components/ui/dialog";
import { Shimmer } from "@/components/ui/shimmer";
import { toast } from "@/components/ui/toast";
import type { LoginJob, LoginProvider } from "@/lib/setup/login";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";

const NAMES: Record<LoginProvider, { product: string; company: string }> = {
  claude: { product: "Claude", company: "Anthropic" },
  codex: { product: "ChatGPT", company: "OpenAI" },
};

const POLL_MS = 1500;
const terminal = (job: LoginJob | null) =>
  job !== null && ["done", "failed", "cancelled"].includes(job.state);

function Step({
  n,
  done,
  title,
  children,
}: {
  n: number;
  done: boolean;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] transition-colors",
          done ? "border-ledger bg-ledger text-on-accent" : "border-rule-strong text-ink-muted"
        )}
      >
        {done ? <Check className="size-3" strokeWidth={3} /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium">{title}</p>
        {children && <div className="mt-2">{children}</div>}
      </div>
    </li>
  );
}

/**
 * Signs the Claude or Codex CLI in from the browser. The CLI runs the provider's own OAuth: this
 * shows its link (and Codex's one-time code), and for Claude takes back the code Anthropic shows.
 */
export function SignInDialog({
  provider,
  onClose,
  onSignedIn,
}: {
  provider: LoginProvider | null;
  onClose: () => void;
  onSignedIn: () => void;
}) {
  const [job, setJob] = useState<LoginJob | null>(null);
  const [opened, setOpened] = useState(false);
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const announced = useRef<string | null>(null);
  const names = NAMES[provider ?? "claude"];

  const start = useCallback(async (which: LoginProvider) => {
    setJob(null);
    setOpened(false);
    setCode("");
    setError(null);
    try {
      setJob(
        (
          await api<{ job: LoginJob }>("/api/setup/login", {
            method: "POST",
            body: { action: "start", provider: which },
          })
        ).job
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    if (provider) void start(provider);
  }, [provider, start]);

  const jobId = job?.id;
  const finished = terminal(job);
  useEffect(() => {
    if (!jobId || finished) return;
    const timer = setInterval(() => {
      api<{ job: LoginJob | null }>("/api/setup/login")
        .then((r) => r.job?.id === jobId && setJob(r.job))
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [jobId, finished]);

  useEffect(() => {
    if (job?.state !== "done" || announced.current === job.id) return;
    announced.current = job.id;
    toast.success(`Signed in to ${names.product}`, {
      description: "Use Test on a role to confirm it answers.",
    });
    onSignedIn();
  }, [job, names.product, onSignedIn]);

  const close = () => {
    if (job && !terminal(job)) {
      void api("/api/setup/login", { method: "POST", body: { action: "cancel" } }).catch(
        () => undefined
      );
    }
    onClose();
  };

  const submit = async () => {
    setSending(true);
    setError(null);
    try {
      setJob(
        (
          await api<{ job: LoginJob }>("/api/setup/login", {
            method: "POST",
            body: { action: "code", code },
          })
        ).job
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const state = job?.state ?? "starting";
  const linkReady = job?.url != null;

  return (
    <Dialog
      open={provider !== null}
      onClose={close}
      title={`Sign in with ${names.product}`}
      description={
        provider === "claude"
          ? "Uses your Claude Pro or Max subscription. The Claude CLI creates a long-lived token, kept on this machine for the CLI only."
          : "Uses your ChatGPT subscription. The Codex CLI saves the login on this machine."
      }
    >
      {state === "done" ? (
        <div className="flex animate-rise-in flex-col items-center py-4 text-center">
          <span className="flex size-11 items-center justify-center rounded-full bg-ledger-soft text-ledger">
            <Check className="size-5" strokeWidth={2.4} />
          </span>
          <p className="mt-3 text-[15px] font-medium">You're signed in</p>
          <p className="mt-1 text-[13px] text-ink-muted">
            The setup check updates now. Test a role to confirm it answers.
          </p>
          <Button variant="primary" className="mt-5" onClick={onClose}>
            Done
          </Button>
        </div>
      ) : state === "failed" || state === "cancelled" ? (
        <div className="animate-fade-in">
          <p className="rounded-lg border border-stop/25 bg-stop-soft px-3.5 py-2.5 text-[13px] break-words text-stop">
            {job?.error ?? "Sign-in stopped."}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="quiet" onClick={onClose}>
              Close
            </Button>
            <Button variant="primary" onClick={() => provider && void start(provider)}>
              Try again
            </Button>
          </div>
        </div>
      ) : (
        <ol className="grid gap-5">
          <Step n={1} done={opened} title={`Open ${names.company}'s sign-in page`}>
            {linkReady ? (
              <a
                href={job?.url ?? "#"}
                target="_blank"
                rel="noreferrer"
                onClick={() => setOpened(true)}
                className={buttonClass(opened ? "secondary" : "primary")}
              >
                {opened ? "Open it again" : `Continue to ${names.company}`}
                <ArrowUpRight className="size-3.5" strokeWidth={2.2} />
              </a>
            ) : (
              <Shimmer>Starting the {provider === "claude" ? "Claude" : "Codex"} CLI…</Shimmer>
            )}
          </Step>

          {provider === "codex" ? (
            <Step n={2} done={false} title="Enter this code there">
              {job?.userCode ? (
                <div className="flex items-center gap-3">
                  <span className="rounded-lg border border-rule bg-sheet-2 px-3.5 py-2 font-mono text-[20px] font-medium tracking-[0.12em] select-all">
                    {job.userCode}
                  </span>
                  <CopyButton text={job.userCode} what="Code copied" />
                </div>
              ) : (
                <span className="text-[13px] text-ink-faint">The code appears here.</span>
              )}
              {opened && <Shimmer className="mt-3 block">Waiting for you to approve it…</Shimmer>}
            </Step>
          ) : (
            <Step n={2} done={state === "verifying"} title="Paste the code it gives you">
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (code.trim()) void submit();
                }}
              >
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Paste the code"
                  spellCheck={false}
                  autoComplete="off"
                  disabled={!linkReady || state === "verifying"}
                  aria-label="Code from Anthropic"
                  className="field h-8 min-w-0 flex-1 px-2.5 font-mono text-[12.5px]"
                />
                <Button
                  type="submit"
                  variant="primary"
                  busy={sending || state === "verifying"}
                  disabled={!code.trim() || !linkReady}
                >
                  Sign in
                </Button>
              </form>
              {state === "verifying" && (
                <Shimmer className="mt-3 block">Checking the code with Anthropic…</Shimmer>
              )}
            </Step>
          )}
          {error && (
            <p role="alert" className="text-[13px] text-stop">
              {error}
            </p>
          )}
        </ol>
      )}
    </Dialog>
  );
}
