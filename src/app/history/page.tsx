import type { Metadata } from "next";
import { HistoryList } from "@/components/history/history-list";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "History" };

export default function HistoryPage() {
  return (
    <main className="mx-auto max-w-[1120px] px-8 pt-10 pb-24">
      <PageHeader
        title="History"
        description="Every session and its latest grade. Incomplete grades and abandoned sessions are left out of the chart."
      />
      <HistoryList />
    </main>
  );
}
