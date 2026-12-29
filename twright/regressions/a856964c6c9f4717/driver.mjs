export async function openOrders({ page, state }) {
  state.pageErrors = [];
  page.on('pageerror', (err) => {
    state.pageErrors.push(String(err && err.message ? err.message : err));
  });
  await page.goto('/orders.html');
  await page.getByRole('heading', { name: 'Search Your Order' }).waitFor({ state: 'visible' });
  const pageTitle = ((await page.locator('h4').first().textContent()) || '').trim();
  return 'Opened orders page; title=' + pageTitle + '; pageErrors=' + state.pageErrors.length;
}

export async function searchAfterTimeout({ page, state }) {
  await page.locator('#confirmationNumber').fill(state.confirmation);
  await page.locator('#passengerLastName').fill('Lane');
  const pending = page.waitForResponse((r) => r.url().includes('/api/flights/orders/query') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Search Order' }).click();
  const response = await pending;
  await response.finished();
  const status = response.status();
  try {
    await Promise.race([
      page.locator('.alert').first().waitFor({ state: 'visible', timeout: 15000 }),
      page.getByRole('heading', { name: 'Booking Details' }).waitFor({ state: 'visible', timeout: 15000 }),
    ]);
  } catch (e) {}
  const alerts = [];
  const alertLoc = page.locator('.alert');
  const n = await alertLoc.count();
  for (let i = 0; i < n; i++) {
    if (await alertLoc.nth(i).isVisible()) {
      alerts.push(((await alertLoc.nth(i).innerText()) || '').replace(/\s+/g, ' ').trim());
    }
  }
  const orderShown = await page.locator('#orderContainer').isVisible();
  const heading = orderShown ? (((await page.locator('#orderContainer h5').first().textContent()) || '').trim()) : '';
  const conf = orderShown ? (((await page.locator('#orderConfirmation').textContent()) || '').trim()) : '';
  return 'First lookup POST status=' + status + '; alerts=' + JSON.stringify(alerts) + '; orderVisible=' + orderShown + '; heading=' + heading + '; confirmation=' + conf + '; pageErrors=' + JSON.stringify(state.pageErrors);
}

export async function retrySearch({ page, state }) {
  const confirmVal = await page.locator('#confirmationNumber').inputValue();
  const lastVal = await page.locator('#passengerLastName').inputValue();
  if (!confirmVal) await page.locator('#confirmationNumber').fill(state.confirmation);
  if (!lastVal) await page.locator('#passengerLastName').fill('Lane');
  const pending = page.waitForResponse((r) => r.url().includes('/api/flights/orders/query') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Search Order' }).click();
  const response = await pending;
  await response.finished();
  const status = response.status();
  try {
    await Promise.race([
      page.locator('.alert').first().waitFor({ state: 'visible', timeout: 15000 }),
      page.getByRole('heading', { name: 'Booking Details' }).waitFor({ state: 'visible', timeout: 15000 }),
    ]);
  } catch (e) {}
  const orderShown = await page.locator('#orderContainer').isVisible();
  const heading = (((await page.locator('#orderContainer h5').first().textContent()) || '').trim());
  const conf = (((await page.locator('#orderConfirmation').textContent()) || '').trim());
  const passenger = (((await page.locator('#passengerInfo').innerText()) || '').replace(/\s+/g, ' ').trim()).slice(0, 180);
  const alerts = [];
  const alertLoc = page.locator('.alert');
  const n = await alertLoc.count();
  for (let i = 0; i < n; i++) {
    if (await alertLoc.nth(i).isVisible()) {
      alerts.push(((await alertLoc.nth(i).innerText()) || '').replace(/\s+/g, ' ').trim());
    }
  }
  return 'Retry POST status=' + status + '; orderVisible=' + orderShown + '; heading=' + heading + '; confirmation=' + conf + '; passengerSnippet=' + passenger + '; alerts=' + JSON.stringify(alerts) + '; uncaught=' + JSON.stringify(state.pageErrors);
}
