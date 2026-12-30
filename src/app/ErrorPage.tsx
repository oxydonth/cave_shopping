import { t } from '../i18n/index.ts';

export function ErrorPage() {
  return (
    <section role="alert">
      <h1>{t('app.error')}</h1>
      <button type="button" onClick={() => location.reload()}>
        {t('app.reload')}
      </button>
    </section>
  );
}
