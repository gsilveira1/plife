/** PROTOTYPE (throwaway): in-memory Aviso state + the controls that simulate events. */
import { useState } from 'react';
import { INITIAL, META, type Aviso } from './mock.ts';

export function useAvisos() {
  const [avisos, setAvisos] = useState<Aviso[]>(INITIAL);
  const [last, setLast] = useState('nenhuma');
  const sorted = [...avisos].sort((a, b) => Number(a.resolved) - Number(b.resolved) || a.ago - b.ago);
  const unread = avisos.filter((a) => !a.read && !a.resolved).length;
  return {
    avisos: sorted,
    unread,
    last,
    open(a: Aviso) {
      setAvisos((xs) => xs.map((x) => (x.id === a.id ? { ...x, read: true } : x)));
      setLast(`abriu "${META[a.type].text(a)}" → navegaria para ${META[a.type].target}`);
    },
    markAll() {
      setAvisos((xs) => xs.map((x) => ({ ...x, read: true })));
      setLast('marcou todos como lidos');
    },
    /** New occurrence on an open Aviso: counter up, unread again, to the top (#20). */
    bump() {
      setAvisos((xs) => xs.map((x) => (x.type === 'MSG_PROBLEMA' && !x.resolved ? { ...x, count: x.count + 1, read: false, ago: 0 } : x)));
      setLast('nova mensagem com problema (contador subiu, voltou a não lido)');
    },
    /** Cause disappears: stays listed as resolved, out of the counter (#20). */
    reconnect() {
      setAvisos((xs) => xs.map((x) => (x.type === 'NUMERO_DESCONECTADO' && !x.resolved ? { ...x, resolved: true } : x)));
      setLast('número reconectou (Aviso resolvido)');
    },
    reset() {
      setAvisos(INITIAL);
      setLast('reiniciado');
    },
  };
}

export type AvisosState = ReturnType<typeof useAvisos>;
