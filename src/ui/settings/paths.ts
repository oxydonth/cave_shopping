import type { Id } from '../../domain/types.ts';

export const SETTINGS_PATH = '/settings';
export type PersonTopic = 'name' | 'target' | 'shares' | 'extras' | 'rules' | 'usual' | 'hidden';
export type HouseholdTopic = 'pots' | 'shopping' | 'freezer' | 'times';
export type AccountTopic = 'password' | 'sign-out' | 'delete';

export const personPath = (id: Id, topic?: PersonTopic) =>
  `${SETTINGS_PATH}/person/${encodeURIComponent(id)}${topic ? `/${topic}` : ''}`;
export const householdPath = (topic: HouseholdTopic) => `${SETTINGS_PATH}/household/${topic}`;
export const accountPath = (topic: AccountTopic) => `${SETTINGS_PATH}/account/${topic}`;
