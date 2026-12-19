import { expect, test } from '@playwright/test';

// The day around a trip (ADR 0018, 0019): messages, a child not riding, a holiday, a bus check, an SOS.
// Runs after trip-lifecycle (file order), whose parent view expects only its own trip.
const url = (name: string) => `http://127.0.0.1:${process.env[name]}`;

test('office, parent and crew tell each other what they need to', async ({ browser }) => {
  const office = await (await browser.newContext()).newPage();
  office.on('dialog', dialog => void dialog.accept());
  await office.goto(url('E2E_ADMIN_PORT'));
  await expect(office.getByText(/^Checked at/)).toBeVisible();
  const add = office.getByRole('button', { name: 'Add trips' });
  if (await add.isVisible()) await add.click();
  await office.getByRole('button', { name: 'Publish', exact: true }).click();
  const published = office.getByRole('status').filter({ hasText: 'Published trip' });
  await expect(published).toBeVisible();
  const tripId = /Published trip (\S+) \(confirmed\)/.exec(await published.innerText())![1];

  // The parent says the child will not ride today.
  const parent = await (await browser.newContext()).newPage();
  await parent.goto(url('E2E_PARENT_PORT'));
  const riding = parent.getByRole('region', { name: 'Not riding the bus' });
  await riding.getByRole('button', { name: 'Tell the school' }).click();
  await expect(riding.getByRole('status')).toBeVisible();

  // The crew sees it, checks the bus with one fault, and sends an SOS during the trip.
  const context = await browser.newContext();
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.9716, longitude: 77.5946 });
  const crew = await context.newPage();
  crew.on('dialog', dialog => void dialog.accept());
  await crew.goto(url('E2E_CREW_PORT'));
  await crew.getByLabel('user').fill('crew-a');
  await crew.getByRole('button', { name: 'Reload' }).click();
  await crew.getByRole('checkbox', { name: 'Tyres' }).check();
  await crew.getByRole('button', { name: 'I am on duty today' }).click();
  await expect(crew.getByRole('button', { name: 'I am on duty today' })).toHaveCount(0);
  await crew.getByRole('combobox', { name: 'Trip' }).selectOption(tripId);
  await expect(crew.getByText(/Parents say not riding today/)).toBeVisible();
  await crew.getByRole('button', { name: 'Start trip and share location' }).click();
  await expect(crew.getByText(/Locations sent: [1-9]/)).toBeVisible();
  await crew.getByRole('button', { name: 'SOS: alert the school office' }).click();
  await expect(crew.getByText(/SOS sent/)).toBeVisible();

  // The office sees the alarm and the fault, adds a holiday and writes to every parent.
  await office.reload();
  await expect(office.getByText(/Tyres/).first()).toBeVisible();
  await expect(office.getByRole('button', { name: /Acknowledge/ }).first()).toBeVisible();
  await office.goto(url('E2E_ADMIN_PORT') + '/#school');
  const holidays = office.getByRole('region', { name: 'Holidays' });
  await holidays.getByLabel('Holiday date').fill(new Date(Date.now() + 5.5 * 3600_000 + 3 * 86_400_000).toISOString().slice(0, 10));
  await holidays.getByLabel('Holiday name').fill('Founders day');
  await holidays.getByRole('button', { name: 'Add holiday' }).click();
  await expect(holidays.getByText('Founders day')).toBeVisible();
  await office.getByRole('tab', { name: 'Messages' }).click();
  const messages = office.getByRole('region', { name: 'Message parents' });
  await messages.getByRole('textbox', { name: 'Message' }).fill('School closes at noon on Friday.');
  await messages.getByRole('button', { name: 'Send' }).click();
  await expect(messages.getByText(/^Sent to/)).toBeVisible();

  // The parent reads both.
  await parent.reload();
  await expect(parent.getByText('School closes at noon on Friday.')).toBeVisible();
  await expect(parent.getByText(/Founders day/)).toBeVisible();
});
