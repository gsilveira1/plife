/** Variant B: "Avisos" becomes a menu item with a counter and a full page grouped by what needs action. No bell. */
import { cn } from '../../utils/cn.ts';
import { META, URGENT, agoLabel, type Aviso } from './mock.ts';
import type { AvisosState } from './store.tsx';
import { MockShell } from './ui.tsx';

export const name = 'Página "Avisos" no menu';

export function VariantB({ s }: { s: AvisosState }) {
  const live = s.avisos.filter((a) => !a.resolved);
  const groups: { title: string; items: Aviso[]; tone?: string }[] = [
    { title: 'Precisam de você', items: live.filter((a) => URGENT.includes(a.type)), tone: 'border-l-4 border-l-danger' },
    { title: 'Novos', items: live.filter((a) => !URGENT.includes(a.type) && !a.read) },
    { title: 'Lidos', items: live.filter((a) => !URGENT.includes(a.type) && a.read) },
  ];
  const resolved = s.avisos.filter((a) => a.resolved);
  return (
    <MockShell extraMenu={{ label: 'Avisos', badge: s.unread }} active="Avisos">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Avisos</h1>
        <button type="button" onClick={s.markAll} className="rounded-card border border-border px-3 py-2 text-sm">Marcar todos como lidos</button>
      </div>
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <section key={g.title} className="mt-5">
              <h2 className="mb-2 text-sm font-bold tracking-wide text-text-muted uppercase">{g.title} ({g.items.length})</h2>
              <ul className="space-y-2">
                {g.items.map((a) => (
                  <li key={a.id} className={cn('flex flex-col gap-2 rounded-card border border-border bg-surface-raised p-3 sm:flex-row sm:items-center', g.tone)}>
                    <div className="flex flex-1 items-start gap-3">
                      <span aria-hidden="true" className="text-xl">{META[a.type].icon}</span>
                      <div>
                        <p className={cn('text-sm', !a.read && 'font-semibold')}>{META[a.type].text(a)}</p>
                        <p className="text-xs text-text-muted">{agoLabel(a.ago)}{!a.read && ' · não lido'}</p>
                      </div>
                    </div>
                    <button type="button" onClick={() => s.open(a)} className="rounded-card bg-primary px-3 py-2 text-sm font-medium text-primary-fg">{META[a.type].action}</button>
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-bold text-text-muted">Resolvidos ({resolved.length})</summary>
        <ul className="mt-2 space-y-1">
          {resolved.map((a) => (
            <li key={a.id} className="flex justify-between rounded-card bg-surface-sunken px-3 py-2 text-sm text-text-muted">
              <span className="line-through">{META[a.type].text(a)}</span>
              <span>{agoLabel(a.ago)}</span>
            </li>
          ))}
        </ul>
      </details>
    </MockShell>
  );
}
