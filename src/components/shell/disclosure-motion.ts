/**
 * Animates every `<details class="disclosure">` open and closed with WAAPI, so it works in every
 * browser (the CSS-only `::details-content` way isn't in Safari). Keyboard toggles stay instant,
 * and reduced motion keeps only a short fade.
 */

const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const OPEN_MS = 280;
const CLOSE_MS = 200;

const running = new WeakMap<HTMLDetailsElement, Animation>();

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function body(details: HTMLDetailsElement): HTMLElement[] {
  return Array.from(details.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.tagName !== "SUMMARY"
  );
}

function clear(details: HTMLDetailsElement) {
  running.get(details)?.cancel();
  running.delete(details);
  details.style.removeProperty("overflow");
  delete details.dataset.closing;
}

function toggle(details: HTMLDetailsElement) {
  const from = details.getBoundingClientRect().height;
  // Mid-close it's still open: a click then means "open again".
  const opening = !details.open || details.dataset.closing !== undefined;
  clear(details);

  // Measure both heights synchronously; nothing paints in between.
  details.open = true;
  const openHeight = details.getBoundingClientRect().height;
  details.open = false;
  const closedHeight = details.getBoundingClientRect().height;
  details.open = true;

  const to = opening ? openHeight : closedHeight;
  const reduce = reducedMotion();
  details.style.overflow = "clip";
  if (!opening) details.dataset.closing = "";

  const children = body(details);
  if (opening) {
    for (const el of children) {
      el.animate(
        reduce
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: "translateY(-6px)" },
              { opacity: 1, transform: "none" },
            ],
        { duration: reduce ? 160 : OPEN_MS, easing: EASE_OUT }
      );
    }
  } else {
    for (const el of children) {
      el.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: CLOSE_MS * 0.7,
        easing: EASE_OUT,
        fill: "forwards",
      }).onfinish = (e) => (e.target as Animation).cancel();
    }
  }

  const animation = details.animate(
    { height: [`${from}px`, `${to}px`] },
    { duration: reduce ? 0 : opening ? OPEN_MS : CLOSE_MS, easing: EASE_OUT }
  );
  running.set(details, animation);
  animation.onfinish = () => {
    if (!opening) details.open = false;
    clear(details);
  };
}

export function installDisclosureMotion(): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.detail === 0) return;
    const summary = (e.target as Element | null)?.closest("summary");
    const details = summary?.parentElement;
    if (!(details instanceof HTMLDetailsElement) || !details.classList.contains("disclosure")) {
      return;
    }
    if ((e.target as Element).closest("a, button, input, textarea, select") !== null) return;
    e.preventDefault();
    toggle(details);
  };
  document.addEventListener("click", onClick);
  return () => document.removeEventListener("click", onClick);
}
