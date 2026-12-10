export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { privatizeDataDir } = await import("@/lib/fs/data-dir");
  await privatizeDataDir();
}
