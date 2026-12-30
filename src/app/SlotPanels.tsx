import { useContext, type ComponentType, type ReactElement } from 'react';
import { SlotsContext } from './slot-context.ts';
import type { Panel, PanelPlaces } from './slot-types.ts';

/** The panels of a place that have content, in registry order. */
export function usePanels<K extends keyof PanelPlaces>(place: K, props: PanelPlaces[K]): ReactElement[] {
  const found: ReactElement[] = [];
  for (const slot of useContext(SlotsContext)) {
    const panels = (slot.panels?.[place] ?? []) as Panel<PanelPlaces[K]>[];
    for (const [index, panel] of panels.entries()) {
      // The registry is a fixed list, so every render calls the same hooks in the same order.
      const hasContent = panel.useHasContent?.(props) ?? true;
      if (!hasContent) continue;
      const Component = panel.Component as ComponentType<object>;
      found.push(<Component key={`${place}-${slot.id}-${index}`} {...(props as object)} />);
    }
  }
  return found;
}

/** All panels of a place. Use one instance per place: give it `key={place}` if the place can change. */
export function SlotPanels<K extends keyof PanelPlaces>({
  place,
  props,
}: {
  place: K;
  props: PanelPlaces[K];
}) {
  return <>{usePanels(place, props)}</>;
}
