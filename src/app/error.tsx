"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

// biome-ignore lint/suspicious/noShadowRestrictedNames: Next.js requires this export name
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Client component: it can't use the server-side logger.
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto max-w-[1180px] px-8 pt-24">
      <h1 className="text-[24px] font-semibold tracking-[-0.015em]">Something went wrong</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] text-ink-muted">
        Your saved work is safe. Try again, and if it keeps happening, check the terminal running
        fde-sim.
      </p>
      {error.message && (
        <pre className="mt-4 max-w-[80ch] overflow-auto rounded-md border border-rule bg-sheet px-4 py-3 font-mono text-[12.5px] whitespace-pre-wrap text-ink-muted">
          {error.message}
        </pre>
      )}
      <Button className="mt-6" onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
