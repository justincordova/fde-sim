import { jsonRoute } from "@/lib/api/route";
import { workspaceFiles } from "@/lib/sessions/part2";

export const dynamic = "force-dynamic";

/** The Part 2 files: server.py (its text is the serverPy deliverable), tests/sample.json and data/*.csv. */
export const GET = jsonRoute<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const { id } = await params;
  return { files: await workspaceFiles(id) };
});
