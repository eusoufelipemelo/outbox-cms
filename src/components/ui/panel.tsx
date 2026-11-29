import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Superfície branca principal. Use `title` para seções de formulário/listas. */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("rounded-[var(--radius-panel)] border border-line bg-surface", className)}>
      {title ? (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold text-ink sm:text-[15.5px]">{title}</h2>
            {description ? <p className="mt-0.5 text-sm text-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn("p-4 sm:p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  back,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <div className="mb-6 lg:mb-8">
      {back ? <div className="mb-3 lg:mb-4">{back}</div> : null}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          {/* título grande do iOS: 34 pt em negrito */}
          <h1 className="display text-[34px] lg:text-[clamp(2rem,2.6vw,2.5rem)]">{title}</h1>
          {description ? <p className="mt-1.5 max-w-[60ch] text-[15px] text-muted lg:mt-2">{description}</p> : null}
        </div>
        {actions ? <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{actions}</div> : null}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-[var(--radius-panel)] border border-dashed border-line-strong bg-surface px-6 py-10">
      {icon ? <div className="text-brand">{icon}</div> : null}
      <div>
        <p className="text-[17px] font-semibold text-ink">{title}</p>
        {description ? <p className="mt-1 max-w-[52ch] text-sm text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}
