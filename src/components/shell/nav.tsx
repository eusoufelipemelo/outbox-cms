"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Camera, ChevronRight, Ellipsis, FileText, LayoutGrid, LogOut, Plus, Search, Users, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "./theme-toggle";
import { CommandPalette, openSearch, SearchTrigger, type PaletteClient } from "./command-palette";
import { isActive, NAV_GROUPS, type NavItem } from "./nav-items";

export type NavUser = { name: string; email: string; role: "admin" | "editor" | "writer"; avatarUrl: string | null; jobTitle: string | null };

type Counts = { pendingCount: number; changeCount: number; clientCount: number };
type ShellProps = { user: NavUser; pendingCount?: number; changeCount?: number; clientCount?: number; signOut: () => Promise<void>; clients?: PaletteClient[] };

/** Abas fixas do celular; o resto do CMS fica em "Mais". */
const TABS: { href: string; label: string; icon: LucideIcon; exact?: boolean }[] = [
  { href: "/", label: "Painel", icon: LayoutGrid, exact: true },
  { href: "/clientes", label: "Clientes", icon: Users },
  { href: "/artigos", label: "Artigos", icon: FileText },
  { href: "/instagram", label: "Instagram", icon: Camera },
];

/** Cor do ícone de cada tela na folha "Mais" (como nos Ajustes do iPhone). */
const TILE: Record<string, string> = {
  "/servicos": "#5856d6",
  "/mapa": "#34c759",
  "/pautas": "#ffb800",
  "/agenda": "#ff3b30",
  "/automacao": "#af52de",
  "/midia": "#ff2d55",
  "/google-empresas": "#1a73e8",
  "/google-empresas/otimizacao": "#30b0c7",
  "/linkedin": "#0a66c2",
  "/diagnosticos": "#ff9500",
  "/prospeccao": "#ff2d55",
  "/integracoes": "#8e8e93",
  "/area-do-cliente": "#34c759",
  "/equipe": "#007aff",
  "/painel": "#636366",
};

function badgeFor(href: string, c: Counts) {
  return href === "/equipe" ? c.pendingCount : href === "/" ? c.changeCount : href === "/area-do-cliente" ? c.clientCount : 0;
}

function badgeLabel(href: string, n: number) {
  if (href === "/") return n === 1 ? " pedido de ajuste de cliente" : " pedidos de ajuste de clientes";
  if (href === "/area-do-cliente") return n === 1 ? " pendência de cliente (acesso ou PIX)" : " pendências de clientes (acesso ou PIX)";
  return n === 1 ? " conta aguardando aprovação" : " contas aguardando aprovação";
}

function Count({ n, href }: { n: number; href: string }) {
  if (!n) return null;
  return (
    <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ff3b30] px-1.5 text-[12px] font-semibold text-white tabular-nums">
      {n}
      <span className="sr-only">{badgeLabel(href, n)}</span>
    </span>
  );
}

function Avatar({ user, size = 32 }: { user: NavUser; size?: number }) {
  return user.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- foto do perfil (R2 ou Google)
    <img src={user.avatarUrl} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />
  ) : (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-semibold text-on-ink uppercase"
    >
      {user.name.slice(0, 1)}
    </span>
  );
}

function Logo({ width }: { width: number }) {
  return (
    <>
      <Image src="/brand/logo-horizontal.svg" alt="OutBox" width={width} height={Math.round(width / 4)} priority className="dark:hidden" />
      <Image src="/brand/logo-horizontal-branco.svg" alt="OutBox" width={width} height={Math.round(width / 4)} priority className="hidden dark:block" />
    </>
  );
}

/* ───────────── computador: barra lateral de vidro flutuante ───────────── */

