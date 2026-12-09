import type { Metadata } from "next";
import { HistoryList } from "@/components/history/history-list";

export const metadata: Metadata = { title: "History" };

export default function HistoryPage() {
  return (
    <main className="mx-auto max-w-[1180px] px-8 pt-12 pb-24">
      <h1 className="text-[28px] font-semibold tracking-tight">History</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-ink-muted">
        Every session and its latest grade. Incomplete grades and abandoned sessions are left out of
        the progress chart.
      </p>
      <HistoryList />
    </main>
  );
}
