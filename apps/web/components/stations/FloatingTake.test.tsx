/** @jest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { StationVisit } from '@/lib/stations';
import { FloatingTake, SWITCH_SETTLE_MS } from './FloatingTake';

jest.mock('lucide-react', () => ({ ArrowRight: () => null }));

// Synthetic visits only: the component reads names, day number and queue time.
const visit = (id: string, firstName: string, lastName: string, dayNumber: number | null) =>
  ({
    id,
    dayNumber,
    queuedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    patient: { id: `p-${id}`, firstName, lastName },
  }) as unknown as StationVisit;

const kojo = visit('v1', 'Kojo', 'Appiah', 7);
const ama = visit('v2', 'Ama', 'Mensah', null);

function setup(props: Partial<Parameters<typeof FloatingTake>[0]> = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const onTake = jest.fn();
  const render = (next: Partial<Parameters<typeof FloatingTake>[0]>) =>
    act(() =>
      root.render(
        createElement(FloatingTake, {
          visit: kojo,
          canClaim: true,
          busy: false,
          reason: null,
          error: null,
          onTake,
          ...props,
          ...next,
        }),
      ),
    );
  render({});
  const button = () => host.querySelector('button') as HTMLButtonElement;
  return { host, root, onTake, render, button };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  document.body.innerHTML = '';
});

test('names the bound patient and takes exactly that visit', () => {
  const { button, onTake } = setup();
  expect(button().textContent).toContain('Take Kojo Appiah');
  expect(button().textContent).toContain('waiting 5 min');
  act(() => button().click());
  expect(onTake).toHaveBeenCalledWith(kojo);
});

test('a changed next patient pauses the control, says so once, then takes the new patient', () => {
  const { host, button, onTake, render } = setup();
  render({ visit: ama });
  expect(button().textContent).toContain('Take Ama Mensah');
  expect(button().textContent).toContain('Next patient changed');
  expect(button().disabled).toBe(true);
  expect(host.querySelector('[aria-live="polite"]')?.textContent).toBe(
    'Next patient is now Ama Mensah.',
  );
  act(() => button().click());
  expect(onTake).not.toHaveBeenCalled();

  act(() => jest.advanceTimersByTime(SWITCH_SETTLE_MS));
  expect(button().disabled).toBe(false);
  expect(button().textContent).toContain('Waiting 5 min');
  act(() => button().click());
  expect(onTake).toHaveBeenCalledWith(ama);
});

test('a refresh that keeps the same patient never pauses or re-announces', () => {
  const { host, button, render } = setup();
  render({ visit: { ...kojo } as StationVisit });
  expect(button().disabled).toBe(false);
  expect(host.querySelector('[aria-live="polite"]')?.textContent).toBe('');
});

test('busy, blocked and refused states never offer a tap', () => {
  const { host, button, onTake, render } = setup();
  render({ busy: true });
  expect(button().textContent).toContain('Taking…');
  expect(button().disabled).toBe(true);
  render({ busy: false, canClaim: false, reason: 'Reconnect to take a patient' });
  expect(button().textContent).toContain('Reconnect to take a patient');
  act(() => button().click());
  expect(onTake).not.toHaveBeenCalled();
  render({ canClaim: true, reason: null, error: 'Esi Nyarko has already taken this patient.' });
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(
    'Not taken: Kojo Appiah. Esi Nyarko has already taken this patient.',
  );
  // The line moves on: the refusal still names the patient it was about.
  render({ visit: ama, error: 'Esi Nyarko has already taken this patient.' });
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Not taken: Kojo Appiah.');
  render({ error: null });
  expect(host.querySelector('[role="alert"]')).toBeNull();
});