function Sidebar({ user, counts, signOut }: { user: NavUser; counts: Counts; signOut: () => Promise<void> }) {
  const pathname = usePathname();
  const groups = NAV_GROUPS.filter((g) => !g.adminOnly || user.role === "admin");
  return (
    <aside className="glass fixed top-3 bottom-3 left-3 z-30 hidden w-[256px] flex-col rounded-[26px] lg:flex print:hidden">
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <Link href="/" aria-label="OutBox CMS, ir para o painel" className="inline-flex items-end gap-2">
          <Logo width={112} />
          <span className="mb-[1px] text-[12px] font-semibold text-brand-ink">CMS</span>
        </Link>
        <Link
          href="/artigos/novo"
          aria-label="Novo artigo"
          title="Novo artigo"
          className="inline-flex size-8 items-center justify-center rounded-full bg-ink text-on-ink transition-transform hover:scale-105 active:scale-95"
        >
          <Plus className="size-4" strokeWidth={2.4} aria-hidden />
        </Link>
      </div>
      <div className="px-3">
        <SearchTrigger />
      </div>
      <nav aria-label="Principal" className="flex-1 overflow-y-auto px-3 pb-3">
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.label ?? "inicio"}>
              {g.label ? <p className="px-3 pb-1 text-[12.5px] font-semibold text-faint">{g.label}</p> : null}
              <ul className="space-y-px">
                {g.items.map((item) => {
                  const active = isActive(pathname, item);
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        title={item.hint}
                        className={cn(
                          "flex h-9 items-center gap-3 rounded-[12px] px-3 text-[14.5px] transition-colors duration-150",
                          active ? "bg-[var(--glass-pill)] font-semibold text-ink" : "text-text hover:bg-[var(--glass-pill)]",
                        )}
                      >
                        <Icon className={cn("size-[18px] shrink-0", active ? "text-brand" : "text-muted")} strokeWidth={active ? 2.3 : 1.9} aria-hidden />
                        {item.label}
                        <Count n={badgeFor(item.href, counts)} href={item.href} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </nav>
      <div className="border-t border-[var(--glass-edge)] p-3">
        <ThemeToggle className="mb-2" />
        <div className="flex items-center gap-1">
          <Link href="/perfil" title="Meu perfil" className="flex min-w-0 flex-1 items-center gap-3 rounded-[14px] px-2 py-2 transition-colors hover:bg-[var(--glass-pill)]">
            <Avatar user={user} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold text-ink">{user.name}</span>
              <span className="block truncate text-[12.5px] text-muted">{user.jobTitle || user.email}</span>
            </span>
          </Link>
          <form action={signOut}>
            <button
              type="submit"
              aria-label="Sair"
              title="Sair"
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-[var(--glass-pill)] hover:text-ink"
            >
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}

/* ───────────── celular: barra superior, abas flutuantes e folha "Mais" ───────────── */

function TopBar({ user }: { user: NavUser }) {
  return (
    <header className="pt-safe sticky top-0 z-30 border-b border-line bg-[color-mix(in_srgb,var(--color-paper)_78%,transparent)] backdrop-blur-xl backdrop-saturate-150 lg:hidden print:hidden">
      <div className="flex h-12 items-center justify-between px-4">
        <Link href="/" aria-label="OutBox CMS, ir para o painel" className="inline-flex items-end">
          <Logo width={96} />
        </Link>
        <div className="flex items-center gap-2">
          <Link href="/artigos/novo" aria-label="Novo artigo" className="glass inline-flex size-9 items-center justify-center rounded-full text-ink active:scale-95">
            <Plus className="size-[18px]" strokeWidth={2.4} aria-hidden />
          </Link>
          <Link href="/perfil" aria-label="Meu perfil" className="rounded-full active:opacity-70">
            <Avatar user={user} size={34} />
          </Link>
        </div>
      </div>
    </header>
  );
}

function Dot({ n, label }: { n: number; label: string }) {
  if (!n) return null;
  return (
    <span className="absolute top-1 right-[calc(50%-21px)] inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#ff3b30] px-1 text-[11px] font-semibold text-white tabular-nums">
      {n}
      <span className="sr-only">{label}</span>
    </span>
  );
}

function TabBar({ counts, onMore, moreOpen }: { counts: Counts; onMore: () => void; moreOpen: boolean }) {
  const pathname = usePathname();
  const inTabs = TABS.some((t) => isActive(pathname, t));
  const moreActive = moreOpen || !inTabs;
  const item = "relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[10.5px] font-medium transition-colors";
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex items-end gap-2 px-3 pb-[calc(env(safe-area-inset-bottom)+8px)] lg:hidden print:hidden">
      <nav aria-label="Principal" className="glass flex h-[62px] min-w-0 flex-1 items-center gap-0.5 rounded-full p-1">
        {TABS.map((t) => {
          const active = !moreOpen && isActive(pathname, t);
          const Icon = t.icon;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={cn(item, active ? "bg-[var(--glass-pill)] text-brand-ink" : "text-text active:bg-[var(--glass-pill)]")}
            >
              <Icon className="size-[22px]" strokeWidth={active ? 2.3 : 1.8} aria-hidden />
              {t.label}
              {t.href === "/" ? <Dot n={counts.changeCount} label={badgeLabel("/", counts.changeCount)} /> : null}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={onMore}
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          className={cn(item, "cursor-pointer", moreActive ? "bg-[var(--glass-pill)] text-brand-ink" : "text-text active:bg-[var(--glass-pill)]")}
        >
          <Ellipsis className="size-[22px]" strokeWidth={moreActive ? 2.3 : 1.8} aria-hidden />
          Mais
          <Dot n={counts.pendingCount + counts.clientCount} label=" pendências em Mais" />
        </button>
      </nav>
      <button
        type="button"
        onClick={openSearch}
        aria-label="Buscar telas, clientes e ações"
        className="glass inline-flex size-[62px] shrink-0 cursor-pointer items-center justify-center rounded-full text-ink active:scale-95"
      >
        <Search className="size-[22px]" strokeWidth={2} aria-hidden />
      </button>
    </div>
  );
}

function SheetRow({ item, counts, onNavigate }: { item: Pick<NavItem, "href" | "label" | "icon">; counts: Counts; onNavigate: () => void }) {
  const Icon = item.icon;
  return (
    <li className="group/row">
      <Link href={item.href} onClick={onNavigate} className="flex min-h-12 items-center gap-3 pl-4 active:bg-sunken">
        <span aria-hidden className="flex size-[30px] shrink-0 items-center justify-center rounded-[8px] text-white" style={{ background: TILE[item.href] ?? "#8e8e93" }}>
          <Icon className="size-[17px]" strokeWidth={2.2} />
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-2 self-stretch border-b border-line py-3 dark:border-line-strong pr-4 group-last/row:border-b-0">
          <span className="min-w-0 flex-1 truncate text-[16px] text-ink">{item.label}</span>
          <Count n={badgeFor(item.href, counts)} href={item.href} />
          <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
        </span>
      </Link>
    </li>
  );
}

function MoreSheet({ user, counts, signOut, onClose }: { user: NavUser; counts: Counts; signOut: () => Promise<void>; onClose: () => void }) {
  const groups = NAV_GROUPS.filter((g) => !g.adminOnly || user.role === "admin")
    .map((g) => ({ ...g, items: g.items.filter((i) => !TABS.some((t) => t.href === i.href)) }))
    .filter((g) => g.items.length);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Mais">
      <button type="button" aria-label="Fechar" className="fade-in absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="sheet-up absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col rounded-t-[30px] bg-paper dark:bg-surface shadow-[var(--glass-shadow)]">
        <div className="flex shrink-0 justify-center pt-2">
          <span aria-hidden className="h-[5px] w-9 rounded-full bg-line-strong" />
        </div>
        <div className="flex shrink-0 items-center justify-between px-5 pt-2 pb-3">
          <h2 className="text-[22px] font-bold text-ink">Mais</h2>
          <button type="button" onClick={onClose} className="glass inline-flex h-9 cursor-pointer items-center rounded-full px-4 text-[15px] font-semibold text-ink active:scale-95">
            OK
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+24px)]">
          <Link href="/perfil" onClick={onClose} className="flex items-center gap-3 rounded-[var(--radius-panel)] bg-surface p-3 active:bg-sunken dark:bg-sunken">
            <Avatar user={user} size={52} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[18px] font-semibold text-ink">{user.name}</span>
              <span className="block truncate text-[14px] text-muted">{user.jobTitle || user.email}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
          </Link>

          {groups.map((g) => (
            <section key={g.label ?? "inicio"}>
              {g.label ? <h3 className="px-4 pb-1.5 text-[13px] text-muted">{g.label}</h3> : null}
              <ul className="overflow-hidden rounded-[var(--radius-panel)] bg-surface dark:bg-sunken">
                {g.items.map((item) => (
                  <SheetRow key={item.href} item={item} counts={counts} onNavigate={onClose} />
                ))}
              </ul>
            </section>
          ))}

          <section>
            <h3 className="px-4 pb-1.5 text-[13px] text-muted">Aparência</h3>
            <div className="rounded-[var(--radius-panel)] bg-surface p-2 dark:bg-sunken">
              <ThemeToggle />
            </div>
          </section>

          <form action={signOut}>
            <button
              type="submit"
              className="flex h-12 w-full cursor-pointer items-center justify-center rounded-[var(--radius-panel)] bg-surface text-[16px] font-medium text-danger active:bg-sunken dark:bg-sunken"
            >
              Sair da conta
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AppNav({ user, pendingCount = 0, changeCount = 0, clientCount = 0, signOut, clients = [] }: ShellProps) {
  const [more, setMore] = useState(false);
  const pathname = usePathname();
  const counts = { pendingCount, changeCount, clientCount };
  const close = useCallback(() => setMore(false), []);

  // trocou de tela: a folha fecha
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (more) setMore(false);
  }

  // editor de artigo no celular ocupa a tela toda (como o Notas): tem barra própria com Voltar
  const editing = pathname === "/artigos/novo" || /^\/artigos\/[0-9a-f-]{36}$/.test(pathname);

  return (
    <>
      <Sidebar user={user} counts={counts} signOut={signOut} />
      {editing ? null : <TopBar user={user} />}
      {editing ? null : <TabBar counts={counts} moreOpen={more} onMore={() => setMore((m) => !m)} />}
      {more ? <MoreSheet user={user} counts={counts} signOut={signOut} onClose={close} /> : null}
      <CommandPalette clients={clients} isAdmin={user.role === "admin"} />
    </>
  );
}
