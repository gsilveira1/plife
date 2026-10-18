import { REPDB_ATTRIBUTION } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';

/** The URL of the mandatory credit (RepDB Free Tier License v1.0, term 2). */
export const REPDB_URL = 'https://repdb.co';

export interface AboutPageProps {
  version: string;
}

/**
 * The "Sobre" page (section 8.3). It has the mandatory credit "Exercise data by RepDB (repdb.co)" with a
 * visible link (license term 2). The credit text is the exact text of the license, so it stays in English.
 * Astro renders this component as static HTML (`pages/sobre.astro`), without JavaScript.
 */
export function AboutPage({ version }: AboutPageProps) {
  return (
    <main id="main" className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10">
      <a href="/" className="text-xl font-bold text-primary">
        {t('app.name')}
      </a>
      <h1 className="text-3xl font-bold text-text">{t('media.aboutTitle')}</h1>
      <p className="text-text-muted">{t('media.aboutBody')}</p>
      <section aria-labelledby="credits-title" className="flex flex-col gap-2">
        <h2 id="credits-title" className="text-xl font-semibold text-text">
          {t('media.creditsTitle')}
        </h2>
        <p className="text-text-muted">{t('media.creditsExercises')}</p>
        <p className="text-text-muted">
          {t('media.creditsLink')}{' '}
          <a
            href={REPDB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary underline"
            data-repdb-credit
          >
            {REPDB_ATTRIBUTION}
          </a>
        </p>
      </section>
      <footer className="text-sm text-text-muted">{t('app.version', { version })}</footer>
    </main>
  );
}
