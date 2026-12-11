import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-[1180px] px-8 pt-24">
      <p className="text-[14px] text-ink-muted tabular-nums">Error 404</p>
      <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.015em]">Page not found</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] text-ink-muted">
        This page doesn't exist, or the session or scenario it pointed to was removed.
      </p>
      <Link href="/" className={buttonClass("secondary", "mt-6")}>
        Back to Home
      </Link>
    </main>
  );
}
