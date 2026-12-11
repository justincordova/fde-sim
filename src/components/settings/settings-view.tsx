"use client";

import { useCallback, useEffect, useState } from "react";
import type { RoleConfig } from "@/lib/config/schema";
import type { SetupReport } from "@/lib/setup/check";
import { api } from "@/utils/api-client";
import { DemoMode } from "./demo-mode";
import { RoleModels } from "./role-models";
import { SetupCheck } from "./setup-check";

interface ConfigResponse {
  config: RoleConfig | null;
  autoConfigured: boolean;
}

export function SettingsView() {
  const [report, setReport] = useState<SetupReport | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  const runCheck = useCallback(async () => {
    setChecking(true);
    setReportError(null);
    try {
      setReport(await api<SetupReport>("/api/setup"));
    } catch (error) {
      setReportError((error as Error).message);
    } finally {
      setChecking(false);
    }
  }, []);

  const loadConfig = useCallback(async () => {
    setConfigError(null);
    try {
      setConfig(await api<ConfigResponse>("/api/config"));
    } catch (error) {
      setConfigError((error as Error).message);
    }
  }, []);

  useEffect(() => {
    void runCheck();
    void loadConfig();
  }, [runCheck, loadConfig]);

  return (
    <div className="mt-8 grid gap-10">
      <DemoMode onChanged={runCheck} />
      <SetupCheck report={report} error={reportError} checking={checking} onRecheck={runCheck} />
      <RoleModels
        response={config}
        error={configError}
        providers={report?.providers ?? null}
        onRetry={loadConfig}
        onSaved={(saved) => setConfig({ config: saved, autoConfigured: false })}
      />
    </div>
  );
}
