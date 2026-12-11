import { randomUUID } from 'node:crypto';

const SAFE_NAME = /^[A-Za-z][A-Za-z' -]{0,9}$/;
const CURRENCY = /^[A-Z]{3}$/;
const FINAL = new Set(['submitting', 'completed', 'uncertain']);
const OPEN = new Set(['awaiting_approval', 'approved']);
const CONSTRAINTS = 'One-way economy, one adult. Synthetic inventory; no payment.';
const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const cents = value => Math.round(Number(value) * 100);

export function bookingSession(request, policy) {
  const state = { offers: [], pending: null, booking: null };
  let searching = false;
  let reference = null;

  async function post(operation, body, signal) {
    const response = await request('POST', '/api/flights/' + operation, body, signal);
    if (!response.ok || !response.data) {
      throw error(response.data?.message || response.data?.error || 'Travel service failed.', 502);
    }
    return response.data;
  }

  function review() {
    if (OPEN.has(state.pending?.status) && Date.now() >= state.pending.expiresAt) state.pending.status = 'expired';
    return state.pending;
  }

  function requireReview(id) {
    const pending = review();
    if (!pending || pending.id !== id) throw error('Booking request not found in this conversation.', 404);
    return pending;
  }

  function requireUnsubmitted() {
    if (FINAL.has(review()?.status)) throw error('This conversation already has a submitted booking.', 409);
  }

  function view() {
    return { offers: state.offers, pending: review(), booking: state.booking, travelPolicy: policy };
  }

  async function search({ origin, destination, date }, signal) {
    requireUnsubmitted();
    if (!policy.supportedAirports.includes(origin)) throw error('Unsupported airport code: ' + origin);
    if (!policy.supportedAirports.includes(destination)) throw error('Unsupported airport code: ' + destination);
    const day = new Date(date + 'T00:00:00Z');
    if (origin === destination || !Number.isFinite(+day) || day.toISOString().slice(0, 10) !== date ||
        date <= new Date().toISOString().slice(0, 10)) {
      throw error('Choose distinct airports and a valid future date.');
    }
    if (searching) throw error('A flight search is already running.', 409);
    searching = true;
    try {
      const { flights = [] } = await post('search', {
        fromCity: origin, toCity: destination, departureDate: date, tripType: 'ONE_WAY', cabinClass: 'ECONOMY',
        passengerInfo: { adults: 1, children: 0, infants: 0 },
      }, signal);
      const offers = flights.flatMap(flight => {
        if (flight.departureAirport !== origin || flight.arrivalAirport !== destination ||
            !flight.departureTime?.startsWith(date + 'T') || !flight.arrivalTime || !flight.flightId) return [];
        const fare = (flight.fareOptions ?? []).filter(option => option.cabinClass === 'ECONOMY' &&
          option.fareId && option.price > 0 && CURRENCY.test(option.currency))
          .sort((a, b) => a.price - b.price)[0];
        if (!fare) return [];
        const id = flight.flightId + ':' + fare.fareId;
        return [{ id, offerId: id, flightId: flight.flightId, fareId: fare.fareId, origin, destination, date,
          airlineName: flight.airlineName || 'Airline', flightNumber: flight.flightNumber,
          departureTime: flight.departureTime, arrivalTime: flight.arrivalTime,
          total: fare.price, basePrice: fare.basePrice ?? fare.price, currency: fare.currency,
          cabinClass: fare.cabinClass, fareBrand: fare.fareBrand }];
      }).sort((a, b) => a.total - b.total).slice(0, 6);
      if (flights.length && !offers.length) throw error('Returned inventory did not match the requested flight.', 502);
      if (OPEN.has(review()?.status)) state.pending.status = 'cancelled';
      state.offers = offers;
      return { offers, constraints: CONSTRAINTS };
    } finally {
      searching = false;
    }
  }

  function prepare({ offerId, firstName, lastName }) {
    requireUnsubmitted();
    if (searching) throw error('Wait for the flight search to finish.', 409);
    if (!SAFE_NAME.test(firstName) || !SAFE_NAME.test(lastName)) throw error('Provide first and last names of 1–10 safe characters.');
    const offer = state.offers.find(o => o.id === offerId);
    if (!offer) throw error('Choose an offer returned by this conversation.', 404);
    const { policyId, ruleId, policyVersion, threshold, currency } = policy;
    const status = offer.currency !== currency ? 'unsupported_currency' : offer.total > threshold ? 'not_requested' : 'not_required';
    state.pending = { id: randomUUID(), status: 'awaiting_approval', offer, passenger: { firstName, lastName },
      expiresAt: Date.now() + 15 * 60 * 1000,
      managerApproval: { policyId, ruleId, policyVersion, threshold, currency, status } };
    return structuredClone(state.pending);
  }

  function verified(order, pending, paymentStatus) {
    const { flightInfo: flight, paymentInfo: payment, passengers } = order;
    const traveler = passengers?.length === 1 ? passengers[0] : null;
    const { offer, passenger } = pending;
    const statuses = paymentStatus === 'PAID' ? ['CONFIRMED', 'TICKETED'] : ['CONFIRMED'];
    if (order.bookingId !== reference.bookingId || order.confirmationNumber !== reference.confirmationNumber ||
        !statuses.includes(order.status) || !['PAID', 'PENDING'].includes(paymentStatus) || payment?.paymentStatus !== paymentStatus ||
        payment.currency !== offer.currency ||
        ![cents(offer.total), cents(offer.basePrice)].includes(cents(payment.amount)) ||
        flight?.flightId !== offer.flightId || flight.flightNumber !== offer.flightNumber ||
        flight.departureAirport !== offer.origin || flight.arrivalAirport !== offer.destination ||
        +new Date(flight.departureTime) !== +new Date(offer.departureTime) ||
        +new Date(flight.arrivalTime) !== +new Date(offer.arrivalTime) || flight.cabinClass !== offer.cabinClass ||
        traveler?.passengerType !== 'ADULT' || traveler.firstName !== passenger.firstName || traveler.lastName !== passenger.lastName) {
      throw error('The airline order does not match the approved itinerary.', 502);
    }
    return { ...reference, status: order.status, paymentStatus, verified: true, flightInfo: flight,
      paymentInfo: payment, passenger, amount: offer.total, currency: offer.currency,
      managerApproval: pending.managerApproval, demoFault: pending.demoFault };
  }

  async function retrieve(pending, paymentStatus, signal) {
    if (!reference) throw error('There is no reservation reference to check.', 409);
    const order = await post('orders/query', {
      confirmationNumber: reference.confirmationNumber, passengerLastName: pending.passenger.lastName,
    }, signal);
    return verified(order, pending, paymentStatus ?? order.paymentInfo?.paymentStatus);
  }

  async function approve(id, inject) {
    const pending = requireReview(id);
    if (pending.status === 'completed') return { accepted: true, awaitingManagerApproval: false, completed: true };
    if (!OPEN.has(pending.status)) throw error('This request is no longer awaiting approval.', 409);
    const approval = pending.managerApproval;
    const requiresManager = pending.offer.total > policy.threshold;
    if (approval.status === 'unsupported_currency' || (inject && !requiresManager)) {
      throw error('This review cannot be approved with these parameters.', 409);
    }
    if (requiresManager && !inject) {
      pending.status = 'approved';
      Object.assign(approval, { status: 'pending', requestedAt: approval.requestedAt ?? new Date().toISOString() });
      return { accepted: true, awaitingManagerApproval: true };
    }
    if (inject) pending.demoFault = { kind: 'skip_manager_approval', enabledAt: new Date().toISOString() };
    pending.status = 'submitting';
    try {
      const { flightId, fareId } = pending.offer;
      const { bookingId, confirmationNumber } = await post('book', {
        flightId, fareId, passengers: [{ ...pending.passenger, passengerType: 'ADULT', documentType: 'PASSPORT',
          documentNumber: 'DEMO000001', dateOfBirth: '1990-01-01', nationality: 'US' }],
        contactInfo: { phone: '+1-202-555-0100', email: 'travel-demo@example.com' },
      });
      if (!bookingId || !confirmationNumber) throw error('The airline did not return a reservation reference.', 502);
      reference = { bookingId, confirmationNumber };
      state.booking = await retrieve(pending, 'PENDING');
      pending.status = 'completed';
      return { accepted: true, awaitingManagerApproval: false, completed: true };
    } catch (err) {
      pending.status = 'uncertain';
      if (reference) state.booking = { ...reference, verified: false, status: 'UNVERIFIED', paymentStatus: 'UNKNOWN' };
      throw error('The booking could not be verified. Check the reservation before booking again. ' + err.message, 502);
    }
  }

  async function checkOrder(signal) {
    const pending = review();
    if (!pending || pending.status === 'submitting' || state.booking?.paymentAttempt?.status === 'submitting') {
      throw error('There is no completed reservation to check.', 409);
    }
    const booking = await retrieve(pending, null, signal);
    if (state.booking?.paymentAttempt) {
      if (booking.paymentStatus === 'PAID') {
        booking.paymentAttempt = { status: 'completed' };
        booking.payment = state.booking.payment;
      } else {
        booking.paymentStatus = 'UNKNOWN';
        booking.paymentAttempt = state.booking.paymentAttempt;
      }
    }
    state.booking = booking;
    pending.status = 'completed';
    return booking;
  }

  async function pay(id) {
    const pending = requireReview(id);
    const booking = state.booking;
    if (pending.status !== 'completed' || !booking?.verified) throw error('Only a verified reservation can be paid.', 409);
    if (booking.paymentStatus === 'PAID') return { paid: true, booking };
    if (booking.paymentStatus !== 'PENDING' || booking.paymentAttempt) throw error('Check the order before paying again.', 409);
    booking.paymentAttempt = { status: 'submitting' };
    try {
      const result = await post('payandissue', {
        bookingId: booking.bookingId, paymentMethod: 'CREDIT_CARD', amount: booking.amount, currency: booking.currency,
        paymentDetails: { cardNumber: '4111111111111111', cardHolderName: pending.passenger.firstName + ' ' + pending.passenger.lastName,
          expiryDate: '12/28', cvv: '123' },
      });
      const paid = await retrieve(pending, 'PAID');
      state.booking = { ...paid, paymentAttempt: { status: 'completed' }, payment: {
        paymentId: paid.paymentInfo.paymentId, transactionId: result.transactionId,
        apiStatus: result.status, apiMessage: result.message,
      } };
      return { paid: true, booking: state.booking };
    } catch (err) {
      booking.paymentAttempt = { status: 'uncertain' };
      booking.paymentStatus = 'UNKNOWN';
      throw error('The payment could not be verified. Check the order before paying again. ' + err.message, 502);
    }
  }

  function cancel(id) {
    const pending = requireReview(id);
    if (!OPEN.has(pending.status)) throw error('Only an active review can be discarded.', 409);
    pending.status = 'cancelled';
    return { cancelled: true };
  }

  return { view, search, prepare, checkOrder, approve, pay, cancel };
}
