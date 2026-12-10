"use client";

import { type ReactNode, useState } from "react";
import { Button } from "./button";
import { Dialog } from "./dialog";

export interface ConfirmOptions {
  title: ReactNode;
  /** What will happen, in a sentence or two. */
  description?: ReactNode;
  /** Extra detail under the description, e.g. a list of what's about to start. */
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` for actions that throw work away. */
  tone?: "primary" | "danger";
}

/**
 * Asks before an action that can't be undone or that starts a clock. The confirm button shows a
 * spinner while the action runs; on failure the dialog stays open with the error, on success it
 * closes. Built on `Dialog`, so it animates in and out and keeps focus inside.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = "Cancel",
  tone = "primary",
}: ConfirmOptions & {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} title={title} description={description}>
      {children && <div className="text-[13.5px] leading-relaxed">{children}</div>}
      {error && (
        <p
          role="alert"
          className="mt-3 animate-fade-in rounded-lg bg-stop-soft px-3 py-2 text-[13px] text-stop"
        >
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" onClick={close} disabled={busy}>
          {cancelLabel}
        </Button>
        <Button
          variant={tone === "danger" ? "danger" : "primary"}
          onClick={() => void confirm()}
          busy={busy}
        >
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}

/** A button that opens a `ConfirmDialog` before running `onConfirm`. */
export function ConfirmButton({
  label,
  variant = "secondary",
  onConfirm,
  className,
  disabled,
  ...options
}: ConfirmOptions & {
  label: ReactNode;
  variant?: "primary" | "secondary" | "quiet" | "danger";
  onConfirm: () => Promise<void> | void;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant={variant}
        className={className}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <ConfirmDialog
        {...options}
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={onConfirm}
      />
    </>
  );
}
