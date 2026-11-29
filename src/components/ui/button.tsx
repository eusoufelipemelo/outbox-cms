import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "publish" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg" | "icon";

const variants: Record<Variant, string> = {
  // preto: ação principal comum (salvar, criar)
  primary: "bg-ink text-on-ink hover:bg-ink-hover",
  // laranja com texto preto (6,3:1): exclusivo para publicar
  // texto sempre preto: o laranja é o mesmo nos dois temas (6,3:1 de contraste)
  publish: "bg-brand text-black hover:bg-brand-hover font-semibold",
  // cinza preenchido (botão "gray" do iOS); com borda fina para não sumir sobre áreas cinza
  secondary: "bg-sunken text-ink ring-1 ring-inset ring-line hover:bg-line-strong/60",
  ghost: "text-muted hover:text-ink hover:bg-sunken",
  danger: "bg-surface text-danger border border-line-strong hover:border-danger hover:bg-danger-soft",
};

const sizes: Record<Size, string> = {
  sm: "h-9 px-3.5 text-[14px] gap-1.5 lg:h-8 lg:text-[13px]",
  md: "h-11 px-5 text-[15px] gap-2 lg:h-10 lg:px-4 lg:text-sm",
  lg: "h-12 px-6 text-[16px] gap-2",
  icon: "h-11 w-11 justify-center lg:h-10 lg:w-10",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "primary", size = "md", loading, disabled, children, type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center rounded-full font-medium whitespace-nowrap transition-[color,background-color,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
});

/** Mesmo visual do Button para <Link>. */
export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(
    "inline-flex shrink-0 cursor-pointer items-center rounded-full font-medium whitespace-nowrap transition-[color,background-color,transform] duration-150 active:scale-[0.97]",
    variants[variant],
    sizes[size],
    className,
  );
}
