// The shops of the household (WP-7, "In the app"): the only place where they are edited. "Build a
// week" compares those that are on.
import { useState } from 'react';
import type { OfferSource, Shop, Write } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { rowId } from '../../sync/ids.ts';
import { Button, CheckRow, Field, Row, Rows, Screen } from '../base/index.ts';
import { usePort, useSnapshot } from '../port.ts';
import { save } from '../week/index.ts';
import styles from './offerEntry.module.css';
import { activeShops, MOST_ON, READ_SHOPS, shopKey } from './shops.ts';
import { SHOPS_PATH } from './paths.ts';
import { SourceStatus } from './SourceStatus.tsx';

const BRANCH = /^DE\d{4}$/;

interface Patch {
  name?: string;
  enabled?: boolean;
  reader?: 'auto' | 'manual';
  hasCard?: boolean;
  hasApp?: boolean;
  branchCode?: string;
  resumedAt?: string;
}

const write = (chain: string, patch: Patch): Write => ({
  table: 'chains',
  id: rowId('chains', { slug: chain }),
  patch: { slug: chain, ...patch },
});

function useStore() {
  const port = usePort();
  return (chain: string, patch: Patch) =>
    save(port, { kind: 'rows', puts: [write(chain, patch)] }, t('offerEntry.saved'));
}

/** The Kaufland branch whose offers are read. */
function Branch({ source, onSave }: { source: OfferSource | undefined; onSave: (code: string) => void }) {
  const [text, setText] = useState(source?.branchCode ?? '');
  const [wrong, setWrong] = useState(false);
  const submit = () => {
    const code = text.trim().toUpperCase();
    setWrong(!BRANCH.test(code));
    if (BRANCH.test(code)) onSave(code);
  };
  return (
    <form
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Field
        label={t('offerEntry.branch')}
        value={text}
        onChange={setText}
        hint={t('offerEntry.branchHint')}
        error={wrong ? t('offerEntry.branchWrong') : undefined}
        maxLength={6}
        autoCapitalize="characters"
        autoComplete="off"
      />
      <Button type="submit">{t('offerEntry.branchSave')}</Button>
    </form>
  );
}

function ShopSection({
  shop,
  isKnown,
  isFull,
}: {
  shop: Shop;
  /** Stored, and not only offered here to be switched on. */
  isKnown: boolean;
  isFull: () => void;
}) {
  const store = useStore();
  const source = useSnapshot((s) => s.sources.find((one) => one.chain === shop.chain));
  const onCount = useSnapshot((s) => s.shops.filter((one) => one.isOn).length);
  const hasReader = READ_SHOPS.some((one) => one.chain === shop.chain);
  const isRefused = source?.state === 'refused' && !source.enabled && source.mode === 'auto';

  const switchOn = (on: boolean) => {
    if (on && onCount >= MOST_ON) return isFull();
    void store(shop.chain, {
      enabled: on,
      // The first time: the shop with all that is known of it.
      ...(!isKnown && {
        name: shop.name,
        reader: hasReader ? 'auto' : 'manual',
        hasCard: false,
        hasApp: false,
      }),
    });
  };

  return (
    <section className={styles.section} aria-label={shop.name}>
      <h2>
        <bdi dir="auto">{shop.name}</bdi>
      </h2>
      <Rows>
        <CheckRow title={t('offerEntry.here')} checked={shop.isOn} struck={false} onChange={switchOn} />
        {shop.isOn && (
          <>
            <CheckRow
              title={t('offerEntry.card')}
              checked={shop.hasCard}
              struck={false}
              onChange={(hasCard) => void store(shop.chain, { hasCard })}
            />
            <CheckRow
              title={t('offerEntry.app')}
              checked={shop.hasApp}
              struck={false}
              onChange={(hasApp) => void store(shop.chain, { hasApp })}
            />
            {hasReader && (
              <CheckRow
                title={t('offerEntry.auto')}
                detail={t('offerEntry.autoNote')}
                checked={source?.mode === 'auto'}
                struck={false}
                onChange={(auto) => void store(shop.chain, { reader: auto ? 'auto' : 'manual' })}
              />
            )}
          </>
        )}
      </Rows>
      {shop.isOn && shop.chain === 'kaufland' && source?.mode === 'auto' && (
        <Branch source={source} onSave={(branchCode) => void store(shop.chain, { branchCode })} />
      )}
      {shop.isOn && <SourceStatus chain={shop.chain} name={shop.name} />}
      {shop.isOn && isRefused && (
        <Button onClick={() => void store(shop.chain, { resumedAt: new Date().toJSON() })}>
          {t('offerEntry.resume')}
        </Button>
      )}
    </section>
  );
}

export function ShopsScreen() {
  const port = usePort();
  const shops = useSnapshot((s) => s.shops);
  const [name, setName] = useState('');
  const [full, setFull] = useState(false);

  // The shops with a reader are offered to everybody, the household's own after them.
  const rows = [
    ...READ_SHOPS.map(({ chain, name }) => {
      const stored = shops.find((one) => one.chain === chain);
      return {
        shop: stored ?? { chain, name, isOn: false, hasCard: false, hasApp: false },
        isKnown: !!stored,
      };
    }),
    ...shops
      .filter((shop) => !READ_SHOPS.some((one) => one.chain === shop.chain))
      .sort((a, b) => (a.chain < b.chain ? -1 : 1))
      .map((shop) => ({ shop, isKnown: true })),
  ];
  const onCount = shops.filter((one) => one.isOn).length;

  const add = async () => {
    const given = name.trim();
    if (!given) return;
    const chain = shopKey(given);
    const old = rows.find((row) => row.shop.chain === chain);
    if (!old?.shop.isOn && onCount >= MOST_ON) return setFull(true);
    // A name that gives a key there is opens that shop.
    const patch: Patch = old?.isKnown
      ? { enabled: true }
      : { name: old?.shop.name ?? given, enabled: true, reader: 'manual', hasCard: false, hasApp: false };
    const change = { kind: 'rows' as const, puts: [write(chain, patch)] };
    if (await save(port, change, t('offerEntry.saved'))) setName('');
  };

  return (
    <Screen title={t('offerEntry.shops')} back="/settings">
      <p>{t('offerEntry.intro', { most: MOST_ON })}</p>
      {onCount > MOST_ON && <p role="alert">{t('offerEntry.tooMany', { most: MOST_ON })}</p>}
      {full && onCount >= MOST_ON && <p role="alert">{t('offerEntry.full', { most: MOST_ON })}</p>}
      {rows.map(({ shop, isKnown }) => (
        <ShopSection key={shop.chain} shop={shop} isKnown={isKnown} isFull={() => setFull(true)} />
      ))}
      <form
        className={styles.section}
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <h2>{t('offerEntry.add')}</h2>
        <Field label={t('offerEntry.name')} value={name} onChange={setName} dir="auto" maxLength={40} />
        <Button type="submit" disabled={!name.trim()}>
          {t('offerEntry.addDo')}
        </Button>
      </form>
    </Screen>
  );
}

/** In the settings: which shops are on, and the way to the page that chooses them. */
export function ShopsSetting() {
  const shops = useSnapshot((s) => s.shops);
  const names = activeShops(shops).map((shop) => shop.name);
  return (
    <section className={styles.section}>
      <h2>{t('offerEntry.shops')}</h2>
      <Rows>
        <Row
          title={t('offerEntry.yours')}
          detail={names.length ? names.join(', ') : t('offerEntry.none')}
          to={SHOPS_PATH}
        />
      </Rows>
    </section>
  );
}
