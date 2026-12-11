import { cn } from "@/utils/cn";

/** The top of a page: title, a sentence on what it's for, and optional actions on the right. */
export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumb?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-6", className)}>
      <div className="min-w-0">
        {breadcrumb && <div className="mb-2 text-[13px] text-ink-faint">{breadcrumb}</div>}
        <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.03em] text-balance">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-[64ch] text-[14.5px] leading-relaxed text-pretty text-ink-muted">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

/**
 * A titled ledger section: a heading on a strong rule, then its rows. It sits on the page, so it
 * has no box or shadow; boxes and shadows are for things that float (dialogs, menus, toasts).
 */
export function Card({
  title,
  description,
  actions,
  className,
  bodyClassName,
  children,
  id,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("border-t border-rule-strong", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-4 py-3">
          <div className="min-w-0">
            {title && (
              <h2 id={id} className="text-[15px] font-semibold tracking-[-0.015em]">
                {title}
              </h2>
            )}
            {description && <p className="mt-0.5 text-[13px] text-ink-muted">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("pb-4", bodyClassName)}>{children}</div>
    </section>
  );
}
