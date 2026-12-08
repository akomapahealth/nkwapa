const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');

const { apiRequestAs } = require('../playwright/api-client');
const { storageStateFor } = require('../playwright/roles');
const { fillNationalId } = require('../playwright/register-patient');
const { readLocalTable } = require('../playwright/local-db');

/*
  Station focus (2026-12-07): a volunteer on shift works one station and holds one patient.

  Runs only in the CI step that builds with both the station workflow and station focus on. The
  other station specs run in a build without focus: they check in volunteers with no station.
*/
test.skip(
  process.env.FEATURE_STATION_WORKFLOW_ENABLED !== 'true' ||
    process.env.NEXT_PUBLIC_FEATURE_STATION_WORKFLOW_ENABLED !== 'true' ||
    process.env.FEATURE_STATION_FOCUS_ENABLED !== 'true' ||
    process.env.NEXT_PUBLIC_FEATURE_STATION_FOCUS_ENABLED !== 'true',
  'Runs only with the station workflow and station focus flags on (API and web).',
);

test.use({ storageState: storageStateFor('staff') });

async function createPatient(page) {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const lastName = `Focus-${suffix}`;
  await page.goto('/patients/new');
  await page.getByLabel('First name', { exact: true }).fill('Held');
  await page.getByLabel('Last name', { exact: true }).fill(lastName);
  await fillNationalId(page, `E2E-FOC-${suffix}`);
  await page.getByRole('button', { name: 'Create patient' }).click();
  await page.waitForURL(/\/clinics\/[^/]+\/patients\/[^/]+$/, { timeout: 20_000 });
  const [, , clinicId, , patientId] = new URL(page.url()).pathname.split('/');
  return { clinicId, patientId, name: `Held ${lastName}` };
}

async function board(clinicId) {
  const res = await apiRequestAs('volunteer', 'get', `/clinics/${clinicId}/stations/board`, {
    clinicId,
  });
  expect(res.ok(), res.text()).toBeTruthy();
  return res.json();
}

async function visitFor(clinicId, checkInId) {
  for (const station of (await board(clinicId)).stations) {
    const visit = station.visits.find((candidate) => candidate.checkInId === checkInId);
    if (visit) return { station, visit };
  }
  throw new Error(`No visit for check-in ${checkInId}`);
}

async function checkIn(clinicId, patientId) {
  const res = await apiRequestAs('staff', 'post', `/clinics/${clinicId}/checkins`, {
    clinicId,
    data: { patientId },
  });
  expect(res.ok(), res.text()).toBeTruthy();
  return res.json().id;
}

const claim = (clinicId, visitId) =>
  apiRequestAs('volunteer', 'post', `/clinics/${clinicId}/station-visits/${visitId}/claim`, {
    clinicId,
  });

