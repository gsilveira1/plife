/**
 * PROTOTYPE (throwaway, plife #23 "Prototipar o sino e a lista de Avisos").
 * Three variants of how the trainer sees Avisos, switchable via `?variant=A|B|C`. Mock data only, nothing saved.
 */
import { useState } from 'react';
import { PrototypeSwitcher } from '../../components/PrototypeSwitcher.tsx';
import { useAvisos } from './store.tsx';
import { StatePanel } from './ui.tsx';
import * as A from './VariantA.tsx';
import * as B from './VariantB.tsx';
import * as C from './VariantC.tsx';

const VARIANTS = [
  { key: 'A', name: A.name, Component: A.VariantA },
  { key: 'B', name: B.name, Component: B.VariantB },
  { key: 'C', name: C.name, Component: C.VariantC },
];

function readVariant() {
  const v = new URLSearchParams(window.location.search).get('variant') ?? 'A';
  return VARIANTS.some((x) => x.key === v) ? v : 'A';
}

export function AvisosPrototypePage() {
  const [variant, setVariant] = useState(readVariant);
  const s = useAvisos();
  const change = (key: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('variant', key);
    window.history.replaceState(null, '', url);
    setVariant(key);
  };
  const Current = VARIANTS.find((v) => v.key === variant)!.Component;
  return (
    <>
      <p className="bg-warning px-3 py-1 text-center text-xs text-warning-fg">
        Protótipo descartável: dados fictícios, nada é salvo. Troque a variante na barra preta (ou ← →).
      </p>
      <Current key={variant} s={s} />
      <StatePanel s={s} />
      <PrototypeSwitcher variants={VARIANTS} current={variant} onChange={change} />
    </>
  );
}
