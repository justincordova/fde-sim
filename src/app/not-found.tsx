import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-[1180px] px-8 pt-24">
      <h1 className="text-[24px] font-semibold tracking-tight">Page not found</h1>
      <p className="mt-2 text-[15px] text-ink-muted">
        <Link href="/" className="text-ledger underline underline-offset-2">
          Back to Practice
        </Link>
      </p>
    </main>
  );
}
