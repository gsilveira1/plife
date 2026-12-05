/** Variant A: bell in the header opens a dropdown (full screen on phones), tabs "Não lidos" / "Todos". */
import { useState } from 'react';
import { cn } from '../../utils/cn.ts';
import { META, URGENT, agoLabel, type Aviso } from './mock.ts';
import type { AvisosState } from './store.tsx';
import { Badge, BellIcon, MockShell } from './ui.tsx';

export const name = 'Sino com lista suspensa';

export function VariantA({ s }: { s: AvisosState }) {
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<'unread' | 'all'>('unread');
  const list = tab === 'unread' ? s.avisos.filter((a) => !a.read && !a.resolved) : s.avisos;
  return (
    <MockShell
      headerRight={
        <div className="relative">
          <button type="button" aria-label={`Avisos, ${s.unread} não lidos`} onClick={() => setOpen(!open)} className="relative rounded-full p-1.5 hover:bg-surface-sunken">
            <BellIcon />
            <Badge n={s.unread} />
          </button>
          {open && (
            <div className="fixed inset-0 z-40 flex flex-col bg-surface-raised md:absolute md:inset-auto md:top-11 md:right-0 md:max-h-[70vh] md:w-[400px] md:rounded-card md:border md:border-border md:shadow-lg">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <h2 className="font-bold">Avisos</h2>
                <button type="button" onClick={() => setOpen(false)} className="text-sm underline md:hidden">Fechar</button>
                <button type="button" onClick={s.markAll} className="hidden text-sm text-primary underline md:inline">Marcar todos como lidos</button>
              </div>
              <div className="flex gap-1 border-b border-border px-4 py-2 text-sm">
                {(['unread', 'all'] as const).map((k) => (
                  <button key={k} type="button" onClick={() => setTab(k)} className={cn('rounded-full px-3 py-1', tab === k ? 'bg-primary text-primary-fg' : 'bg-surface-sunken')}>
                    {k === 'unread' ? `Não lidos (${s.unread})` : 'Todos'}
                  </button>
                ))}
              </div>
              <ul className="flex-1 divide-y divide-border overflow-y-auto">
                {list.length === 0 && <li className="px-4 py-10 text-center text-sm text-text-muted">Nenhum aviso novo. Tudo em dia.</li>}
                {list.map((a) => (
                  <Row key={a.id} a={a} onOpen={() => s.open(a)} />
                ))}
              </ul>
              <button type="button" onClick={s.markAll} className="border-t border-border py-3 text-sm text-primary underline md:hidden">Marcar todos como lidos</button>
            </div>
          )}
        </div>
      }
    />
  );
}

function Row({ a, onOpen }: { a: Aviso; onOpen: () => void }) {
  const m = META[a.type];
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn('flex w-full gap-3 px-4 py-3 text-left text-sm hover:bg-surface-sunken', !a.read && !a.resolved && 'bg-primary-soft/40')}>
        <span aria-hidden="true" className="text-lg">{m.icon}</span>
        <span className="flex-1">
          <span className={cn('block', !a.read && 'font-semibold', a.resolved && 'text-text-muted line-through')}>{m.text(a)}</span>
          <span className="mt-0.5 flex gap-2 text-xs text-text-muted">
            {agoLabel(a.ago)}
            {a.resolved && <span className="rounded-full bg-success-soft px-2 text-success-soft-fg no-underline">resolvido</span>}
            {URGENT.includes(a.type) && !a.resolved && <span className="rounded-full bg-danger-soft px-2 text-danger-soft-fg">urgente</span>}
          </span>
        </span>
        {!a.read && !a.resolved && <span aria-label="não lido" className="mt-1.5 size-2.5 rounded-full bg-primary" />}
      </button>
    </li>
  );
}
