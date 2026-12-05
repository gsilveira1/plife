/** Variant C: urgent banner on every page + bell that opens a side drawer of cards grouped by day. */
import { useState } from 'react';
import { cn } from '../../utils/cn.ts';
import { META, URGENT, agoLabel, dayGroup } from './mock.ts';
import type { AvisosState } from './store.tsx';
import { Badge, BellIcon, MockShell } from './ui.tsx';

export const name = 'Faixa de urgentes + gaveta lateral';

export function VariantC({ s }: { s: AvisosState }) {
  const [open, setOpen] = useState(false);
  const urgent = s.avisos.filter((a) => URGENT.includes(a.type) && !a.resolved);
  const days = ['Hoje', 'Ontem', 'Esta semana'];
  return (
    <MockShell
      headerRight={
        <button type="button" aria-label={`Avisos, ${s.unread} não lidos`} onClick={() => setOpen(true)} className="relative rounded-full p-1.5 hover:bg-surface-sunken">
          <BellIcon />
          <Badge n={s.unread} />
        </button>
      }
      belowHeader={
        urgent.length > 0 && (
          <div className="border-b border-danger bg-danger-soft px-4 py-2 text-sm text-danger-soft-fg">
            <div className="mx-auto flex max-w-6xl flex-col gap-1">
              {urgent.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3">
                  <span>{META[a.type].icon} {META[a.type].text(a)}</span>
                  <button type="button" onClick={() => s.open(a)} className="shrink-0 font-semibold underline">{META[a.type].action}</button>
                </div>
              ))}
            </div>
          </div>
        )
      }
    >
      <div>
        <h1 className="text-2xl font-bold">Alunos</h1>
        <p className="mt-2 text-sm text-text-muted">(conteúdo da página) Toque no sino para abrir a gaveta.</p>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={() => setOpen(false)}>
          <aside onClick={(e) => e.stopPropagation()} className="flex h-full w-full flex-col bg-surface sm:w-[420px]">
            <div className="flex items-center justify-between border-b border-border bg-surface-raised px-4 py-3">
              <h2 className="font-bold">Avisos</h2>
              <div className="flex gap-3 text-sm">
                <button type="button" onClick={s.markAll} className="text-primary underline">Marcar todos</button>
                <button type="button" onClick={() => setOpen(false)} className="underline">Fechar</button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              {days.map((d) => {
                const items = s.avisos.filter((a) => dayGroup(a.ago) === d);
                if (!items.length) return null;
                return (
                  <section key={d} className="mb-4">
                    <h3 className="mb-2 text-xs font-bold text-text-muted uppercase">{d}</h3>
                    <div className="space-y-2">
                      {items.map((a) => (
                        <article key={a.id} className={cn('rounded-card border bg-surface-raised p-3', !a.read && !a.resolved ? 'border-primary' : 'border-border', a.resolved && 'opacity-60')}>
                          <div className="flex gap-2">
                            <span aria-hidden="true">{META[a.type].icon}</span>
                            <p className={cn('flex-1 text-sm', !a.read && 'font-semibold', a.resolved && 'line-through')}>{META[a.type].text(a)}</p>
                          </div>
                          <div className="mt-2 flex items-center justify-between text-xs text-text-muted">
                            <span>{agoLabel(a.ago)}{a.resolved ? ' · resolvido' : !a.read ? ' · novo' : ''}</span>
                            {!a.resolved && (
                              <button type="button" onClick={() => s.open(a)} className="rounded-card border border-border px-2 py-1 font-medium text-text">{META[a.type].action}</button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </aside>
        </div>
      )}
    </MockShell>
  );
}
