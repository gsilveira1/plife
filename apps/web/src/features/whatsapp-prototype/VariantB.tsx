/**
 * PROTOTYPE variant B, "Mensagens no menu": "Mensagens" takes a slot in the menu ("Planos" moves into
 * Conta). The history table is the home of WhatsApp; configuration opens from a button, in tabs. The
 * student's WhatsApp opens in a side panel from any row, not in the ficha.
 */
import { useState } from 'react';
import { cn } from '../../utils/cn.ts';
import {
  CLIENTS,
  MESSAGES,
  NOTIFICATIONS,
  PROBLEM,
  STATUS_LABEL,
  TENANT,
  TYPE_LABEL,
  WA_STATE_LABEL,
  clientName,
  fill,
  problemCount,
  type MsgStatus,
  type NotificationType,
  type OwnStatus,
  type SenderKind,
} from './mock.ts';
import { Bubble, Card, PairingFlow, QuotaBar, SimNav, StatusPill, Switch } from './ui.tsx';

export const name = 'Mensagens no menu';

type Screen = 'messages' | 'settings';
type SettingsTab = 'sender' | 'notifications' | 'rules';

export function VariantB() {
  const [screen, setScreen] = useState<Screen>('messages');
  const [sender, setSender] = useState<SenderKind>('platform');
  const [own, setOwn] = useState<OwnStatus>('none');
  return (
    <div className="flex flex-col gap-4">
      <SimNav
        note="“Mensagens” entra no lugar de “Planos”, que passa para Conta."
        current={screen === 'settings' ? 'messages' : screen}
        onGo={(k) => setScreen(k as Screen)}
        items={[
          { key: 'dash', label: 'Painel', inert: true },
          { key: 'clients', label: 'Alunos', inert: true },
          { key: 'messages', label: 'Mensagens', badge: problemCount() },
          { key: 'sheets', label: 'Fichas', inert: true },
          { key: 'ex', label: 'Exercícios', inert: true },
          { key: 'account', label: 'Conta', inert: true },
        ]}
      />
      {screen === 'messages' && <Messages onSettings={() => setScreen('settings')} sender={sender} />}
      {screen === 'settings' && (
        <Settings
          sender={sender}
          setSender={setSender}
          own={own}
          setOwn={setOwn}
          onBack={() => setScreen('messages')}
        />
      )}
    </div>
  );
}

function Messages({ onSettings, sender }: { onSettings: () => void; sender: SenderKind }) {
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [status, setStatus] = useState<MsgStatus | 'all'>('all');
  const [panel, setPanel] = useState<string | null>(null);
  const rows = MESSAGES.filter(
    (m) =>
      (!onlyProblems || PROBLEM.includes(m.status)) &&
      (status === 'all' || m.status === status) &&
      m.direction !== 'event',
  );
  return (
    <div className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center justify-between gap-2 py-2">
        <div>
          <h1 className="text-2xl font-bold text-text">Mensagens</h1>
          <p className="text-sm text-text-muted">
            Enviando pelo {sender === 'platform' ? 'bot da PersonalLife' : 'seu número'} · 4 notificações ligadas
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="min-h-10 rounded-card border border-border-strong px-3 text-sm">
            Recarregar
          </button>
          <button
            type="button"
            onClick={onSettings}
            className="min-h-10 rounded-card bg-primary px-3 text-sm font-semibold text-primary-fg"
          >
            ⚙ Configurar WhatsApp
          </button>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Enviadas no mês" value="137" />
        <button
          type="button"
          onClick={() => setOnlyProblems(!onlyProblems)}
          className={cn(
            'rounded-card border p-3 text-left',
            onlyProblems ? 'border-danger bg-danger-soft' : 'border-border bg-surface-raised',
          )}
        >
          <p className="text-xs text-text-muted">Com problema (7 dias)</p>
          <p className="text-2xl font-bold text-danger">{problemCount()}</p>
          <p className="text-xs text-text-muted">{onlyProblems ? 'Mostrando só essas' : 'Toque para filtrar'}</p>
        </button>
        <div className="rounded-card border border-border bg-surface-raised p-3">
          <QuotaBar compact />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        <input
          placeholder="Buscar aluno"
          className="min-h-9 rounded-card border border-border-strong bg-surface-raised px-3"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as MsgStatus | 'all')}
          className="min-h-9 rounded-card border border-border-strong bg-surface-raised px-2"
        >
          <option value="all">Todos os status</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {['Últimos 7 dias', 'Tipo', 'Auto e manual', 'Enviadas e recebidas'].map((f) => (
          <span key={f} className="rounded-card border border-border-strong px-3 py-1.5 text-text">
            {f} ▾
          </span>
        ))}
      </div>

      <div className="overflow-x-auto rounded-card border border-border bg-surface-raised">
        <table className="w-full text-sm">
          <thead className="bg-surface-sunken text-left text-xs text-text-muted">
            <tr>
              <th className="p-2">Quando</th>
              <th className="p-2">Aluno</th>
              <th className="p-2">Tipo</th>
              <th className="p-2">Status</th>
              <th className="p-2">Ação</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} className="border-t border-border">
                <td className="p-2 whitespace-nowrap text-text-muted">{m.at}</td>
                <td className="p-2">
                  <button type="button" className="text-primary underline" onClick={() => setPanel(m.clientId)}>
                    {clientName(m.clientId)}
                  </button>
                </td>
                <td className="p-2 text-text">
                  {m.direction === 'in' ? '← ' : ''}
                  {TYPE_LABEL[m.type]}
                  {m.mode && <span className="text-xs text-text-muted"> · {m.mode === 'auto' ? 'auto' : 'manual'}</span>}
                </td>
                <td className="p-2">
                  <StatusPill status={m.status} />
                  {m.reason && <span className="block text-xs text-text-muted">{m.reason}</span>}
                </td>
                <td className="p-2 text-xs whitespace-nowrap">
                  {m.status === 'deferred' && <button className="underline">Enviar agora</button>}
                  {(m.status === 'queued' || m.status === 'deferred') && <button className="ml-2 underline">Cancelar</button>}
                  {['failed', 'blocked', 'cancelled'].includes(m.status) && <button className="underline">Reenviar</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {panel && <ClientPanel clientId={panel} onClose={() => setPanel(null)} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card border border-border bg-surface-raised p-3">
      <p className="text-xs text-text-muted">{label}</p>
      <p className="text-2xl font-bold text-text">{value}</p>
    </div>
  );
}

