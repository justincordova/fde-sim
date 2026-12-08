import Link from "next/link";

export default function PracticePage() {
  return (
    <main className="mx-auto max-w-[1180px] px-8 pt-12 pb-24">
      <h1 className="text-[28px] font-semibold tracking-tight">Practice</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-ink-muted">
        Scenarios will be listed here. Until then, make sure your setup works in{" "}
        <Link href="/settings" className="text-ledger underline underline-offset-2">
          Settings
        </Link>
        .
      </p>
    </main>
  );
}
