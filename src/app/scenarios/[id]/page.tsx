import type { Metadata } from "next";
import { StartSession } from "@/components/scenarios/start-session";

export const metadata: Metadata = { title: "Start a session" };

export default async function StartPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StartSession scenarioId={id} />;
}
