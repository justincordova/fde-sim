import { ScenarioList } from "@/components/scenarios/scenario-list";

export default function PracticePage() {
  return (
    <main className="mx-auto max-w-[1180px] px-8 pt-12 pb-24">
      <h1 className="text-[28px] font-semibold tracking-tight">Practice</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-ink-muted">
        Each scenario is a client problem in two parts: work out what the client needs, then build
        the tool in Python. Only validated scenarios can be played.
      </p>
      <ScenarioList />
    </main>
  );
}
