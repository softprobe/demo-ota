import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const offerId = 'offer-demo';
const fareId = 'fare-demo';
const bookingId = 'booking-demo';
const confirmation = 'DEMO23';
const traveler = { firstName: 'Alex', lastName: 'Chen', passengerType: 'ADULT', documentType: 'PASSPORT', documentNumber: 'TEST123' };
const email = 'traveler@example.test';
const date = '2026-12-19';
const amount = 120.5;

function serveAirline() {
  let paid = false;
  let booked = false;
  createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') {
      res.writeHead(204).end();
      return;
    }
    try {
      let body = '';
      for await (const chunk of req) body += chunk;
      const input = JSON.parse(body);
      assert.equal(req.method, 'POST');
      let result;
      switch (req.url) {
        case '/airshopping': {
          const criteria = input.IATA_AirShoppingRQ.Request.FlightCriteria.OriginDestCriteria;
          assert.deepEqual(criteria.OriginDepCriteria, { IATA_LocationCode: 'LHR', Date: date });
          assert.deepEqual(criteria.DestArrivalCriteria, { IATA_LocationCode: 'CDG' });
          result = { IATA_AirShoppingRS: { Response: {
            OffersGroup: { CarrierOffers: [{ Offer: {
              OfferID: offerId,
              OwnerCode: 'DA',
              JourneyOverview: {
                FlightNumber: 'DA100',
                Departure: { IATA_LocationCode: 'LHR', DateTime: `${date}T08:00:00` },
                Arrival: { IATA_LocationCode: 'CDG', DateTime: `${date}T10:15:00` },
              },
              OfferItem: [{ OfferItemID: fareId, Price: { TotalAmount: { Value: '120.50', CurCode: 'USD' } } }],
            } }] },
          } } };
          break;
        }
        case '/offerprice':
          assert.deepEqual(input.IATA_OfferPriceRQ.Request.PricedOffer, { OfferRefID: offerId, OfferItemRefID: fareId });
          result = { IATA_OfferPriceRS: { Response: {} } };
          break;
        case '/ordercreate': {
          const { CreateOrder, DataLists } = input.IATA_OrderCreateRQ.Request;
          assert.deepEqual(CreateOrder.AcceptSelectedQuotedOfferList.SelectedPricedOffer, {
            OfferRefID: offerId, SelectedOfferItem: [{ OfferItemRefID: fareId }],
          });
          assert.deepEqual(DataLists.PaxList, [{
            PTC: traveler.passengerType, Individual: { GivenName: traveler.firstName, Surname: traveler.lastName },
            documentType: traveler.documentType, documentNumber: traveler.documentNumber,
          }]);
          assert.equal(booked, false);
          booked = true;
          result = order();
          break;
        }
        case '/orderretrieve':
          assert(booked);
          assert.deepEqual(input.IATA_OrderRetrieveRQ.Request.OrderValidationFilterCriteria, {
            BookingRefID: confirmation, PassengerLastName: traveler.lastName,
          });
          result = order();
          break;
        case '/orderchange': {
          assert(booked);
          assert.equal(paid, false);
          assert.equal(input._ndcChangeType, 'payment');
          const { Order, PaymentFunctions } = input.IATA_OrderChangeRQ.Request.OrderChange;
          assert.deepEqual(Order, { OrderID: bookingId });
          assert.deepEqual(PaymentFunctions, [{ Amount: amount, Currency: 'USD', PaymentMethod: 'CREDIT_CARD' }]);
          paid = true;
          result = { IATA_OrderViewRS: { Response: { Payment: {
            paymentId: 'payment-demo', bookingId, amount, currency: 'USD', status: 'SUCCESS',
          } } } };
          break;
        }
        default:
          throw new Error(`Unexpected airline route ${req.url}`);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
    } catch (error) {
      console.error(error);
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: String(error) }));
    }
  }).listen(8080, '0.0.0.0');

  function order() {
    return { IATA_OrderViewRS: { Response: { Order: {
      OrderID: bookingId, BookingRefID: confirmation, StatusCode: 'CONFIRMED',
      FlightInfo: { flightId: offerId, flightNumber: 'DA100', cabinClass: 'ECONOMY' },
      Passengers: [traveler], PaymentInfo: { amount, currency: 'USD', paymentStatus: paid ? 'PAID' : 'PENDING' },
    } } } };
  }
}

