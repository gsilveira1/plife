/**
 * PROTOTYPE variant C, "Assistente + conversas": no new menu item. The dashboard shows a WhatsApp card:
 * a step-by-step setup until it is done, then status (cota, problemas). Setup ends with authorizing the
 * students in bulk. History reads like WhatsApp itself: one conversation per student, with the status
 * and consent events inside the thread.
 */
import { useState } from 'react';
import { cn } from '../../utils/cn.ts';
import {
  CLIENTS,
  MESSAGES,
  NOTIFICATIONS,
  STATUS_LABEL,
  TENANT,
  TYPE_LABEL,
  WA_STATE_LABEL,
  fill,
  problemCount,
  type NotificationType,
  type OwnStatus,
  type SenderKind,
} from './mock.ts';
import { Bubble, Card, Note, PairingFlow, QuotaBar, SimNav, StatusPill, Switch } from './ui.tsx';

export const name = 'Assistente + conversas';

type Screen = 'dash' | 'setup' | 'chats';

export function VariantC() {
  const [screen, setScreen] = useState<Screen>('dash');
  const [done, setDone] = useState(false);
  const [sender, setSender] = useState<SenderKind>('platform');
  const [own, setOwn] = useState<OwnStatus>('none');
  return (
    <div className="flex flex-col gap-4">
      <SimNav
        note="igual ao de hoje. O WhatsApp aparece no Painel (cartão) e em Alunos › Conversas."
        current={screen === 'setup' ? 'dash' : screen}
        onGo={(k) => setScreen(k as Screen)}
        items={[
          { key: 'dash', label: 'Painel', badge: done ? problemCount() : undefined },
          { key: 'chats', label: 'Alunos' },
          { key: 'plans', label: 'Planos', inert: true },
          { key: 'sheets', label: 'Fichas', inert: true },
          { key: 'ex', label: 'Exercícios', inert: true },
          { key: 'account', label: 'Conta', inert: true },
        ]}
      />
      {screen === 'dash' && (
        <Dash done={done} onSetup={() => setScreen('setup')} onChats={() => setScreen('chats')} onReset={() => setDone(false)} />
      )}
      {screen === 'setup' && (
        <Setup
          sender={sender}
          setSender={setSender}
          own={own}
          setOwn={setOwn}
          onFinish={() => {
            setDone(true);
            setScreen('dash');
          }}
        />
      )}
      {screen === 'chats' && <Chats sender={sender} />}
    </div>
  );
}

