// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { clearCooking, writeCooking } from './index.ts';

it('forgets all cooking on this phone, and nothing else', () => {
  localStorage.setItem('cave_shopping:lang', 'en');
  writeCooking('a', 'soup', { done: [1] });
  writeCooking('b', 'stew', { done: [2] });
  clearCooking();
  expect(Object.keys(localStorage)).toEqual(['cave_shopping:lang']);
});
