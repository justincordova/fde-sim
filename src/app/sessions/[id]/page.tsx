import type { Metadata } from "next";
import { SessionWorkspace } from "@/components/session/workspace";

export const metadata: Metadata = { title: "Session" };

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SessionWorkspace id={id} />;
}
