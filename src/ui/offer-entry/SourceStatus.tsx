// One line for a shop: where its offers come from and how old they are.
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { useSnapshot } from '../port.ts';
import { sourceState } from './shops.ts';

export function SourceStatus({ chain, name }: { chain: string; name: string }) {
  const source = useSnapshot((s) => s.sources.find((one) => one.chain === chain));
  const state = sourceState(source, new Date());
  return (
    <p>
      {t(`offerEntry.source.${state.kind}`, {
        shop: name,
        day: 'day' in state ? formatDate(state.day, 'day') : '',
      })}
    </p>
  );
}
