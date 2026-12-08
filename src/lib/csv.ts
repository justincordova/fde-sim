// CSV parsing under the shared read convention: every value stays a string exactly as
// written ("N/A", "null" and leading zeros are kept), and fully blank lines are skipped,
// matching pandas' read_csv(dtype=str, keep_default_na=False).

export interface ParsedCsv {
  header: string[];
  rows: string[][];
}

export class CsvError extends Error {}

export function parseCsv(text: string): ParsedCsv {
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;
  let fieldStarted = false;
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  const endRecord = () => {
    record.push(field);
    if (!(record.length === 1 && record[0] === "" && !fieldStarted)) records.push(record);
    record = [];
    field = "";
    fieldStarted = false;
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === ",") {
      record.push(field);
      field = "";
      fieldStarted = true;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      endRecord();
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (inQuotes) throw new CsvError("unterminated quoted field");
  if (field !== "" || record.length > 0 || fieldStarted) endRecord();

  const [header, ...rows] = records;
  if (!header) return { header: [], rows: [] };
  return {
    header,
    rows: rows.map((r) =>
      r.length < header.length ? [...r, ...Array(header.length - r.length).fill("")] : r
    ),
  };
}

/** Blank means empty or whitespace-only, everywhere in fde-sim. */
export function isBlank(value: string): boolean {
  return value.trim() === "";
}

const DECIMAL = /^-?\d*\.(\d+)$/;

/**
 * Strict-mode cell comparison: equal strings, or two numbers written with a decimal point
 * that differ by at most one unit in the last decimal place written.
 */
export function cellsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const ma = DECIMAL.exec(a);
  const mb = DECIMAL.exec(b);
  if (!ma || !mb) return false;
  const places = Math.max((ma[1] as string).length, (mb[1] as string).length);
  const unit = 10 ** -places;
  return Math.abs(Number(a) - Number(b)) <= unit * (1 + 1e-9);
}

/** Compares two CSVs value by value under the shared read convention. Returns problems, if any. */
export function compareCsvValues(
  expected: string,
  actual: string,
  label: string,
  maxProblems = 5
): string[] {
  const e = parseCsv(expected);
  const a = parseCsv(actual);
  const problems: string[] = [];
  if (e.header.join(",") !== a.header.join(",")) {
    return [`${label}: columns differ (${e.header.join(", ")} vs ${a.header.join(", ")})`];
  }
  if (e.rows.length !== a.rows.length) {
    return [`${label}: ${e.rows.length} rows expected, ${a.rows.length} generated`];
  }
  for (let r = 0; r < e.rows.length && problems.length < maxProblems; r++) {
    const er = e.rows[r] as string[];
    const ar = a.rows[r] as string[];
    for (let c = 0; c < e.header.length; c++) {
      if (!cellsMatch(er[c] ?? "", ar[c] ?? "")) {
        problems.push(
          `${label} row ${r + 2}, ${e.header[c]}: ${JSON.stringify(er[c])} vs ${JSON.stringify(ar[c])}`
        );
        if (problems.length >= maxProblems) break;
      }
    }
  }
  return problems;
}
