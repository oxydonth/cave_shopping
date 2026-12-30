import { t, type MessageKey } from '../i18n/index.ts';

/** Stands where a later package puts its screen. */
export function Placeholder({ titleKey }: { titleKey: MessageKey }) {
  return (
    <section>
      <h1>{t(titleKey)}</h1>
      <p>{t('app.placeholder')}</p>
    </section>
  );
}
