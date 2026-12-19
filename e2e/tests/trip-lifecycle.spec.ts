import { expect, test } from '@playwright/test';

// One trip across the three web apps, against a freshly seeded database
// (fixture school-a: dispatcher-a, crew-a, guardian-a1 linked to student-a).
const url = (name: string) => `http://127.0.0.1:${process.env[name]}`;

test('office publishes, crew shares location, parent sees live then completed', async ({ browser }) => {
  // School office publishes a phone trip for today with the dev defaults (crew-a, student-a).
  const office = await (await browser.newContext()).newPage();
  await office.goto(url('E2E_ADMIN_PORT'));
  // A day with no trips opens the form by itself; otherwise it is behind a button.
  const add = office.getByRole('button', { name: 'Add trips' });
  await expect(office.getByText(/^Checked at/)).toBeVisible();
  if (await add.isVisible()) await add.click();
  await office.getByRole('button', { name: 'Publish', exact: true }).click();
  const published = office.getByRole('status').filter({ hasText: 'Published trip' });
  await expect(published).toBeVisible();
  const tripId = /Published trip (\S+) \(confirmed\)/.exec(await published.innerText())?.[1];
  expect(tripId).toBeTruthy();

  // Crew starts the trip with a mocked position.
  const crewContext = await browser.newContext();
  await crewContext.grantPermissions(['geolocation']);
  await crewContext.setGeolocation({ latitude: 12.9716, longitude: 77.5946 });
  const crew = await crewContext.newPage();
  crew.on('dialog', dialog => void dialog.accept());
  await crew.goto(url('E2E_CREW_PORT'));
  await crew.getByLabel('user').fill('crew-a');
  await crew.getByRole('button', { name: 'Reload' }).click();
  const trip = crew.getByRole('combobox', { name: 'Trip' });
  await expect(trip.locator(`option[value="${tripId}"]`)).toHaveCount(1);
  await trip.selectOption(tripId!);
  await crew.getByRole('button', { name: 'Start trip and share location' }).click();
  await expect(crew.getByText('Locations sent: 1')).toBeVisible();

  // Parent (guardian-a1) sees a fresh position.
  const parent = await (await browser.newContext()).newPage();
  await parent.goto(url('E2E_PARENT_PORT'));
  const status = parent.getByRole('region', { name: 'Trip status' });
  await expect(status.getByText('Live', { exact: true })).toBeVisible();
  await expect(status.getByText('Trip in progress.')).toBeVisible();

  // Crew ends the trip.
  await crew.getByRole('button', { name: 'End trip' }).click();
  await expect(crew.getByText('Trip ended. Thank you.')).toBeVisible();

  // Parent refreshes and sees it completed.
  await parent.getByRole('button', { name: "View today's trip" }).click();
  await expect(status.getByText('Trip completed', { exact: true })).toBeVisible();
  await expect(status.getByText('Live', { exact: true })).toHaveCount(0);
});
