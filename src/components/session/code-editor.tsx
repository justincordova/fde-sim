"use client";

import Editor, { loader, type OnMount } from "@monaco-editor/react";
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/languages/definitions/python/register";
import { useEffect, useRef } from "react";
import { useResolvedTheme } from "@/components/shell/theme";

// Monaco is bundled locally; it never loads from a CDN.
if (typeof window !== "undefined") {
  (self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
    getWorker: () =>
      new Worker(new URL("monaco-editor/editor/editor.worker.js", import.meta.url), {
        type: "module",
      }),
  };
  loader.config({ monaco });
  // The working-papers palette: white sheet, faint gutter, ledger-green cursor and selection,
  // and thin scrollbars that only darken when used.
  monaco.editor.defineTheme("fde-paper", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: "8a919c", fontStyle: "italic" },
      { token: "string", foreground: "1f6b4e" },
      { token: "number", foreground: "9a5711" },
      { token: "keyword", foreground: "17202e", fontStyle: "bold" },
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#17202e",
      "editorLineNumber.foreground": "#b9beb4",
      "editorLineNumber.activeForeground": "#586171",
      "editor.lineHighlightBackground": "#f4f5f2",
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": "#1f6b4e2e",
      "editor.inactiveSelectionBackground": "#1f6b4e1a",
      "editorCursor.foreground": "#1f6b4e",
      "editorIndentGuide.background1": "#eceee9",
      "editorIndentGuide.activeBackground1": "#d9dcd5",
      "editorBracketMatch.background": "#e2eee7",
      "editorBracketMatch.border": "#00000000",
      "scrollbar.shadow": "#00000000",
      "scrollbarSlider.background": "#b9beb455",
      "scrollbarSlider.hoverBackground": "#8a919c88",
      "scrollbarSlider.activeBackground": "#586171aa",
      "editorWidget.background": "#ffffff",
      "editorWidget.border": "#d9dcd5",
      "editorSuggestWidget.selectedBackground": "#e2eee7",
      focusBorder: "#00000000",
    },
  });
  monaco.editor.defineTheme("fde-paper-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "6f7b89", fontStyle: "italic" },
      { token: "string", foreground: "62d39a" },
      { token: "number", foreground: "f0a94b" },
      { token: "keyword", foreground: "e6ebf1", fontStyle: "bold" },
    ],
    colors: {
      "editor.background": "#111821",
      "editor.foreground": "#e6ebf1",
      "editorLineNumber.foreground": "#3a4757",
      "editorLineNumber.activeForeground": "#9ba6b3",
      "editor.lineHighlightBackground": "#17202b",
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": "#3fbf7f33",
      "editor.inactiveSelectionBackground": "#3fbf7f1f",
      "editorCursor.foreground": "#3fbf7f",
      "editorIndentGuide.background1": "#1f2935",
      "editorIndentGuide.activeBackground1": "#2c3846",
      "editorBracketMatch.background": "#3fbf7f22",
      "editorBracketMatch.border": "#00000000",
      "scrollbar.shadow": "#00000000",
      "scrollbarSlider.background": "#2c384688",
      "scrollbarSlider.hoverBackground": "#3a4757aa",
      "scrollbarSlider.activeBackground": "#6f7b89aa",
      "editorWidget.background": "#17202b",
      "editorWidget.border": "#2c3846",
      "editorSuggestWidget.selectedBackground": "#3fbf7f22",
      focusBorder: "#00000000",
    },
  });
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
  const theme = useResolvedTheme();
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
      theme={theme === "dark" ? "fde-paper-dark" : "fde-paper"}
      loading={<div />}
      options={{
        readOnly,
        fontFamily: "var(--font-plex-mono), ui-monospace, monospace",
        fontSize: 13.5,
        lineHeight: 21,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        tabSize: 4,
        insertSpaces: true,
        // Half-width panes would otherwise clip the docstring and TODO comments.
        wordWrap: "on",
        wrappingIndent: "same",
        automaticLayout: true,
        renderLineHighlight: "line",
        padding: { top: 12, bottom: 12 },
        scrollbar: {
          verticalScrollbarSize: 8,
          horizontalScrollbarSize: 8,
          useShadows: false,
          alwaysConsumeMouseWheel: false,
        },
        overviewRulerLanes: 0,
        overviewRulerBorder: false,
        hideCursorInOverviewRuler: true,
        cursorBlinking: "smooth",
        smoothScrolling: true,
        fixedOverflowWidgets: true,
      }}
    />
  );
}
