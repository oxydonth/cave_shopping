// @vitest-environment jsdom
// The second of two quick taps in one place counts only on the same, unchanged control.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installTapGuard, TAP_MS, TAP_PX } from './tapGuard.ts';

let remove = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  remove = installTapGuard();
});
afterEach(() => {
  remove();
  cleanup();
  vi.useRealTimers();
});

const counted = vi.fn();
function Buttons() {
  const [used, setUsed] = useState(false);
  const [open, setOpen] = useState(false);
  const [ticked, setTicked] = useState(false);
  return (
    <>
      <button onClick={() => counted('plain')}>Plain</button>
      <button onClick={() => counted('other')}>Other</button>
      <button
        onClick={() => {
          counted(used ? 'replace' : 'use');
          setUsed(true);
        }}
      >
        {used ? 'Replace' : 'Use'}
      </button>
      <button
        aria-expanded={open}
        onClick={() => {
          counted('day');
          setOpen(!open);
        }}
      >
        Day
      </button>
      <a href="#/there" onClick={() => counted('link')}>
        Link
      </a>
      <label>
        <input
          type="checkbox"
          checked={ticked}
          onChange={() => {
            counted('box');
            setTicked(!ticked);
          }}
        />
        Box
      </label>
    </>
  );
}

/** A click as a finger makes it, at `x`, after `wait` ms. */
function tap(name: string | RegExp, { x = 100, wait = 200, detail = 1 } = {}) {
  vi.advanceTimersByTime(wait);
  const target = screen.queryByRole('button', { name }) ?? screen.getByText(name);
  // Through `fireEvent`, so that React has drawn before the next tap.
  return fireEvent.click(target, { detail, clientX: x, clientY: 50 });
}
const taps = () => counted.mock.calls.map(([what]) => what as string);

describe('the tap guard', () => {
  beforeEach(() => counted.mockClear());

  it('swallows a second tap on another control in the same place', () => {
    render(<Buttons />);
    tap('Plain', { wait: TAP_MS });
    expect(tap('Other', { x: 100 + TAP_PX })).toBe(false);
    expect(tap('Link')).toBe(false);
    expect(taps()).toEqual(['plain']);
  });

  it('lets taps through that are later or elsewhere', () => {
    render(<Buttons />);
    tap('Plain', { wait: TAP_MS });
    tap('Other', { x: 101 + TAP_PX });
    tap('Plain', { x: 101 + TAP_PX, wait: TAP_MS });
    expect(taps()).toEqual(['plain', 'other', 'plain']);
  });

  it('counts quick taps on the same unchanged control', () => {
    render(<Buttons />);
    tap('Plain', { wait: TAP_MS });
    tap('Plain');
    tap('Plain');
    expect(taps()).toEqual(['plain', 'plain', 'plain']);
  });

  it('swallows the second tap on a control that now means something else', () => {
    render(<Buttons />);
    tap('Use', { wait: TAP_MS });
    tap('Replace');
    tap('Day', { wait: TAP_MS });
    tap('Day');
    expect(taps()).toEqual(['use', 'day']);
    tap('Replace', { wait: TAP_MS });
    expect(taps()).toEqual(['use', 'day', 'replace']);
  });

  it('lets a second tap on a box or its label take the tick back', () => {
    render(<Buttons />);
    const box = screen.getByRole<HTMLInputElement>('checkbox');
    tap('Box', { wait: TAP_MS });
    expect(box.checked).toBe(true);
    tap('Box');
    expect(box.checked).toBe(false);
    expect(taps()).toEqual(['box', 'box']);
    expect(tap('Other')).toBe(false);
  });

  it('never stops the keyboard or a screen reader', () => {
    render(<Buttons />);
    tap('Plain', { wait: TAP_MS });
    tap('Other', { detail: 0 });
    expect(taps()).toEqual(['plain', 'other']);
  });
});