function Dash({
  done,
  onSetup,
  onChats,
  onReset,
}: {
  done: boolean;
  onSetup: () => void;
  onChats: () => void;
  onReset: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="py-2 text-2xl font-bold text-text">Painel</h1>
      {!done ? (
        <Card title="Avise seus alunos pelo WhatsApp">
          <p className="text-sm text-text-muted">
            A PersonalLife manda a anamnese, o link e a ficha nova para seus alunos, em seu nome. Leva 3 minutos.
          </p>
          <ol className="flex flex-col gap-1 text-sm text-text">
            <li>○ 1. Escolher quem envia</li>
            <li>○ 2. Revisar as mensagens</li>
            <li>○ 3. Marcar quem autorizou</li>
          </ol>
          <button
            type="button"
            onClick={onSetup}
            className="min-h-11 self-start rounded-card bg-primary px-4 font-semibold text-primary-fg"
          >
            Começar
          </button>
        </Card>
      ) : (
        <Card
          title="WhatsApp"
          actions={
            <button type="button" className="text-sm underline" onClick={onSetup}>
              Ajustes
            </button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <p className="text-xs text-text-muted">Ativo</p>
              <p className="font-semibold text-success">● Bot da PersonalLife</p>
            </div>
            <button type="button" onClick={onChats} className="rounded-card bg-danger-soft p-2 text-left text-danger-soft-fg">
              <p className="text-xs">Com problema (7 dias)</p>
              <p className="text-xl font-bold">{problemCount()} › ver</p>
            </button>
            <QuotaBar compact />
          </div>
          <p className="text-sm text-text-muted">Elisa Prado: número sem WhatsApp. Fábio Nunes: ficha nova bloqueada (sem PIN).</p>
          <button type="button" onClick={onReset} className="self-start text-xs text-text-muted underline">
            (protótipo) voltar ao estado “não configurado”
          </button>
        </Card>
      )}
      <div className="grid gap-3 opacity-50 sm:grid-cols-2">
        <Card title="Treinos de hoje">…</Card>
        <Card title="Anamneses pendentes">…</Card>
      </div>
    </div>
  );
}

function Setup({
  sender,
  setSender,
  own,
  setOwn,
  onFinish,
}: {
  sender: SenderKind;
  setSender: (s: SenderKind) => void;
  own: OwnStatus;
  setOwn: (s: OwnStatus) => void;
  onFinish: () => void;
}) {
  const [step, setStep] = useState(1);
  const [enabled, setEnabled] = useState<Record<NotificationType, boolean>>({
    anamnesis: true,
    clientLink: true,
    newSheet: true,
    anamnesisReminder: true,
  });
  const [i, setI] = useState(0);
  const [auth, setAuth] = useState<Record<string, boolean>>(
    Object.fromEntries(CLIENTS.map((c) => [c.id, c.wa === 'authorized'])),
  );
  const n = NOTIFICATIONS[i]!;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex items-center gap-2 py-2">
        {[1, 2, 3].map((s) => (
          <div key={s} className={cn('h-1.5 flex-1 rounded-full', s <= step ? 'bg-primary' : 'bg-surface-sunken')} />
        ))}
      </div>
      {step === 1 && (
        <>
          <h1 className="text-2xl font-bold text-text">Quem envia as mensagens?</h1>
          {(['platform', 'own'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setSender(k)}
              className={cn(
                'flex flex-col gap-1 rounded-card border-2 p-4 text-left',
                sender === k ? 'border-primary bg-primary-soft' : 'border-border bg-surface-raised',
              )}
            >
              <span className="text-lg font-semibold text-text">
                {k === 'platform' ? '🤖 Bot da PersonalLife (recomendado)' : '📱 Meu próprio número'}
              </span>
              <span className="text-sm text-text-muted">
                {k === 'platform'
                  ? `Funciona agora. Seus alunos veem “${TENANT.whatsappName}” no começo da mensagem. ${TENANT.quota} mensagens por mês no seu plano.`
                  : 'Seus alunos recebem do seu WhatsApp. Você escreve os textos. Precisa deixar o celular conectado.'}
              </span>
            </button>
          ))}
          {sender === 'own' && own !== 'connected' && <PairingFlow onConnected={() => setOwn('connected')} />}
          <Next onClick={() => setStep(2)} disabled={sender === 'own' && own !== 'connected'} />
        </>
      )}
      {step === 2 && (
        <>
          <h1 className="text-2xl font-bold text-text">
            Mensagem {i + 1} de {NOTIFICATIONS.length}: {n.label}
          </h1>
          <p className="text-sm text-text-muted">{n.trigger}. Também dá para mandar na hora, pelo botão “Enviar por WhatsApp”.</p>
          <Bubble sender={sender} text={fill(n.template)} />
          <label className="flex items-center justify-between rounded-card border border-border bg-surface-raised p-3 text-text">
            Enviar automaticamente
            <Switch label={n.label} checked={enabled[n.type]} onChange={(v) => setEnabled({ ...enabled, [n.type]: v })} />
          </label>
          {sender === 'own' && <button className="self-start text-sm underline">Escrever do meu jeito</button>}
          <div className="flex justify-between">
            <button type="button" disabled={i === 0} onClick={() => setI(i - 1)} className="underline disabled:opacity-40">
              ← Anterior
            </button>
            {i < NOTIFICATIONS.length - 1 ? (
              <button type="button" onClick={() => setI(i + 1)} className="font-semibold text-primary underline">
                Próxima mensagem →
              </button>
            ) : (
              <Next onClick={() => setStep(3)} />
            )}
          </div>
        </>
      )}
      {step === 3 && (
        <>
          <h1 className="text-2xl font-bold text-text">Quem autorizou receber WhatsApp?</h1>
          <Note>
            Marque só quem disse que pode receber. Na primeira vez que abrir o link, o aluno confirma ou recusa.
          </Note>
          <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface-raised">
            {CLIENTS.map((c) => (
              <li key={c.id} className="flex items-center gap-3 p-3 text-sm">
                <input
                  type="checkbox"
                  checked={auth[c.id]}
                  disabled={c.wa === 'optedOut' || c.wa === 'noPhone'}
                  onChange={(e) => setAuth({ ...auth, [c.id]: e.target.checked })}
                />
                <span className="flex-1 text-text">
                  {c.name}
                  <span className="block text-xs text-text-muted">{c.phone ?? 'sem telefone, edite o cadastro'}</span>
                </span>
                {(c.wa === 'optedOut' || c.status === 'OVERDUE') && (
                  <span className="text-xs text-text-muted">
                    {c.wa === 'optedOut' ? WA_STATE_LABEL.optedOut : 'Inadimplente: só manual'}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <button type="button" onClick={onFinish} className="min-h-11 rounded-card bg-primary px-4 font-semibold text-primary-fg">
            Ligar WhatsApp ({Object.values(auth).filter(Boolean).length} alunos)
          </button>
          <p className="text-xs text-text-muted">Não perturbe 21h–8h e pausa de inadimplentes já vêm ligados. Mude em Ajustes.</p>
        </>
      )}
    </div>
  );
}

function Next({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="min-h-11 self-end rounded-card bg-primary px-4 font-semibold text-primary-fg disabled:opacity-50"
    >
      Continuar
    </button>
  );
}

function Chats({ sender }: { sender: SenderKind }) {
  const [sel, setSel] = useState('c2');
  const c = CLIENTS.find((x) => x.id === sel)!;
  const thread = MESSAGES.filter((m) => m.clientId === sel).slice().reverse();
  return (
    <div className="flex flex-col gap-3">
      <h1 className="py-2 text-2xl font-bold text-text">Alunos › Conversas</h1>
      <div className="grid min-h-[480px] overflow-hidden rounded-card border border-border md:grid-cols-[260px_1fr]">
        <ul className="flex flex-col divide-y divide-border bg-surface-raised">
          {CLIENTS.map((x) => {
            const last = MESSAGES.find((m) => m.clientId === x.id);
            return (
              <li key={x.id}>
                <button
                  type="button"
                  onClick={() => setSel(x.id)}
                  className={cn('flex w-full flex-col p-3 text-left text-sm', sel === x.id && 'bg-primary-soft')}
                >
                  <span className="flex justify-between font-medium text-text">
                    {x.name}
                    {last && ['failed', 'blocked'].includes(last.status) && <span className="text-danger">!</span>}
                  </span>
                  <span className="truncate text-xs text-text-muted">
                    {last ? `${TYPE_LABEL[last.type]} · ${STATUS_LABEL[last.status]}` : WA_STATE_LABEL[x.wa]}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-col bg-[#efeae2] dark:bg-[#0b141a]">
          <div className="flex items-center justify-between gap-2 bg-surface-raised p-3">
            <div>
              <p className="font-semibold text-text">{c.name}</p>
              <p className="text-xs text-text-muted">
                {c.phone ?? 'sem telefone'} · {WA_STATE_LABEL[c.wa]}
                {c.off.length > 0 && ` · não recebe: ${c.off.map((t) => TYPE_LABEL[t].toLowerCase()).join(', ')}`}
              </p>
            </div>
            <button type="button" className="text-sm underline">
              Preferências
            </button>
          </div>
          <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-3">
            {thread.length === 0 && <p className="m-auto text-sm text-text-muted">Nenhuma mensagem ainda.</p>}
            {thread.map((m) =>
              m.direction === 'event' ? (
                <p key={m.id} className="mx-auto rounded-full bg-surface-raised px-3 py-1 text-xs text-text-muted">
                  {m.at} · {m.text}
                </p>
              ) : (
                <div
                  key={m.id}
                  className={cn(
                    'flex max-w-[80%] flex-col gap-1 rounded-lg p-2 text-sm shadow',
                    m.direction === 'in'
                      ? 'self-start bg-white text-[#111b21] dark:bg-[#202c33] dark:text-[#e9edef]'
                      : 'self-end bg-[#d9fdd3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]',
                  )}
                >
                  {m.direction === 'out' && (
                    <span className="text-xs font-semibold">
                      {TYPE_LABEL[m.type]} · {m.mode === 'auto' ? 'automática' : 'manual'}
                    </span>
                  )}
                  <span className="whitespace-pre-wrap">{m.text}</span>
                  <span className="flex items-center justify-end gap-2 text-xs">
                    {m.reason && <em>{m.reason}</em>}
                    {m.at} {m.direction === 'out' && <StatusPill status={m.status} />}
                  </span>
                  {['failed', 'blocked', 'cancelled'].includes(m.status) && (
                    <button className="self-end text-xs underline">Reenviar</button>
                  )}
                </div>
              ),
            )}
          </div>
          <div className="flex gap-2 bg-surface-raised p-2">
            <select className="flex-1 rounded-card border border-border-strong bg-surface-raised px-2 text-sm">
              {NOTIFICATIONS.map((n) => (
                <option key={n.type}>Enviar: {n.label}</option>
              ))}
            </select>
            <button type="button" className="rounded-card bg-primary px-3 py-2 text-sm font-semibold text-primary-fg">
              Enviar
            </button>
          </div>
          <p className="bg-surface-raised px-3 pb-2 text-xs text-text-muted">
            {sender === 'platform'
              ? 'No bot da PersonalLife não dá para escrever texto livre: só as mensagens do catálogo.'
              : 'Pelo seu número.'}
          </p>
        </div>
      </div>
    </div>
  );
}
