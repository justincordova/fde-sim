"use client";

import { useEffect, useState } from "react";
import { SERVER_RESTARTED_EVENT } from "@/constants/security";

export function ServerRestartBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const show = () => setVisible(true);
    window.addEventListener(SERVER_RESTARTED_EVENT, show);
    return () => window.removeEventListener(SERVER_RESTARTED_EVENT, show);
  }, []);

  if (!visible) return null;
  return (
    <div role="alert" className="animate-fade-in border-b border-flag/30 bg-flag-soft">
      <div className="mx-auto flex max-w-[1180px] items-center justify-between gap-6 px-8 py-2.5 text-[14px]">
        <p>
          The server restarted. Your unsaved edits are kept in this browser. Reload to continue.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-md border border-flag/40 bg-sheet px-3 py-1 font-medium text-flag hover:border-flag"
        >
          Reload
        </button>
      </div>
    </div>
  );
}
