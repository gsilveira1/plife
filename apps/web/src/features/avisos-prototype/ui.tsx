/**
 * PROTOTYPE (throwaway): a stand-in of the real Shell (header + menu + page) so each variant is judged inside
 * the app, plus the state panel. Layout of the Avisos UI itself is NOT shared: each variant owns it.
 */
import type { ReactNode } from 'react';
import { cn } from '../../utils/cn.ts';
import type { AvisosState } from './store.tsx';

const MENU = ['Início', 'Alunos', 'Fichas', 'Exercícios', 'Mensagens', 'Conta'];

export function MockShell({
  headerRight,
  belowHeader,
  extraMenu,
  active = 'Alunos',
  onMenu,
  children,
}: {
  headerRight?: ReactNode;
  belowHeader?: ReactNode;
  extraMenu?: { label: string; badge?: number };
  active?: string;
  onMenu?: (label: string) => void;
  children?: ReactNode;
}) {
  const items = [...MENU.slice(0, 5), ...(extraMenu ? [extraMenu.label] : []), MENU[5]!];
  const link = (label: string, side: boolean) => (
    <button
      key={label}
      type="button"
      onClick={() => onMenu?.(label)}
      className={cn(
        'relative flex items-center justify-center gap-2 rounded-card text-sm font-medium',
        side ? 'w-full justify-between px-3 py-2 text-left' : 'flex-1 flex-col px-1 py-2 text-xs',
        label === active ? 'bg-primary-soft text-primary-soft-fg' : 'text-text-muted hover:bg-surface-sunken',
      )}
    >
      {label}
      {extraMenu?.label === label && !!extraMenu.badge && (
        <span className={cn('rounded-full bg-danger px-1.5 text-xs font-bold text-danger-fg', !side && 'absolute top-0.5 right-1')}>
          {extraMenu.badge}
        </span>
      )}
    </button>
  );
  return (
    <div className="flex min-h-dvh flex-col bg-surface pb-20 md:pb-0">
      <header className="relative flex items-center justify-between gap-3 border-b border-border bg-surface-raised px-4 py-3">
        <div className="flex items-baseline gap-2">
          <span className="text-lg font-bold text-primary">PersonalLife</span>
          <span className="text-sm text-text-muted">Treinador</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-text-muted sm:inline">Olá, Marina</span>
          {headerRight}
          <span className="text-sm font-medium underline">Sair</span>
        </div>
      </header>
      {belowHeader}
      <div className="mx-auto flex w-full max-w-6xl flex-1 md:grid md:grid-cols-[220px_1fr] md:gap-6 md:px-4">
        <nav className="hidden flex-col gap-1 md:flex md:py-4">{items.map((l) => link(l, true))}</nav>
        <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-surface-raised md:hidden">
          {items.map((l) => link(l, false))}
        </nav>
        <main className="flex flex-1 flex-col px-4 py-4 md:px-0">{children ?? <FakeStudents />}</main>
      </div>
    </div>
  );
}

function FakeStudents() {
  return (
    <div>
      <h1 className="text-2xl font-bold">Alunos</h1>
      <ul className="mt-3 divide-y divide-border rounded-card border border-border bg-surface-raised">
        {['Ana Souza', 'Bruno Lima', 'Carla Dias', 'Diego Melo', 'Elisa Rocha'].map((n) => (
          <li key={n} className="flex justify-between px-4 py-3 text-sm">
            <span>{n}</span>
            <span className="text-text-muted">Ficha ativa</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BellIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={cn('size-6', className)} aria-hidden="true">
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

export function Badge({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span className="absolute -top-1 -right-1 min-w-5 rounded-full bg-danger px-1 text-center text-xs leading-5 font-bold text-danger-fg">
      {n > 9 ? '9+' : n}
    </span>
  );
}

/** Surfaces the state after every action and lets the owner simulate events. */
export function StatePanel({ s }: { s: AvisosState }) {
  return (
    <details
      open={typeof window !== 'undefined' && window.innerWidth >= 768}
      className="fixed right-2 bottom-36 z-50 w-72 rounded-card border border-border-strong bg-surface-raised p-3 text-xs shadow-lg md:bottom-16"
    >
      <summary className="cursor-pointer font-bold">Estado do protótipo ({s.unread} não lidos)</summary>
      <p className="mt-1">Não lidos (contador do sino): <b>{s.unread}</b></p>
      <p className="mt-1">Última ação: {s.last}</p>
      <div className="mt-2 flex flex-wrap gap-1">
        <button type="button" onClick={s.bump} className="rounded border border-border px-2 py-1">+1 msg com problema</button>
        <button type="button" onClick={s.reconnect} className="rounded border border-border px-2 py-1">Número reconectou</button>
        <button type="button" onClick={s.reset} className="rounded border border-border px-2 py-1">Reiniciar</button>
      </div>
    </details>
  );
}
