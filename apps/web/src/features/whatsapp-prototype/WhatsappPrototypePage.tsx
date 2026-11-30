/**
 * PROTOTYPE (throwaway, plife #11 "Prototipar as telas de WhatsApp do tenant").
 * Three variants of the tenant's WhatsApp area, switchable via `?variant=A|B|C`. Mock data only.
 */
import { useState } from 'react';
import { PrototypeSwitcher } from '../../components/PrototypeSwitcher.tsx';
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

export function WhatsappPrototypePage() {
  const [variant, setVariant] = useState(readVariant);
  const change = (key: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('variant', key);
    window.history.replaceState(null, '', url);
    setVariant(key);
  };
  const Current = VARIANTS.find((v) => v.key === variant)!.Component;
  return (
    <div className="pb-24">
      <p className="mt-2 rounded-card bg-warning px-3 py-2 text-sm text-warning-fg">
        Protótipo descartável: dados fictícios, nada é salvo. Troque a variante na barra preta (ou ← →).
      </p>
      <div className="mt-3">
        <Current key={variant} />
      </div>
      <PrototypeSwitcher variants={VARIANTS} current={variant} onChange={change} />
    </div>
  );
}
