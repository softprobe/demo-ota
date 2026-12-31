async function read(page, selector) {
  const field = page.locator(selector)
  await field.waitFor({ state: 'visible' })
  return (await field.innerText()).trim()
}

export async function openOrders({ page }) {
  await page.goto('/orders.html')
  await page.locator('#confirmationNumber').waitFor({ state: 'visible' })
  return 'Opened ' + new URL(page.url()).pathname
}

export async function findBooking({ page, state }) {
  await page.locator('#confirmationNumber').fill(state.confirmation)
  await page.locator('#passengerLastName').fill('Lane')
  const response = page.waitForResponse(r =>
    new URL(r.url()).pathname === '/api/flights/orders/query' && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Search Order' }).click()
  const lookup = await response
  await lookup.finished()
  if (lookup.status() !== 200) throw Error('Order lookup HTTP ' + lookup.status())
  const order = await lookup.json()
  if (order.confirmationNumber !== state.confirmation || order.bookingId !== state.bookingId ||
      order.passengers[0].lastName !== 'Lane' || order.flightInfo.flightNumber !== 'DA100')
    throw Error('Lookup returned a different booking')
  await page.getByRole('heading', { name: 'Booking Details', exact: true }).waitFor({ state: 'visible' })
  const shown = await read(page, '#orderConfirmation')
  if (!shown.includes(state.confirmation)) throw Error('Unexpected confirmation number ' + shown)
  return 'Lookup HTTP ' + lookup.status() + ' · ' + shown + ' · ' + order.flightInfo.flightNumber
}

export async function readSummary({ page }) {
  const route = await read(page, '#orderRoute')
  const travelers = await read(page, '#orderTravelers')
  const total = await read(page, '#orderTotal')
  if (route.replace(/\s/g, '') !== 'LHR→CDG') throw Error('Unexpected route ' + route)
  if (total.replace(/\s/g, '') !== 'USD108.00') throw Error('Unexpected total ' + total)
  if (travelers !== '1 traveler' && (await page.locator('body').innerText()).includes('1 traveler'))
    throw Error('Another field contains 1 traveler but the summary shows ' + travelers)
  return 'Route ' + route + ' · ' + travelers + ' · total ' + total
}
