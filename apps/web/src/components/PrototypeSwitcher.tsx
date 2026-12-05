/**
 * PROTOTYPE tooling: floating bar that cycles `?variant=` (arrows or ← →). Never rendered in production.
 */
import { useEffect } from 'react';

export interface PrototypeSwitcherProps {
  variants: { key: string; name: string }[];
  current: string;
  onChange: (key: string) => void;
}

export function PrototypeSwitcher({ variants, current, onChange }: PrototypeSwitcherProps) {
  const index = Math.max(0, variants.findIndex((v) => v.key === current));
  const go = (delta: number) => onChange(variants[(index + delta + variants.length) % variants.length]!.key);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (import.meta.env.PROD && !import.meta.env.VITE_PROTOTYPE) return null;
  const v = variants[index]!;
  return (
    <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black px-2 py-1.5 text-sm text-white shadow-lg md:bottom-4">
      <button type="button" aria-label="Variante anterior" onClick={() => go(-1)} className="size-8 rounded-full hover:bg-white/20">
        ←
      </button>
      <span className="px-2 font-medium whitespace-nowrap">
        {v.key} ({v.name})
      </span>
      <button type="button" aria-label="Próxima variante" onClick={() => go(1)} className="size-8 rounded-full hover:bg-white/20">
        →
      </button>
    </div>
  );
}
