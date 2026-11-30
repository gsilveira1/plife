/**
 * PROTOTYPE variant A, "Página única em Conta": the menu does not change. Conta › WhatsApp is one long
 * page with everything (remetente, cota, notificações, regras, últimas mensagens). The student's
 * WhatsApp lives in a tab of the ficha.
 */
import { useState } from 'react';
import { cn } from '../../utils/cn.ts';
import {
  CLIENTS,
  MESSAGES,
  NOTIFICATIONS,
  TENANT,
  TYPE_LABEL,
  WA_STATE_LABEL,
  clientName,
  fill,
  problemCount,
  type NotificationType,
  type OwnStatus,
  type SenderKind,
} from './mock.ts';
import { Bubble, Card, PairingFlow, QuotaBar, SimNav, StatusPill, Switch } from './ui.tsx';

type Screen = 'account' | 'whatsapp' | 'client';

export const name = 'Página única em Conta';

export function VariantA() {
  const [screen, setScreen] = useState<Screen>('whatsapp');
  const [sender, setSender] = useState<SenderKind>('platform');
  const [own, setOwn] = useState<OwnStatus>('none');
  return (
    <div className="flex flex-col gap-4">
      <SimNav
        note="igual ao de hoje (6 itens). WhatsApp fica dentro de Conta, com o contador de problemas."
        current={screen === 'client' ? ('client' as Screen) : 'account'}
        onGo={(k) => setScreen(k === 'account' ? 'account' : k)}
        items={[
          { key: 'dash' as Screen, label: 'Painel', inert: true },
          { key: 'client', label: 'Alunos' },
          { key: 'plans' as Screen, label: 'Planos', inert: true },
          { key: 'sheets' as Screen, label: 'Fichas', inert: true },
          { key: 'ex' as Screen, label: 'Exercícios', inert: true },
          { key: 'account', label: 'Conta', badge: problemCount() },
        ]}
      />
      {screen === 'account' && <Account onOpen={() => setScreen('whatsapp')} />}
      {screen === 'whatsapp' && (
        <WhatsappPage sender={sender} setSender={setSender} own={own} setOwn={setOwn} />
      )}
      {screen === 'client' && <ClientTab sender={sender} />}
    </div>
  );
}

function Account({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="py-2 text-2xl font-bold text-text">Conta</h1>
      {['Modelos de anamnese', 'Plano da plataforma'].map((l) => (
        <div key={l} className="rounded-card border border-border bg-surface-raised p-4 text-text">
          {l}
        </div>
      ))}
      <button
        type="button"
        onClick={onOpen}
        className="flex items-center justify-between rounded-card border border-primary bg-surface-raised p-4 text-left"
      >
        <span className="font-semibold text-text">WhatsApp</span>
        <span className="rounded-full bg-danger px-2 text-sm text-danger-fg">{problemCount()} com problema</span>
      </button>
    </div>
  );
}