test('a volunteer works one station and holds one patient at a time', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const first = await createPatient(page);
  const second = await createPatient(page);
  const { clinicId } = first;

  const shiftRes = await apiRequestAs('volunteer', 'post', `/clinics/${clinicId}/shifts/check-in`, {
    clinicId,
    data: { roleAtShift: 'VOLUNTEER' },
  });
  if (!shiftRes.ok()) expect(shiftRes.json().code).toBe('SHIFT_ALREADY_ACTIVE');
  const volunteerId = (await apiRequestAs('volunteer', 'get', '/auth/whoami')).json().userId;

  // Earlier specs may leave this volunteer holding someone; the limit would refuse every claim.
  const before = await board(clinicId);
  for (const station of before.stations) {
    for (const visit of station.visits) {
      if (visit.status === 'IN_PROGRESS' && visit.claimedBy?.id === volunteerId) {
        const released = await apiRequestAs(
          'volunteer',
          'post',
          `/clinics/${clinicId}/station-visits/${visit.id}/release`,
          { clinicId, data: { reason: 'E2E cleanup' } },
        );
        expect(released.ok(), released.text()).toBeTruthy();
      }
    }
  }
  const shift = before.onShift.find((member) => member.user.id === volunteerId);
  const previousStation = shift.stationId ?? null;
  const place = (stationId) =>
    apiRequestAs('volunteer', 'patch', `/clinics/${clinicId}/shifts/${shift.shiftId}/station`, {
      clinicId,
      data: { stationId },
    });

  const firstAt = await visitFor(clinicId, await checkIn(clinicId, first.patientId));
  const secondAt = await visitFor(clinicId, await checkIn(clinicId, second.patientId));
  const intake = firstAt.station;
  const volunteerContext = await browser.newContext({
    storageState: storageStateFor('volunteer'),
  });
  try {
    // Without a station, the volunteer cannot take anyone.
    await place(null);
    const unplaced = await claim(clinicId, firstAt.visit.id);
    expect(unplaced.status()).toBe(409);
    expect(unplaced.json().code).toBe('NOT_YOUR_STATION');

    expect((await place(intake.id)).ok()).toBeTruthy();
    const taken = await claim(clinicId, firstAt.visit.id);
    expect(taken.ok(), taken.text()).toBeTruthy();

    // One patient at a time: the second take names the patient already held.
    const blocked = await claim(clinicId, secondAt.visit.id);
    expect(blocked.status()).toBe(409);
    expect(blocked.json()).toMatchObject({
      code: 'ALREADY_HOLDING_PATIENT',
      details: { heldVisitId: firstAt.visit.id },
    });

    // And the station cannot change while someone is held.
    expect((await place(null)).status()).toBe(409);

    // The dashboard shows the station and the patient held there.
    const volunteerPage = await volunteerContext.newPage();
    await volunteerPage.goto('/dashboard');
    const home = volunteerPage.getByTestId('station-focus');
    await expect(home.getByText('Your station')).toBeVisible({ timeout: 20_000 });
    await expect(home.getByText(intake.name).first()).toBeVisible();
    await expect(home.getByText(first.name).first()).toBeVisible();
    // The station home replaces the generic "take the next patient" row.
    await expect(volunteerPage.getByText('Take the next patient at your station')).toHaveCount(0);

    // Continue opens the visit, which this device keeps; away from it, the bar reminds them.
    await home.getByRole('link', { name: /Continue/ }).click();
    await volunteerPage.waitForURL(new RegExp(`/stations/visits/${firstAt.visit.id}`));
    await expect(volunteerPage.getByRole('heading', { name: first.name })).toBeVisible({
      timeout: 20_000,
    });
    await expect(volunteerPage.getByTestId('held-patient-bar')).toHaveCount(0);
    // The visit saves its copy for the bar without waiting; let it land before leaving.
    await expect
      .poll(async () =>
        (await readLocalTable(volunteerPage, 'ops_cache')).some((row) =>
          String(row.key).endsWith('|station-visit'),
        ),
      )
      .toBe(true);
    await volunteerPage.goto('/patients');
    const bar = volunteerPage.getByTestId('held-patient-bar');
    await expect(bar).toContainText(first.name, { timeout: 20_000 });
    await bar.getByRole('link', { name: /Continue/ }).click();
    await volunteerPage.waitForURL(new RegExp(`/stations/visits/${firstAt.visit.id}`));
    await expect(volunteerPage.getByTestId('held-patient-bar')).toHaveCount(0);

    // Handing on frees the volunteer for the next patient.
    const done = await apiRequestAs(
      'volunteer',
      'post',
      `/clinics/${clinicId}/station-visits/${firstAt.visit.id}/complete`,
      { clinicId, data: {} },
    );
    expect(done.ok(), done.text()).toBeTruthy();
    const next = await claim(clinicId, secondAt.visit.id);
    expect(next.ok(), next.text()).toBeTruthy();
    await apiRequestAs(
      'volunteer',
      'post',
      `/clinics/${clinicId}/station-visits/${secondAt.visit.id}/release`,
      { clinicId, data: { reason: 'E2E cleanup' } },
    );
  } finally {
    await volunteerContext.close();
    await place(previousStation);
  }
});
