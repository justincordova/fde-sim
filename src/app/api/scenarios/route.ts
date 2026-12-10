import { jsonRoute } from "@/lib/api/route";
import { ensureValidated, isGenerating, queueProgress } from "@/lib/scenarios/queue";
import {
  listScenarioIds,
  loadScenario,
  loadSeedManifest,
  scenarioStatus,
  toPublicScenario,
} from "@/lib/scenarios/store";

export const dynamic = "force-dynamic";

export const GET = jsonRoute(async () => {
  await ensureValidated();
  const manifest = await loadSeedManifest();
  const scenarios = await Promise.all(
    (await listScenarioIds()).map(async (id) => {
      const status = await scenarioStatus(id, manifest);
      const scenario = status.loadError ? null : toPublicScenario(id, await loadScenario(id));
      return {
        id,
        title: scenario?.title ?? id,
        domain: scenario?.domain ?? null,
        difficulty: scenario?.difficulty ?? null,
        track: scenario?.track ?? null,
        summary: scenario?.summary ?? null,
        persona: scenario?.persona ?? null,
        timers: scenario?.timers ?? null,
        status: {
          local: status.local,
          seed: status.seed,
          review: status.review,
          hash: status.hash,
          playable: status.playable && !isGenerating(id),
          generating: isGenerating(id),
          loadError: status.loadError,
          validation: status.validation
            ? {
                result: status.validation.result,
                mode: status.validation.mode,
                // A seed's errors quote its answer key, and seeds are meant to be played blind,
                // so the details stay in the terminal. Your own scenarios show them.
                errors:
                  status.seed !== "not-seed" && status.validation.errors.length > 0
                    ? [
                        `This scenario failed its checks. Run \`pnpm scenarios:validate ${id}\` to see why (the output shows its answers).`,
                      ]
                    : status.validation.errors,
                at: status.validation.at,
              }
            : null,
        },
      };
    })
  );
  return { scenarios, validation: queueProgress() };
});
