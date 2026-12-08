import "server-only";
import { parseCsv } from "@/lib/csv";
import { readDataFiles } from "@/lib/scenarios/store";

export const SAMPLE_ROWS = 5;

function csvLine(values: string[]): string {
  return values.map((v) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)).join(",");
}

/** File schemas, row counts and the first 5 rows of each file. Never hidden facts or answers. */
export async function describeData(scenarioId: string): Promise<string> {
  const files = await readDataFiles(scenarioId);
  return files
    .map(({ name, content }) => {
      const parsed = parseCsv(content);
      const sample = [parsed.header, ...parsed.rows.slice(0, SAMPLE_ROWS)].map(csvLine).join("\n");
      const key = name.replace(/\.csv$/, "");
      return `File data/${name} (dfs["${key}"]): ${parsed.rows.length} rows, columns: ${parsed.header.join(", ")}\nFirst ${SAMPLE_ROWS} rows:\n${sample}`;
    })
    .join("\n\n");
}
