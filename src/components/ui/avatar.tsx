import { cn } from "@/utils/cn";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

/** A persona's initials on a tinted disc. The tint is picked from the name, so it's stable. */
export function Avatar({
  name,
  size = 32,
  className,
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  const hues = [152, 205, 28, 265, 340, 180];
  const hue = hues[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % hues.length];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-[-0.02em] ring-1 ring-inset",
        className
      )}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        // Colors come from [data-avatar] in globals.css, per theme.
        ["--avatar-hue" as string]: hue,
      }}
      data-avatar=""
    >
      {initials(name)}
    </span>
  );
}
