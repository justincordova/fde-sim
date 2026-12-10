/** What `/api/setup/demo` returns. */
export interface DemoState {
  enabled: boolean;
  forcedByEnv: boolean;
}

/** Fired on `window` when the Settings switch changes demo mode, so the sidebar tag updates. */
export const DEMO_EVENT = "fde-sim:demo-change";