function docker(args) {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

async function assertDemoJourney(base) {
  const post = async (path, body) => {
    const response = await fetch(`${base}/api/flights/${path}`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
    });
    const result = await response.text();
    assert.equal(response.status, 200, `${path}: ${result}`);
    return JSON.parse(result);
  };
  const classic = await fetch(base).then(response => response.text());
  assert.match(classic, /<title>/);
  const found = await post('search', {
    fromCity: 'LHR', toCity: 'CDG', departureDate: date, tripType: 'ONE_WAY', cabinClass: 'ECONOMY', passengerInfo: { adults: 1 },
  });
  const [offer] = found.flights;
  const [fare] = offer.fareOptions;
  assert.equal(offer.flightId, offerId);
  assert.equal(offer.durationMinutes, 135);
  assert.equal(fare.fareId, fareId);
  assert.equal(fare.basePrice, amount);
  assert.equal(fare.price, 130.14);
  const booking = await post('book', {
    flightId: offer.flightId, fareId: fare.fareId, passengers: [traveler], contactInfo: { email, phone: '5550101' },
  });
  const lookup = { confirmationNumber: booking.confirmationNumber, passengerLastName: traveler.lastName };
  assert.equal(lookup.confirmationNumber, confirmation);
  const before = await post('orders/query', lookup);
  assert.equal(before.bookingId, bookingId);
  assert.equal(before.paymentInfo.paymentStatus, 'PENDING');
  const paid = await post('payandissue', {
    bookingId: before.bookingId, amount: '120.50', currency: 'USD', paymentMethod: 'CREDIT_CARD',
    paymentDetails: { cardNumber: '4242 4242 4242 4242', cardHolderName: 'Alex Chen', expiryDate: '12/30', cvv: '123' },
  });
  assert.equal(paid.bookingId, bookingId);
  assert.equal(paid.status, 'SUCCESS');
  const after = await post('orders/query', lookup);
  assert.equal(after.paymentInfo.paymentStatus, 'PAID');
  const deliveries = await fetch(`${base}/__sandbox/deliveries`).then(response => response.json());
  assert.equal(deliveries.payments.length, 1);
  assert.equal(deliveries.payments[0].bookingId, bookingId);
  assert.equal(deliveries.payments[0].cardLast4, '4242');
  assert.deepEqual(deliveries.notifications.map(event => [event.eventType, event.bookingId, event.confirmationNumber, event.recipientEmail]), [
    ['BOOKING_CONFIRMED', bookingId, confirmation, email],
    ['TICKET_ISSUED', bookingId, confirmation, email],
  ]);
}

async function waitForHealth(container, label) {
  const port = docker(['port', container, '8080/tcp']).split(':').at(-1);
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const ready = await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(500) })
      .then(response => response.ok, () => false);
    if (ready) return base;
    await setTimeout(100);
  }
  throw new Error(`${label} startup timed out`);
}

async function run(image) {
  const id = `demo-ota-contract-${randomBytes(5).toString('hex')}`;
  const fixture = `${id}-airline`;
  const app = `${id}-app`;
  docker(['network', 'create', id]);
  try {
    docker(['run', '-d', '--rm', '--name', fixture, '--network', id, '--network-alias', 'airline',
      '-p', '127.0.0.1::8080', '-v', `${fileURLToPath(import.meta.url)}:/conformance.mjs:ro`,
      'node:22-bookworm-slim', 'node', '/conformance.mjs', 'serve']);
    await waitForHealth(fixture, 'Airline simulator');
    docker(['run', '-d', '--rm', '--name', app, '--network', id, '-p', '127.0.0.1::8080',
      '-e', 'AIRLINE_NDC_BASE_URL=http://airline:8080', image]);
    const base = await waitForHealth(app, 'Demo');
    await assertDemoJourney(base);
    for (const path of ['/agent/api/sessions', '/api/bookings/sessions/obsolete']) {
      const status = docker(['exec', app, 'curl', '-sS', '-o', '/dev/null', '-w', '%{http_code}',
        '-d', '{}', `http://127.0.0.1:8081${path}`]);
      assert.equal(status, '404', path);
    }
    console.log(`PASS ${image}: search, book, order lookup, payment and TICKET_ISSUED`);
  } catch (error) {
    for (const name of [fixture, app]) {
      spawnSync('docker', ['logs', name], { stdio: 'inherit' });
    }
    throw error;
  } finally {
    for (const name of [app, fixture]) spawnSync('docker', ['stop', name]);
    spawnSync('docker', ['network', 'rm', id]);
  }
}

const [mode] = process.argv.slice(2);
if (mode === 'serve') {
  serveAirline();
} else {
  assert(mode, 'Usage: node tests/rest-backend/conformance.mjs <demo image>');
  await run(mode);
}