function ClientPanel({ clientId, onClose }: { clientId: string; onClose: () => void }) {
  const c = CLIENTS.find((x) => x.id === clientId)!;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto bg-surface p-4 shadow-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-text">{c.name}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="text-2xl">
            ×
          </button>
        </div>
        <p className="text-sm text-text-muted">
          {c.phone ?? 'Sem telefone'} · <strong>{WA_STATE_LABEL[c.wa]}</strong>
        </p>
        {c.wa === 'optedOut' ? (
          <p className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
            Pediu para sair (SAIR). Só o aluno pode voltar, respondendo VOLTAR.
          </p>
        ) : (
          <label className="flex items-start gap-2 text-sm text-text">
            <input type="checkbox" defaultChecked={c.wa === 'authorized'} disabled={!c.phone} />O aluno autorizou receber
            WhatsApp (termo v1)
          </label>
        )}
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-text">Tipos desligados para este aluno</p>
          {NOTIFICATIONS.map((n) => (
            <label key={n.type} className="flex items-center justify-between text-sm text-text">
              {n.label}
              <Switch label={n.label} checked={!c.off.includes(n.type)} onChange={() => undefined} />
            </label>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-text">Linha do tempo</p>
          {MESSAGES.filter((m) => m.clientId === c.id).map((m) => (
            <div key={m.id} className="border-l-2 border-border pl-3 text-sm">
              <p className="text-xs text-text-muted">{m.at}</p>
              <p className="text-text">
                {TYPE_LABEL[m.type]} {m.direction !== 'event' && <StatusPill status={m.status} />}
              </p>
              {m.direction === 'event' && <p className="text-text-muted">{m.text}</p>}
            </div>
          ))}
        </div>
        <a className="text-sm text-primary underline">Abrir ficha do aluno</a>
      </aside>
    </div>
  );
}

function Settings({
  sender,
  setSender,
  own,
  setOwn,
  onBack,
}: {
  sender: SenderKind;
  setSender: (s: SenderKind) => void;
  own: OwnStatus;
  setOwn: (s: OwnStatus) => void;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<SettingsTab>('notifications');
  const [sel, setSel] = useState<NotificationType>('anamnesis');
  const [enabled, setEnabled] = useState<Record<NotificationType, boolean>>({
    anamnesis: true,
    clientLink: true,
    newSheet: false,
    anamnesisReminder: true,
  });
  const canEdit = sender === 'own' && own === 'connected';
  const def = NOTIFICATIONS.find((n) => n.type === sel)!;
  return (
    <div className="flex flex-col gap-3">
      <header className="flex items-center gap-3 py-2">
        <button type="button" onClick={onBack} aria-label="Voltar" className="text-xl">
          ←
        </button>
        <h1 className="text-2xl font-bold text-text">Configurar WhatsApp</h1>
      </header>
      <div role="tablist" className="flex gap-1 border-b border-border">
        {(
          [
            ['sender', 'Remetente'],
            ['notifications', 'Notificações'],
            ['rules', 'Regras'],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              'min-h-11 border-b-2 px-3 text-sm font-medium',
              tab === k ? 'border-primary text-primary' : 'border-transparent text-text-muted',
            )}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === 'sender' && (
        <Card>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-text-muted">
                <th />
                <th className="p-2">Bot da PersonalLife</th>
                <th className="p-2">Meu número</th>
              </tr>
            </thead>
            <tbody className="text-text">
              {[
                ['Aparece como', `PersonalLife, “${TENANT.whatsappName}” no texto`, 'Seu número e sua foto'],
                ['Textos', 'Modelos aprovados pela Meta', 'Você edita'],
                ['Cota', `${TENANT.quota}/mês no seu plano`, 'Sem cota'],
                ['Risco', 'Nenhum', 'Seu número pode ser bloqueado se muitos denunciarem'],
              ].map(([k, a, b]) => (
                <tr key={k} className="border-t border-border">
                  <td className="p-2 font-medium">{k}</td>
                  <td className="p-2">{a}</td>
                  <td className="p-2">{b}</td>
                </tr>
              ))}
              <tr className="border-t border-border">
                <td />
                <td className="p-2">
                  <button
                    type="button"
                    onClick={() => setSender('platform')}
                    className={cn(
                      'rounded-card px-3 py-1.5 font-semibold',
                      sender === 'platform' ? 'bg-success text-success-fg' : 'border border-border-strong',
                    )}
                  >
                    {sender === 'platform' ? '✓ Em uso' : 'Usar este'}
                  </button>
                </td>
                <td className="p-2">
                  <button
                    type="button"
                    onClick={() => setSender('own')}
                    className={cn(
                      'rounded-card px-3 py-1.5 font-semibold',
                      sender === 'own' ? 'bg-success text-success-fg' : 'border border-border-strong',
                    )}
                  >
                    {sender === 'own' ? '✓ Em uso' : 'Conectar meu número'}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
          {sender === 'own' && own !== 'connected' && <PairingFlow onConnected={() => setOwn('connected')} />}
          {sender === 'own' && own === 'connected' && (
            <p className="rounded-card bg-success-soft p-3 text-sm text-success-soft-fg">
              Conectado: (51) 98888-1234. Se cair, avisamos você e as mensagens esperam 12 h.
            </p>
          )}
        </Card>
      )}

      {tab === 'notifications' && (
        <div className="grid gap-3 md:grid-cols-[240px_1fr]">
          <ul className="flex flex-col gap-1">
            {NOTIFICATIONS.map((n) => (
              <li key={n.type}>
                <button
                  type="button"
                  onClick={() => setSel(n.type)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-card border p-3 text-left text-sm',
                    sel === n.type ? 'border-primary bg-primary-soft' : 'border-border bg-surface-raised',
                  )}
                >
                  <span className="text-text">{n.label}</span>
                  <span className={cn('text-xs', enabled[n.type] ? 'text-success' : 'text-text-muted')}>
                    {enabled[n.type] ? 'Ligada' : 'Desligada'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Card
            title={def.label}
            actions={
              <Switch
                label={def.label}
                checked={enabled[sel]}
                onChange={(v) => setEnabled({ ...enabled, [sel]: v })}
              />
            }
          >
            <p className="text-sm text-text-muted">Envio automático: {def.trigger.toLowerCase()}. O envio manual fica no botão “Enviar por WhatsApp” da tela de origem.</p>
            {canEdit ? (
              <textarea
                className="min-h-32 rounded-card border border-border-strong bg-surface-raised p-2 text-sm"
                defaultValue={def.template}
              />
            ) : (
              <p className="rounded-card bg-surface-sunken p-2 text-xs text-text-muted">
                Texto fixo do bot da PersonalLife (aprovado pela Meta).
              </p>
            )}
            <div className="flex items-center gap-2 text-sm">
              Prévia com:
              <select className="rounded-card border border-border-strong bg-surface-raised px-2 py-1">
                <option>Exemplo fictício</option>
                {CLIENTS.map((c) => (
                  <option key={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <Bubble sender={sender} text={fill(def.template)} />
          </Card>
        </div>
      )}

      {tab === 'rules' && (
        <Card>
          <div className="flex flex-col gap-3 text-sm text-text">
            <p>
              Não perturbe: automáticos entre <strong>{TENANT.dnd.from}</strong> e <strong>{TENANT.dnd.to}</strong> ficam
              para depois. <a className="underline">Mudar</a>
            </p>
            <p>
              Fuso: Brasília. <a className="underline">Mudar</a>
            </p>
            <label className="flex items-center justify-between">
              Pausar automáticos de inadimplentes
              <Switch label="Pausar inadimplentes" checked onChange={() => undefined} />
            </label>
            <p className="text-text-muted">Inativos nunca recebem.</p>
          </div>
        </Card>
      )}
    </div>
  );
}
