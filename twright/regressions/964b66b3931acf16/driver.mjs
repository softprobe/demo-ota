export async function openHome({ page, state }) {
  await page.goto('/');
  await page.getByRole('link', { name: 'Manage Orders' }).waitFor({ state: 'visible' });
  const title = await page.locator('h3').first().innerText();
  return `Home loaded with title ${title}`;
}

export async function openOrders({ page, state }) {
  await page.getByRole('link', { name: 'Manage Orders' }).click();
  await page.locator('#searchOrderForm').waitFor({ state: 'visible' });
  return `Orders page at ${page.url()}`;
}

export async function fillLookup({ page, state }) {
  await page.locator('#confirmationNumber').fill(String(state.confirmation));
  await page.locator('#passengerLastName').fill('Lane');
  const confirmation = await page.locator('#confirmationNumber').inputValue();
  const lastName = await page.locator('#passengerLastName').inputValue();
  return `Filled confirmation ${confirmation} and last name ${lastName}`;
}

export async function submitAndObserve({ page, state }) {
  let pageError = '';
  page.on('pageerror', (err) => {
    pageError = String(err && err.message ? err.message : err);
  });
  const pending = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().includes('/api/flights/orders/query'));
  await page.locator('#searchOrderForm button[type="submit"]').click();
  let httpStatus = 'none';
  try {
    const response = await pending;
    await response.finished();
    httpStatus = String(response.status());
  } catch (err) {
    httpStatus = `query wait failed: ${String(err && err.message ? err.message : err)}`;
  }
  try {
    await page.waitForFunction(() => {
      const container = document.getElementById('orderContainer');
      const shown = container && getComputedStyle(container).display !== 'none';
      const alert = document.querySelector('.alert');
      return Boolean(shown || alert);
    });
  } catch (err) {
    pageError = pageError || `settle wait failed: ${String(err && err.message ? err.message : err)}`;
  }
  const routeCount = await page.locator('#orderRoute').count().catch(() => 0);
  const routeText = routeCount ? await page.locator('#orderRoute').innerText().catch(() => '') : 'missing';
  const statusText = await page.locator('#orderStatus').innerText().catch(() => '');
  const confirmationText = await page.locator('#orderConfirmation').innerText().catch(() => '');
  const flightText = await page.locator('#flightInfo').innerText().catch(() => '');
  const alerts = await page.locator('.alert').allInnerTexts().catch(() => []);
  const containerDisplay = await page.locator('#orderContainer').evaluate((el) => getComputedStyle(el).display).catch(() => 'missing');
  return `Query ${httpStatus}; container ${containerDisplay}; confirmation ${confirmationText}; orderRoute ${routeText}; orderStatus ${statusText}; flight ${flightText}; alerts ${JSON.stringify(alerts)}; pageError ${pageError}`;
}
