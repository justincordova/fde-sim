import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SessionWorkspace } from "@/components/session/workspace";
import { loadScenarioSnapshot, SessionNotFound } from "@/lib/sessions/store";

type Props = { params: Promise<{ id: string }> };

/**
 * The scenario's title (a public field). Null only when the session doesn't exist; any other
 * read problem still opens the workspace, which shows the real error and a retry.
 */
const sessionTitle = cache(async (id: string): Promise<string | null> => {
  try {
    return (await loadScenarioSnapshot(id)).title;
  } catch (error) {
    const missing =
      error instanceof SessionNotFound || (error as NodeJS.ErrnoException).code === "ENOENT";
    return missing ? null : "Session";
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const title = await sessionTitle((await params).id);
  return { title: title ?? "Session" };
}

export default async function SessionPage({ params }: Props) {
  const { id } = await params;
  if ((await sessionTitle(id)) === null) notFound();
  return <SessionWorkspace id={id} />;
}
