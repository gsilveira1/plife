/**
 * PROTOTYPE (throwaway): small pieces shared by the variants. Layout is NOT shared on purpose:
 * each variant owns its structure.
 */
import { useState, type ReactNode } from 'react';
import { cn } from '../../utils/cn.ts';
import {
  FOOTER,
  PROBLEM,
  STATUS_LABEL,
  TENANT,
  type MsgStatus,
  type SenderKind,
} from './mock.ts';

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-border-strong p-0.5 transition-colors disabled:opacity-50',
        checked ? 'justify-end bg-success' : 'justify-start bg-surface-sunken',
      )}
    >
      <span aria-hidden="true" className="size-5 rounded-full bg-surface-raised shadow-card" />
    </button>
  );
}

const TONE: Record<MsgStatus, string> = {
  queued: 'bg-surface-sunken text-text',
  deferred: 'bg-warning text-warning-fg',
  sent: 'bg-primary-soft text-primary-soft-fg',
  delivered: 'bg-primary-soft text-primary-soft-fg',
  read: 'bg-success-soft text-success-soft-fg',
  failed: 'bg-danger-soft text-danger-soft-fg',
  blocked: 'bg-danger-soft text-danger-soft-fg',
  cancelled: 'bg-surface-sunken text-text-muted',
  received: 'bg-success-soft text-success-soft-fg',
};

export function StatusPill({ status }: { status: MsgStatus }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
        TONE[status],
      )}
    >
      {PROBLEM.includes(status) && <span aria-hidden="true">!</span>}
      {STATUS_LABEL[status]}
    </span>
  );
}

/** What the student sees in WhatsApp. The platform bot adds the fixed header and footer (#6). */
export function Bubble({ text, sender }: { text: string; sender: SenderKind }) {
  return (
    <div className="rounded-card bg-[#e5ddd5] p-3 dark:bg-[#0b141a]">
      <div className="mb-2 flex items-center gap-2 text-xs text-[#54656f] dark:text-[#aebac1]">
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-[#25d366] font-bold text-white">
          {sender === 'platform' ? 'P' : 'A'}
        </span>
        {sender === 'platform' ? 'PersonalLife' : `${TENANT.whatsappName} (número próprio)`}
      </div>
      <div className="max-w-sm rounded-lg rounded-tl-none bg-white p-2.5 text-sm whitespace-pre-wrap text-[#111b21] shadow dark:bg-[#202c33] dark:text-[#e9edef]">
        {sender === 'platform' && <strong className="block">{TENANT.whatsappName}</strong>}
        {text}
        {sender === 'platform' && (
          <span className="mt-2 block text-xs text-[#667781] italic dark:text-[#8696a0]">
            {FOOTER(TENANT.whatsappName)}
          </span>
        )}
      </div>
    </div>
  );
}

export function QuotaBar({ compact }: { compact?: boolean }) {
  const pct = Math.round((TENANT.used / TENANT.quota) * 100);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-sm">
        <span className="font-medium text-text">
          {compact ? 'Cota do mês' : 'Cota do bot da plataforma neste mês'}
        </span>
        <span className="text-text-muted">
          {TENANT.used} de {TENANT.quota} ({pct}%)
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-sunken">
        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      {!compact && (
        <p className="text-xs text-text-muted">
          Plano {TENANT.plan}. Renova em 01/12. Mensagens pelo seu número próprio não contam.
        </p>
      )}
    </div>
  );
}

/** Pairing code flow of an own number (Evolution/Baileys, #12). */
export function PairingFlow({ onConnected }: { onConnected: () => void }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState<string | null>(null);
  if (!code)
    return (
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setCode('K7QM-2XPA');
        }}
      >
        <label className="text-sm font-medium text-text" htmlFor="proto-phone">
          Seu número de WhatsApp
        </label>
        <div className="flex gap-2">
          <input
            id="proto-phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="(51) 99999-0000"
            className="min-h-11 flex-1 rounded-card border border-border-strong bg-surface-raised px-3"
          />
          <button type="submit" className="min-h-11 rounded-card bg-primary px-4 font-semibold text-primary-fg">
            Gerar código
          </button>
        </div>
        <p className="text-xs text-text-muted">
          Use um número que já tem WhatsApp no seu celular. Recomendamos WhatsApp Business.
        </p>
      </form>
    );
  return (
    <div className="flex flex-col gap-2 rounded-card border border-border bg-surface-sunken p-3">
      <p className="text-sm text-text">
        No celular: WhatsApp › Aparelhos conectados › Conectar com número de telefone. Digite:
      </p>
      <p className="text-center font-mono text-3xl font-bold tracking-widest text-text">{code}</p>
      <p className="text-xs text-text-muted">O código vale 2 minutos. Esperando a confirmação…</p>
      <button type="button" onClick={onConnected} className="self-start text-sm text-primary underline">
        (protótipo) simular conexão confirmada
      </button>
    </div>
  );
}

export function Card({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-surface-raised p-4 shadow-card">
      {(title || actions) && (
        <div className="flex items-center justify-between gap-2">
          {title && <h2 className="text-lg font-semibold text-text">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * The trainer menu as THIS variant proposes it. The real menu has room for six items at 360 px, so
 * where "Mensagens" lives is part of each variant's answer.
 */
export function SimNav<K extends string>({
  items,
  current,
  onGo,
  note,
}: {
  items: { key: K; label: string; badge?: number; inert?: boolean }[];
  current: K;
  onGo: (k: K) => void;
  note: string;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-card border border-dashed border-border-strong bg-surface-sunken p-2">
      <p className="text-xs text-text-muted">Menu do app nesta variante: {note}</p>
      <nav className="flex gap-1 overflow-x-auto">
        {items.map((it) => (
          <button
            key={it.key}
            type="button"
            disabled={it.inert}
            onClick={() => onGo(it.key)}
            className={cn(
              'relative min-h-9 shrink-0 rounded-card px-3 text-sm font-medium',
              it.key === current ? 'bg-primary text-primary-fg' : 'text-text',
              it.inert && 'opacity-50',
            )}
          >
            {it.label}
            {!!it.badge && (
              <span className="ml-1 rounded-full bg-danger px-1.5 text-xs text-danger-fg">{it.badge}</span>
            )}
          </button>
        ))}
      </nav>
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-card border border-border bg-primary-soft px-3 py-2 text-sm text-primary-soft-fg">
      {children}
    </p>
  );
}
