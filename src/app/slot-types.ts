import type { ComponentType, ReactNode } from 'react';
import type { RouteObject } from 'react-router';
import type { DateStr, Id, IngredientDraft, ListItem, ScanPanel } from '../domain/types.ts';
import type { MessageKey } from '../i18n/index.ts';

export type SlotId =
  'sync' | 'ui' | 'offerEntry' | 'receipts' | 'offers' | 'stock' | 'ownRecipes' | 'progress' | 'barcode';

/** Every place a slot can put a panel, with the props the panel gets there. */
export type PanelPlaces = {
  WeekCard: { weekStart: DateStr };
  MealExtras: { recipeId: Id; date: DateStr };
  ListHeader: { weekStart: DateStr };
  ListItemExtras: { itemId: Id };
  SettingsSection: object;
  RecipeActions: { recipeId: Id };
  ListItemMenu: { item: ListItem };
  StockAdd: ScanPanel;
  IngredientPrefill: ScanPanel;
  StockUnknownItem: {
    text: string;
    packGrams?: number;
    draft?: IngredientDraft;
    onCreated(ingredientId: Id): void;
  };
};

export interface Panel<P> {
  Component: ComponentType<P>;
  /** Absent: the panel always has content. */
  useHasContent?(props: P): boolean;
}

export interface NavEntry {
  to: string;
  labelKey: MessageKey;
  icon: ReactNode;
  order: number;
  place: 'tab' | 'more';
}

export interface AppSlot {
  id: SlotId;
  routes: RouteObject[];
  nav: NavEntry[];
  panels?: { [K in keyof PanelPlaces]?: Panel<PanelPlaces[K]>[] };
  Provider?: ComponentType<{ children: ReactNode }>;
}