function WhatsappPage({
  sender,
  setSender,
  own,
  setOwn,
}: {
  sender: SenderKind;
  setSender: (s: SenderKind) => void;
  own: OwnStatus;
  setOwn: (s: OwnStatus) => void;
}) {
  const [enabled, setEnabled] = useState<Record<NotificationType, boolean>>({
    anamnesis: true,
    clientLink: true,
    newSheet: true,
    anamnesisReminder: true,
  });
  const [open, setOpen] = useState<NotificationType | null>('anamnesis');
  const [custom, setCustom] = useState<Partial<Record<NotificationType, string>>>({});
  const [showAll, setShowAll] = useState(false);
  const canEdit = sender === 'own' && own === 'connected';
  const list = showAll ? MESSAGES : MESSAGES.slice(0, 5);

  return (
    <div className="flex flex-col gap-4">
      <header className="py-2">
        <h1 className="text-2xl font-bold text-text">WhatsApp</h1>
        <p className="text-sm text-text-muted">
          Seus alunos recebem como “{TENANT.whatsappName}”.
        </p>
      </header>

      <Card title="Quem envia">
        <div className="grid gap-2 sm:grid-cols-2">
          {(['platform', 'own'] as const).map((k) => (
            <label
              key={k}
              className={cn(
                'flex cursor-pointer gap-3 rounded-card border p-3',
                sender === k ? 'border-primary bg-primary-soft' : 'border-border-strong',
              )}
            >
              <input type="radio" name="a-sender" checked={sender === k} onChange={() => setSender(k)} />
              <span>
                <span className="block font-semibold text-text">
                  {k === 'platform' ? 'Bot da PersonalLife' : 'Meu número'}
                </span>
                <span className="block text-sm text-text-muted">
                  {k === 'platform'
                    ? 'Pronto para usar. Textos aprovados pela Meta. Conta na cota do plano.'
                    : 'Seu WhatsApp conectado. Textos editáveis, sem cota. A partir do START.'}
                </span>
              </span>
            </label>
          ))}
        </div>
        {sender === 'own' && own !== 'connected' && <PairingFlow onConnected={() => setOwn('connected')} />}
        {sender === 'own' && own === 'connected' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-success-soft p-3 text-success-soft-fg">
            <span>Conectado: (51) 98888-1234 · desde hoje 10:12</span>
            <span className="flex gap-3 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" /> Usar o bot como reserva se cair
              </label>
              <button type="button" className="underline" onClick={() => setOwn('disconnected')}>
                Desconectar
              </button>
            </span>
          </div>
        )}
        {sender === 'platform' && <QuotaBar />}
      </Card>

      <Card title="Notificações">
        <ul className="flex flex-col divide-y divide-border">
          {NOTIFICATIONS.map((n) => (
            <li key={n.type} className="flex flex-col gap-2 py-3">
              <div className="flex items-center gap-3">
                <Switch
                  label={n.label}
                  checked={enabled[n.type]}
                  onChange={(v) => setEnabled({ ...enabled, [n.type]: v })}
                />
                <div className="flex-1">
                  <p className="font-medium text-text">
                    {n.label}
                    {custom[n.type] && <span className="ml-2 text-xs text-primary">personalizado</span>}
                  </p>
                  <p className="text-sm text-text-muted">Automático: {n.trigger.toLowerCase()}</p>
                </div>
                <button
                  type="button"
                  className="text-sm text-primary underline"
                  onClick={() => setOpen(open === n.type ? null : n.type)}
                >
                  {open === n.type ? 'Fechar' : canEdit ? 'Editar texto' : 'Ver texto'}
                </button>
              </div>
              {open === n.type && (
                <div className="grid gap-3 md:grid-cols-2">
                  {canEdit ? (
                    <div className="flex flex-col gap-1">
                      <textarea
                        className="min-h-40 rounded-card border border-border-strong bg-surface-raised p-2 text-sm"
                        value={custom[n.type] ?? n.template}
                        onChange={(e) => setCustom({ ...custom, [n.type]: e.target.value })}
                      />
                      <p className="text-xs text-text-muted">
                        Variáveis: {'{primeiro_nome} {nome_treinador} {link} {validade}'}. Nunca coloque o PIN.
                      </p>
                      {custom[n.type] && (
                        <button
                          type="button"
                          className="self-start text-sm underline"
                          onClick={() => setCustom({ ...custom, [n.type]: undefined })}
                        >
                          Voltar ao texto padrão
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-text-muted">
                      No bot da PersonalLife o texto é o modelo aprovado pela Meta. Para escrever o seu, conecte
                      seu número.
                    </p>
                  )}
                  <Bubble sender={sender} text={fill(custom[n.type] ?? n.template)} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Regras de envio">
        <div className="flex flex-col gap-3 text-sm text-text">
          <label className="flex items-center justify-between gap-3">
            Não perturbe (só automáticos)
            <span className="flex gap-1">
              <input className="w-20 rounded border border-border-strong px-2" defaultValue={TENANT.dnd.from} />
              às
              <input className="w-20 rounded border border-border-strong px-2" defaultValue={TENANT.dnd.to} />
            </span>
          </label>
          <label className="flex items-center justify-between gap-3">
            Fuso horário
            <span className="text-text-muted">Brasília (America/Sao_Paulo)</span>
          </label>
          <label className="flex items-center justify-between gap-3">
            Pausar automáticos de alunos inadimplentes
            <Switch label="Pausar inadimplentes" checked={TENANT.pauseOverdue} onChange={() => undefined} />
          </label>
        </div>
      </Card>

      <Card
        title={showAll ? 'Mensagens' : 'Últimas mensagens'}
        actions={
          <button type="button" className="text-sm text-primary underline" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Mostrar menos' : 'Ver todas'}
          </button>
        }
      >
        {showAll && (
          <div className="flex flex-wrap gap-2 text-sm">
            {['Período: 7 dias', 'Status: todos', 'Tipo: todos', 'Aluno', 'Auto/manual', 'Remetente', 'Direção'].map(
              (f) => (
                <span key={f} className="rounded-full border border-border-strong px-3 py-1 text-text">
                  {f} ▾
                </span>
              ),
            )}
            <button type="button" className="ml-auto underline">
              Recarregar
            </button>
          </div>
        )}
        <ul className="flex flex-col divide-y divide-border">
          {list.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="w-24 shrink-0 text-text-muted">{m.at}</span>
              <span className="flex-1 text-text">
                {m.direction === 'in' ? '← ' : m.direction === 'event' ? '• ' : '→ '}
                {clientName(m.clientId)} · {TYPE_LABEL[m.type]}
                {m.reason && <span className="block text-xs text-text-muted">{m.reason}</span>}
              </span>
              <StatusPill status={m.status} />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function ClientTab({ sender }: { sender: SenderKind }) {
  const c = CLIENTS[1]!;
  const [authorized, setAuthorized] = useState(true);
  const timeline = MESSAGES.filter((m) => m.clientId === c.id);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="py-2 text-2xl font-bold text-text">{c.name}</h1>
      <div className="flex gap-1 overflow-x-auto border-b border-border text-sm">
        {['Dados', 'Modalidade', 'Plano', 'Acessos', 'Link e PIN', 'LGPD', 'WhatsApp'].map((t) => (
          <span
            key={t}
            className={cn(
              'border-b-2 px-3 py-2',
              t === 'WhatsApp' ? 'border-primary font-medium text-primary' : 'border-transparent text-text-muted',
            )}
          >
            {t}
          </span>
        ))}
      </div>
      <Card title="Autorização">
        <label className="flex items-start gap-3 text-sm text-text">
          <input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} />
          <span>
            O aluno autorizou receber mensagens de WhatsApp de {TENANT.whatsappName} no número {c.phone}.{' '}
            <a className="underline">Ler o termo</a>
          </span>
        </label>
        <p className="text-xs text-text-muted">
          {c.confirmedOnLink ? 'Confirmado pelo aluno no link.' : 'O aluno ainda não confirmou no link.'} Status:{' '}
          {WA_STATE_LABEL[c.wa]}.
        </p>
      </Card>
      <Card title="O que ele recebe">
        {NOTIFICATIONS.map((n) => (
          <label key={n.type} className="flex items-center justify-between text-sm text-text">
            {n.label}
            <Switch label={n.label} checked={!c.off.includes(n.type)} onChange={() => undefined} />
          </label>
        ))}
      </Card>
      <Card
        title="Histórico"
        actions={
          <button type="button" className="rounded-card bg-primary px-3 py-1.5 text-sm font-semibold text-primary-fg">
            Enviar agora…
          </button>
        }
      >
        <ul className="flex flex-col gap-2">
          {timeline.map((m) => (
            <li key={m.id} className="flex flex-col gap-1 rounded-card border border-border p-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-text">
                  {TYPE_LABEL[m.type]} · {m.at}
                </span>
                {m.direction !== 'event' && <StatusPill status={m.status} />}
              </div>
              <p className="text-text-muted">{m.direction === 'event' ? m.text : m.reason ?? m.text.slice(0, 80) + '…'}</p>
              {m.status === 'cancelled' && (
                <button type="button" className="self-start text-xs underline">
                  Reenviar
                </button>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-text-muted">Remetente atual: {sender === 'platform' ? 'bot da PersonalLife' : 'seu número'}.</p>
      </Card>
    </div>
  );
}
