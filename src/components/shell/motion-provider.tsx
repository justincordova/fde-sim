"use client";

import { MotionConfig } from "motion/react";

/** Motion follows the system's reduced-motion setting: transforms off, fades kept. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
