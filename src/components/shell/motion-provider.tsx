"use client";

import { MotionConfig } from "motion/react";
import { useEffect } from "react";
import { installDisclosureMotion } from "./disclosure-motion";

/** Motion follows the system's reduced-motion setting: transforms off, fades kept. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => installDisclosureMotion(), []);
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
