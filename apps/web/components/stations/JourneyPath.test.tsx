/** @jest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { ClinicStation, StationVisit } from '@/lib/stations';
import { JourneyPath } from './JourneyPath';

jest.mock('lucide-react', () => ({
  Check: () => null,
  CornerDownRight: () => null,
  MapPin: () => null,
  SkipForward: () => null,
}));

const station = (id: string, name: string, sortOrder: number, kind = 'VITALS', active = true) =>
  ({ id, name, sortOrder, kind, active }) as unknown as ClinicStation;
const stations = [
  station('reg', 'Registration', 0, 'REGISTRATION'),
  station('bp', 'Blood pressure', 1),
  station('eye', 'Eye station', 2, 'EYE', false),
  station('glu', 'Glucose testing', 3),
  station('rev', 'Review', 4, 'REVIEW'),
];
const visit = (at: ClinicStation, previous: StationVisit['previous']) =>
  ({ station: at, previous }) as unknown as StationVisit;
const prev = (at: ClinicStation, status?: 'COMPLETED' | 'SKIPPED') =>
  ({
    station: at,
    status,
    completedBy: null,
    completedAt: null,
    handoffNote: null,
  }) as StationVisit['previous'];

function text(element: ReturnType<typeof createElement>) {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() => root.render(element));
  const list = host.querySelector('ol');
  const result = {
    rows: [...host.querySelectorAll('li')].map((li) => li.textContent),
    label: list?.getAttribute('aria-label'),
  };
  act(() => root.unmount());
  return result;
}

test('shows the recorded stop, this station and the default next active station', () => {
  const { rows, label } = text(
    createElement(JourneyPath, { visit: visit(stations[1], prev(stations[0])), stations }),
  );
  // The inactive eye station is passed over, as the server's default rule does.
  expect(rows).toEqual(['RegistrationDone', 'Blood pressureHere now', 'Glucose testingThen']);
  expect(label).toBe('Journey: Registration done, here for Blood pressure, then Glucose testing');
});

test('a skipped stop says skipped, and a first stop shows nothing before it', () => {
  expect(
    text(
      createElement(JourneyPath, {
        visit: visit(stations[3], prev(stations[1], 'SKIPPED')),
        stations,
      }),
    ).rows[0],
  ).toBe('Blood pressureSkipped');
  expect(
    text(createElement(JourneyPath, { visit: visit(stations[0], null), stations })).rows[0],
  ).toBe('RegistrationHere now');
});

test('review closes the session, so it offers no next station', () => {
  const { rows, label } = text(
    createElement(JourneyPath, { visit: visit(stations[4], prev(stations[3])), stations }),
  );
  expect(rows).toHaveLength(2);
  expect(label).toContain('review ends the session');
});
