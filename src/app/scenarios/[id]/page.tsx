import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { StartSession } from "@/components/scenarios/start-session";
import { listScenarioIds, loadScenario } from "@/lib/scenarios/store";

type Props = { params: Promise<{ id: string }> };

/** The scenario's title (a public field), or null when there's no such scenario. */
const scenarioTitle = cache(async (id: string): Promise<string | null> => {
  if (!(await listScenarioIds()).includes(id)) return null;
  // A scenario that exists but doesn't load still gets the page, which explains the problem.
  return loadScenario(id)
    .then((s) => s.title)
    .catch(() => "Start a session");
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const title = await scenarioTitle((await params).id);
  return { title: title ?? "Start a session" };
}

export default async function StartPage({ params }: Props) {
  const { id } = await params;
  if ((await scenarioTitle(id)) === null) notFound();
  return <StartSession scenarioId={id} />;
}
