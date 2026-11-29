import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const control =
  "w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-[15px] text-text placeholder:text-faint transition-colors duration-150 hover:border-line-hover focus:border-ink focus:outline-none focus:ring-2 focus:ring-brand/25 disabled:bg-sunken disabled:text-muted aria-[invalid=true]:border-danger";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...props },
  ref,
) {
  return <input ref={ref} className={cn(control, "h-11 lg:h-10", className)} {...props} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, rows = 4, ...props },
  ref,
) {
  return <textarea ref={ref} rows={rows} className={cn(control, "py-2.5 leading-relaxed", className)} {...props} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...props },
  ref,
) {
  return (
    <select ref={ref} className={cn(control, "h-11 cursor-pointer pr-8 lg:h-10", className)} {...props}>
      {children}
    </select>
  );
});

export function Label({ htmlFor, children, className }: { htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <label htmlFor={htmlFor} className={cn("block text-sm font-medium text-ink", className)}>
      {children}
    </label>
  );
}

/** Rótulo + controle + ajuda/erro, empilhados. */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[13px] text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

/** Campo com um prefixo fixo à esquerda (ex.: "https://www."), que acompanha a largura real do texto. */
export const PrefixInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { prefix: string }>(function PrefixInput(
  { prefix, className, ...props },
  ref,
) {
  return (
    <div
      className={cn(
        "flex h-11 w-full items-center rounded-[var(--radius-control)] lg:h-10 border border-line-strong bg-surface transition-colors duration-150 hover:border-line-hover focus-within:border-ink focus-within:ring-2 focus-within:ring-brand/25 has-[input[aria-invalid=true]]:border-danger",
        className,
      )}
    >
      <span aria-hidden className="shrink-0 pl-3 text-[15px] text-muted select-none">
        {prefix}
      </span>
      <input
        ref={ref}
        className="h-full min-w-0 flex-1 bg-transparent pr-3 text-[15px] text-text placeholder:text-faint focus:outline-none"
        {...props}
      />
    </div>
  );
});
