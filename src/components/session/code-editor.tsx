"use client";

import Editor, { loader, type OnMount } from "@monaco-editor/react";
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/languages/definitions/python/register";
import { useEffect, useRef } from "react";

// Monaco is bundled locally; it never loads from a CDN.
if (typeof window !== "undefined") {
  (self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
    getWorker: () =>
      new Worker(new URL("monaco-editor/editor/editor.worker.js", import.meta.url), {
        type: "module",
      }),
  };
  loader.config({ monaco });
}

export interface EditorHandle {
  insertAtCursor: (text: string) => void;
  replaceAll: (text: string) => void;
}

export function CodeEditor({
  value,
  readOnly,
  onChange,
  onRun,
  onPaste,
  onReady,
}: {
  value: string;
  readOnly: boolean;
  onChange: (value: string) => void;
  onRun: () => void;
  onPaste: (length: number) => void;
  onReady: (handle: EditorHandle) => void;
}) {
  const runRef = useRef(onRun);
  const pasteRef = useRef(onPaste);
  useEffect(() => {
    runRef.current = onRun;
    pasteRef.current = onPaste;
  }, [onRun, onPaste]);

  const mount: OnMount = (editor, m) => {
    editor.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.Enter, () => runRef.current());
    editor.onDidPaste((e) => {
      const text = editor.getModel()?.getValueInRange(e.range) ?? "";
      pasteRef.current(text.length);
    });
    onReady({
      insertAtCursor: (text) => {
        const selection = editor.getSelection();
        if (!selection) return;
        editor.executeEdits("coach", [{ range: selection, text, forceMoveMarkers: true }]);
        editor.focus();
      },
      replaceAll: (text) => {
        const model = editor.getModel();
        if (!model) return;
        editor.executeEdits("coach", [{ range: model.getFullModelRange(), text }]);
        editor.focus();
      },
    });
  };

  return (
    <Editor
      language="python"
      value={value}
      onChange={(v) => onChange(v ?? "")}
      onMount={mount}
      theme="vs"
      loading={<p className="p-4 text-[13px] text-ink-faint">Loading editor…</p>}
      options={{
        readOnly,
        fontFamily: "var(--font-plex-mono), ui-monospace, monospace",
        fontSize: 13.5,
        lineHeight: 21,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        tabSize: 4,
        insertSpaces: true,
        automaticLayout: true,
        renderLineHighlight: "line",
        padding: { top: 12 },
      }}
    />
  );
}
