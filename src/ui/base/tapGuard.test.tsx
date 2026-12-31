// @vitest-environment jsdom
// The second of two quick taps in one place counts only on the same, unchanged control.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installTapGuard, TAP_MS, TAP_PX, WOBBLE_PX } from './tapGuard.ts';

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

  it('takes no tap on what appeared by itself, until it has been there a moment', async () => {
    function Slow() {
      const [built, setBuilt] = useState(false);
      return (
        <>
          <button onClick={() => setTimeout(() => setBuilt(true), 900)}>Build</button>
          {built && (
            <section>
              <button onClick={() => counted('use')}>Use</button>
            </section>
          )}
        </>
      );
    }
    render(<Slow />);
    tap('Build', { wait: TAP_MS });
    await act(async () => void (await vi.advanceTimersByTimeAsync(900)));
    expect(tap('Use', { x: 300, wait: 60 })).toBe(false);
    // Seen only after a moment without a tap on it.
    expect(tap('Use', { x: 300, wait: TAP_MS - 1 })).toBe(false);
    expect(tap('Use', { x: 300, wait: 2 })).toBe(false);
    tap('Use', { x: 300, wait: TAP_MS });
    expect(taps()).toEqual(['use']);
  });

  it('takes no tap on what says it was waited for, also amid impatient taps', async () => {
    function Waited() {
      const [built, setBuilt] = useState(false);
      return (
        <>
          <button onClick={() => setTimeout(() => setBuilt(true), 900)}>Build</button>
          <p>Planning</p>
          {built && (
            <button data-late onClick={() => counted('use')}>
              Use
            </button>
          )}
        </>
      );
    }
    render(<Waited />);
    tap('Build', { wait: TAP_MS });
    tap('Planning', { x: 300, wait: 850 });
    await act(async () => void (await vi.advanceTimersByTimeAsync(50)));
    expect(tap('Use', { x: 500, wait: 300 })).toBe(false);
    tap('Use', { x: 500, wait: TAP_MS });
    expect(taps()).toEqual(['use']);
  });

  it('takes a tap at once on what a tap or a key brought up, and on the first page', async () => {
    function Quick() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(!open)}>Open</button>
          {open && <button onClick={() => counted('inside')}>Inside</button>}
        </>
      );
    }
    render(<Quick />);
    await act(async () => {});
    tap('Open', { wait: TAP_MS });
    await act(async () => {});
    tap('Inside', { x: 300, wait: 60 });
    tap('Open', { wait: TAP_MS });
    await act(async () => {});
    tap('Open', { wait: TAP_MS, detail: 0 });
    await act(async () => {});
    tap('Inside', { x: 300, wait: 60 });
    expect(taps()).toEqual(['inside', 'inside']);
  });

  it('forgets the last tap when the finger scrolls, but not when it wobbles', () => {
    render(<Buttons />);
    const finger = (clientY: number) => ({ touches: [{ clientX: 100, clientY }] });
    const move = (by: number) => {
      fireEvent.touchStart(document.body, finger(300));
      fireEvent.touchMove(document.body, finger(300 - by));
    };
    tap('Plain', { wait: TAP_MS });
    move(WOBBLE_PX);
    tap('Other', { wait: 100 });
    expect(taps()).toEqual(['plain']);
    move(WOBBLE_PX + 1);
    tap('Other', { wait: 100 });
    fireEvent.wheel(document.body);
    tap('Plain', { wait: 100 });
    expect(taps()).toEqual(['plain', 'other', 'plain']);
  });

  it('counts a tap on a neighbouring row only if the row stood there at the first tap', () => {
    const row = (name: string) => (
      <li>
        <button onClick={() => counted(name)}>{name}</button>
      </li>
    );
    render(
      <>
        <ul>
          {row('First')}
          {row('Second')}
        </ul>
        <button onClick={() => counted('outside')}>Outside</button>
      </>,
    );
    const second = screen.getByRole('button', { name: 'Second' });
    const at = (y: number) =>
      vi.spyOn(second, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, y, 100, 56));
    at(56);
    tap('First', { wait: TAP_MS });
    tap('Second');
    tap('Outside');
    expect(taps()).toEqual(['First', 'Second']);
    // The second row moves up under the finger, after the tap on the first.
    tap('First', { wait: TAP_MS });
    at(0);
    tap('Second');
    expect(taps()).toEqual(['First', 'Second', 'First']);
  });

  it('never stops the keyboard or a screen reader', () => {
    render(<Buttons />);
    tap('Plain', { wait: TAP_MS });
    tap('Other', { detail: 0 });
    expect(taps()).toEqual(['plain', 'other']);
  });
});
