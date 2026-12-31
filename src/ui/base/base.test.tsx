// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakePort } from '../fake/index.tsx';
import { PortProvider } from '../port.ts';
import { ingredients, recipes } from '../fake/data.ts';
import {
  BAR_MS,
  CheckRow,
  DishName,
  hideBar,
  NumberField,
  ProductName,
  Rows,
  Screen,
  Segments,
  Sheet,
  showBar,
  Stepper,
  SyncLabel,
} from './index.ts';

afterEach(() => {
  cleanup();
  hideBar();
  vi.useRealTimers();
});

function Opener({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Sheet
        open={open}
        title="A sheet"
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
      >
        inside
      </Sheet>
    </>
  );
}

describe('Sheet', () => {
  it('is a named dialog that closes and gives the focus back', async () => {
    const user = userEvent.setup();
    render(<Opener />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog', { name: 'A sheet' });
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open' }));
  });

  it('closes on Escape through the dialog’s cancel', async () => {
    const onClose = vi.fn();
    render(<Opener onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

it('CheckRow ticks by its whole text, and its end button does not tick', async () => {
  const onChange = vi.fn();
  render(
    <Rows>
      <CheckRow title="Carrots" checked={false} onChange={onChange} end={<button>More</button>} />
    </Rows>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.click(screen.getByText('Carrots'));
  expect(onChange).toHaveBeenCalledWith(true);
});

it('Stepper names its buttons and stops at its limits', async () => {
  const onChange = vi.fn();
  render(<Stepper label="Guests" value={0} max={2} onChange={onChange} />);
  expect((screen.getByRole('button', { name: /^Less/ }) as HTMLButtonElement).disabled).toBe(true);
  await userEvent.click(screen.getByRole('button', { name: /^More.*Guests/ }));
  expect(onChange).toHaveBeenCalledWith(1);
});

it('Segments are radio buttons that the arrow keys move through', async () => {
  const onChange = vi.fn();
  render(
    <Segments
      label="Size"
      value="a"
      onChange={onChange}
      options={[
        { value: 'a', label: 'Small' },
        { value: 'b', label: 'Big' },
      ]}
    />,
  );
  screen.getByRole('radio', { name: 'Small' }).focus();
  await userEvent.keyboard('{ArrowRight}');
  expect(onChange).toHaveBeenCalledWith('b');
});

describe('NumberField', () => {
  function Reading({ onValue }: { onValue: (n: number | null) => void }) {
    const [value, setValue] = useState<number | null>(null);
    return (
      <NumberField
        label="Reads"
        kind="decimal"
        value={value}
        onChange={(n) => {
          setValue(n);
          onValue(n);
        }}
      />
    );
  }

  it('asks which number "1.500" is', async () => {
    const onValue = vi.fn();
    render(<Reading onValue={onValue} />);
    await userEvent.type(screen.getByLabelText('Reads'), '1.500');
    expect(onValue).toHaveBeenLastCalledWith(null);
    const ask = screen.getByRole('group', { name: 'Which do you mean?' });
    await userEvent.click(within(ask).getByRole('button', { name: '1500' }));
    expect(onValue).toHaveBeenLastCalledWith(1500);
    expect((screen.getByLabelText('Reads') as HTMLInputElement).value).toBe('1500');
  });

  it('says so if it is no number', async () => {
    render(<Reading onValue={() => {}} />);
    await userEvent.type(screen.getByLabelText('Reads'), 'abc');
    expect(screen.getByLabelText('Reads').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Please enter a number.')).toBeTruthy();
  });
});

describe('the bar', () => {
  const port = createFakePort();
  const inPort = (children: ReactNode) =>
    render(
      <MemoryRouter>
        <PortProvider port={port}>{children}</PortProvider>
      </MemoryRouter>,
    );

  it('is read out, offers Undo and leaves after 8 seconds, later while focused', () => {
    vi.useFakeTimers();
    inPort(<Screen title="T">x</Screen>);
    expect(screen.getByRole('status').textContent).toBe('');
    act(() => showBar({ message: 'Moved.', undo: 'op' }));
    expect(screen.getByRole('status').textContent).toContain('Moved.');
    act(() => screen.getByRole('button', { name: 'Undo' }).focus());
    act(() => void vi.advanceTimersByTime(BAR_MS * 2));
    expect(screen.getByRole('status').textContent).toContain('Moved.');
    act(() => screen.getByRole('button', { name: 'Undo' }).blur());
    act(() => void vi.advanceTimersByTime(BAR_MS - 1));
    expect(screen.getByRole('status').textContent).toContain('Moved.');
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('takes the step back, or says that it cannot', async () => {
    inPort(<Screen title="T">x</Screen>);
    await port.dispatch({ opId: 'one', kind: 'saveSettings', patch: { freezerGrams: 0 } });
    act(() => showBar({ message: 'Saved.', undo: 'one' }));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(port.getSnapshot().settings.freezerGrams).toBe(1500);

    act(() => showBar({ message: 'Saved.', undo: 'gone' }));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('status').textContent).toContain('Nothing was undone');
  });

  it('waits while a sheet opens with its title, and shows what comes up there, with Undo', async () => {
    inPort(
      <Screen title="T">
        <Opener />
      </Screen>,
    );
    await port.dispatch({ opId: 'two', kind: 'saveSettings', patch: { freezerGrams: 0 } });
    act(() => showBar({ message: 'Before.', undo: 'two' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('status').textContent).toContain('Before.');

    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const again = screen.getByRole('dialog');
    act(() => showBar({ message: 'Saved.', undo: 'two' }));
    // Once only, and inside: the page behind a modal dialog is inert.
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
    expect(within(again).getByRole('status').textContent).toContain('Saved.');
    await userEvent.click(within(again).getByRole('button', { name: 'Undo' }));
    expect(port.getSnapshot().settings.freezerGrams).toBe(1500);
    act(() => showBar({ message: 'Again.' }));
    await userEvent.click(within(again).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('status').textContent).toContain('Again.');
  });
});

it('names a Persian dish with its Latin name, and a food in German', () => {
  render(
    <>
      <p data-testid="dish">
        <DishName recipe={recipes.get('ash')!} />
      </p>
      <p>
        <ProductName ingredient={ingredients.get('carrot')} translate />
      </p>
    </>,
  );
  expect(screen.getByTestId('dish').textContent).toBe('Herb and noodle soup Ash-e Reshteh');
  expect(screen.getByText('Möhren').getAttribute('lang')).toBe('de');
});

describe('SyncLabel', () => {
  const label = (server: 'ok' | 'offline' | 'unreachable', unsent: number) =>
    render(<SyncLabel sync={{ server, unsent, lastSync: '2027-01-06T13:10:00Z' }} today="2027-01-06" />);

  it('says nothing while all is well', () => {
    expect(label('ok', 0).container.textContent).toBe('');
  });
  it('counts waiting changes', () => {
    expect(label('offline', 1).container.textContent).toBe('No internet · 1 change waiting');
  });
  it('explains an unreachable server on a tap', async () => {
    label('unreachable', 3);
    await userEvent.click(screen.getByRole('button', { name: /not reachable · 3 changes/ }));
    expect(screen.getByRole('dialog').textContent).toMatch(/Last contact: .today., .14:10.\./);
  });
});
