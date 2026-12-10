import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SessionWorkspace } from "@/components/session/workspace";
import { loadScenarioSnapshot } from "@/lib/sessions/store";

type Props = { params: Promise<{ id: string }> };

/** The scenario's title (a public field), or null when there's no such session. */
async function sessionTitle(id: string): Promise<string | null> {
  try {
    return (await loadScenarioSnapshot(id)).title;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const title = await sessionTitle((await params).id);
  return { title: title ?? "Session" };
}

export default async function SessionPage({ params }: Props) {
  const { id } = await params;
  if ((await sessionTitle(id)) === null) notFound();
  return <SessionWorkspace id={id} />;
}
