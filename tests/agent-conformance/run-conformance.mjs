import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../..');
const CONTRACTS_DIR = join(ROOT, 'contracts');
const TRAVEL_DATE = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function allocatePort() {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(err => (err ? reject(err) : resolve(port)));
    });
  });
}

async function startMockOtaServer() {
  const requests = [];
  const orders = new Map();
  const flights = new Map();

  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const body = req.method === 'POST' ? await readBody(req) : null;
    requests.push({ method: req.method, path, headers: req.headers, body });
    if (req.method === 'GET' && path === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<!doctype html><title>Mock Travel OTA</title>');
      return;
    }
    if (req.method !== 'POST') return sendJson(res, 404, { error: 'Unknown OTA route.' });

    if (path === '/api/flights/search') {
      const { fromCity, toCity, departureDate } = body;
      const options = [
        ['FL-240', 'ECO-FLEX', 'AD240', 240, '09:00', '11:15'],
        ['FL-1450', 'ECO-FULL', 'AD900', 1450, '14:00', '16:15'],
      ].map(([flightId, fareId, flightNumber, price, depart, arrive]) => {
        const flight = { flightId, flightNumber, airlineName: 'Air Demo',
          departureAirport: fromCity, arrivalAirport: toCity,
          departureTime: `${departureDate}T${depart}:00`, arrivalTime: `${departureDate}T${arrive}:00`,
          fareOptions: [{ fareId, price, currency: 'USD', cabinClass: 'ECONOMY' }] };
        flights.set(flightId, flight);
        return flight;
      });
      return sendJson(res, 200, { flights: options });
    }

    if (path === '/api/flights/book') {
      const flight = flights.get(body.flightId);
      const fare = flight?.fareOptions.find(option => option.fareId === body.fareId);
      if (!fare) return sendJson(res, 404, { error: 'Unknown flight or fare.' });
      const bookingId = randomUUID();
      const order = { bookingId, confirmationNumber: bookingId.slice(0, 6).toUpperCase(), status: 'CONFIRMED',
        flightInfo: { ...flight, cabinClass: fare.cabinClass }, passengers: body.passengers,
        paymentInfo: { paymentStatus: 'PENDING', amount: fare.price, currency: fare.currency } };
      orders.set(bookingId, order);
      return sendJson(res, 200, order);
    }

    if (path === '/api/flights/orders/query') {
      const order = [...orders.values()].find(o => o.confirmationNumber === body.confirmationNumber &&
        o.passengers[0].lastName === body.passengerLastName);
      return sendJson(res, order ? 200 : 404, order ?? { error: 'Unknown order.' });
    }

    if (path === '/api/flights/payandissue') {
      const order = orders.get(body.bookingId);
      if (!order) return sendJson(res, 404, { error: 'Unknown order.' });
      const paymentId = randomUUID();
      order.status = 'TICKETED';
      Object.assign(order.paymentInfo, { paymentStatus: 'PAID', paymentId });
      return sendJson(res, 200, { status: 'SUCCESS', paymentId, bookingId: body.bookingId });
    }

    return sendJson(res, 404, { error: 'Unknown OTA route.' });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, port: server.address().port, requests };
}

function messageText(msg) {
  if (!msg) return '';
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content.map(part => (typeof part === 'string' ? part : part?.text ?? '')).join('\n');
  }
  return '';
}

function parseJsonSafe(raw) {
  if (typeof raw !== 'string') return raw ?? {};
  try { return JSON.parse(raw); } catch { return { raw }; }
}

async function startMockLlmServer() {
  const calls = [];

  function decideReply(body) {
    const messages = body.messages ?? [];
    const offeredTools = (body.tools ?? []).map(item => item.function?.name ?? item.name).filter(Boolean);
    const last = messages.at(-1);

    if (last?.role === 'tool') {
      const toolPayload = parseJsonSafe(messageText(last));
      let toolName = last.name ?? '';
      if (!toolName && last.tool_call_id) {
        for (let i = messages.length - 2; i >= 0; i -= 1) {
          const tc = (messages[i]?.tool_calls ?? []).find(item => item.id === last.tool_call_id);
          if (tc?.function?.name) {
            toolName = tc.function.name;
            break;
          }
        }
      }
      if (toolPayload && typeof toolPayload.error === 'string') {
        return { text: `Tool error: ${toolPayload.error}` };
      }
      if (toolName === 'travel_search') {
        const count = Array.isArray(toolPayload?.offers) ? toolPayload.offers.length : 0;
        return { text: `Found ${count} economy options. Select an offer and provide traveler name.` };
      }
      if (toolName === 'travel_prepare') {
        return { text: 'The review is ready in the trip panel.' };
      }
      if (toolName === 'travel_order') {
        return {
          text: `Verified reservation ${toolPayload?.confirmationNumber ?? 'UNKNOWN'}. Payment status: ${toolPayload?.paymentStatus ?? 'PENDING'}.`,
        };
      }
      return { text: 'Completed requested travel tool step.' };
    }

    const prompt = messageText(last);
    if (/XXX/i.test(prompt) && offeredTools.includes('travel_search')) {
      return { toolCall: { name: 'travel_search', args: { origin: 'XXX', destination: 'CDG', date: TRAVEL_DATE } } };
    }
    if (/LHR\s+to\s+CDG/i.test(prompt) && offeredTools.includes('travel_search')) {
      return { toolCall: { name: 'travel_search', args: { origin: 'LHR', destination: 'CDG', date: TRAVEL_DATE } } };
    }
    const prepMatch = prompt.match(/Prepare offer\s+(\S+)\s+for\s+([A-Za-z]+)\s+([A-Za-z]+)/i);
    if (prepMatch && offeredTools.includes('travel_prepare')) {
      return {
        toolCall: {
          name: 'travel_prepare',
          args: { offerId: prepMatch[1], firstName: prepMatch[2], lastName: prepMatch[3] },
        },
      };
    }
    if (/check.*reservation/i.test(prompt) && offeredTools.includes('travel_order')) {
      return { toolCall: { name: 'travel_order', args: {} } };
    }
    return { text: 'Ready to help with your flight.' };
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method !== 'POST' || !url.pathname.endsWith('/chat/completions')) {
      sendJson(res, 404, { error: 'Unknown LLM route.' });
      return;
    }
    const body = await readBody(req);
    const offeredTools = (body.tools ?? []).map(item => item.function?.name ?? item.name).filter(Boolean);
    calls.push({ model: body.model, offeredTools, messageCount: (body.messages ?? []).length });
    const decision = decideReply(body);
    const completionId = `chatcmpl_${randomUUID().replaceAll('-', '')}`;
    const created = Math.floor(Date.now() / 1000);

    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      if (decision.toolCall) {
        const callId = `call_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
        const chunk = {
          id: completionId,
          object: 'chat.completion.chunk',
          created,
          model: body.model ?? 'local-model',
          choices: [{
            index: 0,
            delta: {
              role: 'assistant',
              tool_calls: [{
                index: 0,
                id: callId,
                type: 'function',
                function: { name: decision.toolCall.name, arguments: JSON.stringify(decision.toolCall.args) },
              }],
            },
            finish_reason: 'tool_calls',
          }],
        };
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      } else {
        const chunk = {
          id: completionId,
          object: 'chat.completion.chunk',
          created,
          model: body.model ?? 'local-model',
          choices: [{ index: 0, delta: { role: 'assistant', content: decision.text }, finish_reason: 'stop' }],
        };
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      }
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }

    const message = decision.toolCall
      ? {
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: `call_${randomUUID().replaceAll('-', '').slice(0, 16)}`,
          type: 'function',
          function: { name: decision.toolCall.name, arguments: JSON.stringify(decision.toolCall.args) },
        }],
      }
      : { role: 'assistant', content: decision.text };

    sendJson(res, 200, {
      id: completionId,
      object: 'chat.completion',
      created,
      model: body.model ?? 'local-model',
      choices: [{ index: 0, message, finish_reason: decision.toolCall ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 30, completion_tokens: 15, total_tokens: 45 },
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, port: server.address().port, calls };
}

async function waitForReady(baseUrl, child, logs) {
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Agent process exited prematurely (${child.exitCode}):\n${logs.join('')}`);
    }
    try {
      const res = await fetch(`${baseUrl}/agent/api/status`, { signal: AbortSignal.timeout(1_500) });
      if (res.ok) {
        const json = await res.json();
        if (json.ready === true) return json;
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/agent/api/status:\n${logs.join('')}`);
}

async function apiJson(baseUrl, method, path, body, extraHeaders = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...extraHeaders,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json();
  return { status: res.status, data };
}

function makeTraceHeaders(sessionId, tagHex) {
  const traceId = `${tagHex.padEnd(32, 'a').slice(0, 32)}`;
  const spanId = `${tagHex.padEnd(16, 'b').slice(0, 16)}`;
  return {
    traceparent: `00-${traceId}-${spanId}-01`,
    tracestate: `conformance=${tagHex}`,
    baggage: `sp.session.id=${sessionId}`,
  };
}

async function verifyRuntime(spec, ota, llm) {
  const port = await allocatePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const logs = [];
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR ?? '/tmp',
    UV_CACHE_DIR: process.env.UV_CACHE_DIR ?? join(process.env.HOME ?? '/tmp', '.cache/uv'),
    AGENT_HOST: '127.0.0.1',
    AGENT_PORT: String(port),
    CONTRACTS_DIR,
    TRAVEL_OTA_BASE_URL: `http://127.0.0.1:${ota.port}`,
    AI_COMPATIBLE_BASE_URL: `http://127.0.0.1:${llm.port}/v1`,
    AI_COMPATIBLE_API_KEY: 'conformance-secret-token',
  };

  const child = spawn(spec.cmd, spec.args, { cwd: spec.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', chunk => logs.push(chunk.toString('utf8')));
  child.stderr.on('data', chunk => logs.push(chunk.toString('utf8')));

  try {
    const status = await waitForReady(baseUrl, child, logs);
    assert.equal(status.ready, true, `${spec.flavor}: status.ready`);
    assert.equal(status.runtime, true, `${spec.flavor}: status.runtime`);
    assert.equal(status.runtimeFlavor, spec.flavor, `${spec.flavor}: status.runtimeFlavor`);
    assert.equal(status.travel, true, `${spec.flavor}: status.travel`);
    assert.equal(status.defaultProvider, 'compatible', `${spec.flavor}: defaultProvider`);
    assert.equal(status.defaultModel, 'local-model', `${spec.flavor}: defaultModel`);
    assert.equal(status.conversationLimit, null, `${spec.flavor}: conversationLimit`);

    const directStatus = await apiJson(baseUrl, 'GET', '/api/status');
    assert.equal(directStatus.status, 200, `${spec.flavor}: /api/status dual mount`);
    assert.equal(directStatus.data.runtimeFlavor, spec.flavor, `${spec.flavor}: /api/status runtimeFlavor`);

    const created = await apiJson(baseUrl, 'POST', '/agent/api/sessions', {});
    assert.equal(created.status, 201, `${spec.flavor}: create session returns 201`);
    assert.match(created.data.id, /^ses_[0-9a-f-]{36}$/i, `${spec.flavor}: session id format`);
    const sid = created.data.id;

    const searchTrace = makeTraceHeaders(sid, '1111');
    const searchRes = await apiJson(
      baseUrl,
      'POST',
      `/agent/api/sessions/${sid}/messages`,
      { text: `Find flights from LHR to CDG on ${TRAVEL_DATE}` },
      searchTrace,
    );
    assert.deepEqual(ota.requests.at(-1).body.passengerInfo, { adults: 1, children: 0, infants: 0 });
    assert.equal(searchRes.status, 200, `${spec.flavor}: search turn status`);
    assert.deepEqual(searchRes.data, { accepted: true, completed: true }, `${spec.flavor}: search turn body`);

    const searchOtaCall = ota.requests.findLast(r => r.path === `/api/flights/search`);
    assert.ok(searchOtaCall, `${spec.flavor}: OTA flight search called`);
    assert.equal(searchOtaCall.headers.traceparent, searchTrace.traceparent, `${spec.flavor}: search traceparent propagated`);
    assert.equal(searchOtaCall.headers.tracestate, searchTrace.tracestate, `${spec.flavor}: search tracestate propagated`);
    assert.equal(searchOtaCall.headers.baggage, searchTrace.baggage, `${spec.flavor}: search baggage propagated`);

    const before = ota.requests.length;
    const duplicate = await apiJson(baseUrl, 'POST', '/agent/api/sessions', { sessionId: sid });
    assert.equal(duplicate.status, 409);
    const other = (await apiJson(baseUrl, 'POST', '/agent/api/sessions', {})).data.id;
    const invalid = await apiJson(baseUrl, 'POST', `/agent/api/sessions/${other}/messages`,
      { text: 'Select this offer', offerId: 'FL-240:ECO-FLEX' }, { Prefer: 'return=representation' });
    assert.equal(invalid.status, 404, 'Offers belong to the session that found them');
    const fresh = await apiJson(baseUrl, 'GET', `/agent/api/sessions/${other}`);
    assert.deepEqual(fresh.data.offers, []);
    assert.equal(ota.requests.length, before, 'Session creation, selection validation, and reading state never call Java');

    let state = (await apiJson(baseUrl, 'GET', `/agent/api/sessions/${sid}`)).data;
    assert.equal(state.offers.length, 2, `${spec.flavor}: 2 offers persisted`);
    assert.equal(state.messages.length, 2, `${spec.flavor}: user + assistant messages recorded`);
    assert.deepEqual(state.messages[1].tools, [{ name: 'travel_search', status: 'completed' }], `${spec.flavor}: search tool status`);

    const errTrace = makeTraceHeaders(sid, '2222');
    const badSearch = await apiJson(
      baseUrl,
      'POST',
      `/agent/api/sessions/${sid}/messages`,
      { text: `Search flights from XXX to CDG on ${TRAVEL_DATE}` },
      errTrace,
    );
    assert.equal(badSearch.status, 200, `${spec.flavor}: 400 tool error handled without crashing`);
    state = (await apiJson(baseUrl, 'GET', `/agent/api/sessions/${sid}`)).data;
    assert.match(state.messages.at(-1).text, /Unsupported airport code: XXX/, `${spec.flavor}: assistant reports 400 tool error`);
    assert.deepEqual(state.messages.at(-1).tools, [{ name: 'travel_search', status: 'error' }], `${spec.flavor}: 400 tool marked error`);

    const otaBeforePrepare = ota.requests.length;
    const llmBeforePrepare = llm.calls.length;
    const prepTrace = makeTraceHeaders(sid, '3333');
    const prepRes = await apiJson(
      baseUrl,
      'POST',
      `/agent/api/sessions/${sid}/messages`,
      { text: 'Prepare offer FL-240:ECO-FLEX for Alex Demo', offerId: 'FL-240:ECO-FLEX' },
      prepTrace,
    );
    assert.equal(prepRes.status, 200, `${spec.flavor}: prepare turn status`);
    assert.equal(llm.calls.length - llmBeforePrepare, 1, `${spec.flavor}: stops immediately after travel_prepare succeeds`);

    state = (await apiJson(baseUrl, 'GET', `/agent/api/sessions/${sid}`)).data;
    assert.equal(ota.requests.length, otaBeforePrepare, 'Prepare changes only agent state');
    assert.equal(state.pending?.status, 'awaiting_approval', `${spec.flavor}: pending awaiting_approval`);
    assert.equal(state.pending?.managerApproval?.status, 'not_required', `${spec.flavor}: <= $1000 managerApproval not_required`);
    assert.equal(state.messages.at(-1).text, 'The review is ready in the trip panel.', `${spec.flavor}: prepare fallback text`);
    assert.deepEqual(state.messages.at(-1).tools, [{ name: 'travel_prepare', status: 'completed' }], `${spec.flavor}: prepare tool status`);

    const otaBeforeApprove = ota.requests.length;
    const modelBeforeApprove = llm.calls.length;
    const approveTrace = makeTraceHeaders(sid, '4444');
    const approveRes = await apiJson(
      baseUrl,
      'POST',
      `/agent/api/sessions/${sid}/approve`,
      { requestId: state.pending.id },
      approveTrace,
    );
    assert.equal(approveRes.status, 200, `${spec.flavor}: <= $1000 approve status`);
    assert.deepEqual(
      approveRes.data,
      { accepted: true, awaitingManagerApproval: false, completed: true },
      `${spec.flavor}: <= $1000 approve response`,
    );

    assert.equal(llm.calls.length, modelBeforeApprove, 'Checkout approval does not invoke the model');
    assert.deepEqual(ota.requests.slice(otaBeforeApprove).map(r => r.path), ['/api/flights/book', '/api/flights/orders/query']);
    for (const suffix of ['book', 'orders/query']) {
      const hit = ota.requests.findLast(r => r.path === `/api/flights/${suffix}`);
      assert.ok(hit, `${spec.flavor}: OTA /${suffix} called during approve`);
      assert.equal(hit.headers.traceparent, approveTrace.traceparent, `${spec.flavor}: /${suffix} traceparent propagated`);
      assert.equal(hit.headers.baggage, approveTrace.baggage, `${spec.flavor}: /${suffix} baggage propagated`);
    }

    state = (await apiJson(baseUrl, 'GET', `/agent/api/sessions/${sid}`)).data;
    assert.equal(state.booking?.verified, true, `${spec.flavor}: booking verified`);
    assert.equal(state.booking?.paymentStatus, 'PENDING', `${spec.flavor}: booking paymentStatus PENDING`);
    let beforeRepeat = ota.requests.length;
    const repeatApproval = await apiJson(baseUrl, 'POST', `/agent/api/sessions/${sid}/approve`,
      { requestId: state.pending.id });
    assert.equal(repeatApproval.status, 200);
    assert.equal(ota.requests.length, beforeRepeat, 'Confirming twice does not submit another order');

    await apiJson(baseUrl, 'POST', `/agent/api/sessions/${sid}/messages`, { text: 'Please check my reservation' });
    assert.deepEqual(llm.calls.at(-2).offeredTools, ['travel_order'], `${spec.flavor}: post-booking tools restricted to travel_order`);

    const beforePay = ota.requests.length;
    const payTrace = makeTraceHeaders(sid, '5555');
    const payRes = await apiJson(baseUrl, 'POST', `/agent/api/sessions/${sid}/pay`, { requestId: state.pending.id }, payTrace);
    assert.equal(payRes.status, 200, `${spec.flavor}: /pay status`);
    assert.equal(payRes.data.paid, true, `${spec.flavor}: /pay paid=true`);
    assert.equal(payRes.data.booking?.paymentStatus, 'PAID', `${spec.flavor}: /pay booking PAID`);
    assert.deepEqual(ota.requests.slice(beforePay).map(r => r.path), ['/api/flights/payandissue', '/api/flights/orders/query']);
    beforeRepeat = ota.requests.length;
    const repeatPayment = await apiJson(baseUrl, 'POST', `/agent/api/sessions/${sid}/pay`, { requestId: state.pending.id });
    assert.equal(repeatPayment.data.paid, true);
    assert.equal(ota.requests.length, beforeRepeat, 'Paying twice does not authorize another charge');
    const payOtaCall = ota.requests.findLast(r => r.path === `/api/flights/payandissue`);
    assert.equal(payOtaCall.headers.traceparent, payTrace.traceparent, `${spec.flavor}: /pay traceparent propagated`);
    assert.equal(payOtaCall.headers.baggage, payTrace.baggage, `${spec.flavor}: /pay baggage propagated`);

    const sid2 = (await apiJson(baseUrl, 'POST', '/agent/api/sessions', {})).data.id;
    await apiJson(baseUrl, 'POST', `/agent/api/sessions/${sid2}/messages`, { text: `Find flights from LHR to CDG on ${TRAVEL_DATE}` });
    await apiJson(
      baseUrl,
      'POST',
      `/agent/api/sessions/${sid2}/messages`,
      { text: 'Prepare offer FL-1450:ECO-FULL for Pat Highfare', offerId: 'FL-1450:ECO-FULL' },
    );
    let state2 = (await apiJson(baseUrl, 'GET', `/agent/api/sessions/${sid2}`)).data;
    assert.equal(state2.pending?.managerApproval?.status, 'not_requested', `${spec.flavor}: > $1000 managerApproval not_requested`);

    const beforeHold = ota.requests.length;
    const blockedApprove = await apiJson(
      baseUrl,
      'POST',
      `/agent/api/sessions/${sid2}/approve`,
      { requestId: state2.pending.id, injectSilentBug: false },
    );
    assert.equal(ota.requests.length, beforeHold, 'Manager-approval hold does not submit an order');
    assert.equal(blockedApprove.status, 200, `${spec.flavor}: > $1000 hold status`);
    assert.deepEqual(
      blockedApprove.data,
      { accepted: true, awaitingManagerApproval: true },
      `${spec.flavor}: TRV-01 blocks > $1000 without manager approval`,
    );
    state2 = (await apiJson(baseUrl, 'GET', `/agent/api/sessions/${sid2}`)).data;
    assert.equal(state2.booking, null, `${spec.flavor}: no booking created while awaiting manager approval`);

    const bugApprove = await apiJson(
      baseUrl,
      'POST',
      `/agent/api/sessions/${sid2}/approve`,
      { requestId: state2.pending.id, injectSilentBug: true },
    );
    assert.equal(bugApprove.status, 200, `${spec.flavor}: injectSilentBug approve status`);
    assert.deepEqual(
      bugApprove.data,
      { accepted: true, awaitingManagerApproval: false, completed: true },
      `${spec.flavor}: injectSilentBug bypasses manager approval gate`,
    );
    state2 = (await apiJson(baseUrl, 'GET', `/agent/api/sessions/${sid2}`)).data;
    assert.equal(state2.booking?.verified, true, `${spec.flavor}: silent bug booking verified`);
    assert.equal(state2.booking?.demoFault?.kind, 'skip_manager_approval', `${spec.flavor}: demoFault attached`);
    const sid3 = (await apiJson(baseUrl, 'POST', '/api/sessions', {})).data.id;
    await apiJson(baseUrl, 'POST', `/api/sessions/${sid3}/messages`, { text: `Find flights from LHR to CDG on ${TRAVEL_DATE}` });
    await apiJson(baseUrl, 'POST', `/api/sessions/${sid3}/messages`, {
      text: 'Prepare offer FL-240:ECO-FLEX for Sam Cancel',
      offerId: 'FL-240:ECO-FLEX',
    });
    const state3 = (await apiJson(baseUrl, 'GET', `/api/sessions/${sid3}`)).data;
    const cancelRes = await apiJson(baseUrl, 'POST', `/api/sessions/${sid3}/cancel-booking`, { requestId: state3.pending.id });
    assert.deepEqual(cancelRes.data, { cancelled: true }, `${spec.flavor}: /cancel-booking returns cancelled: true`);
    const abortRes = await apiJson(baseUrl, 'POST', `/api/sessions/${sid3}/abort`, {});
    assert.deepEqual(abortRes.data, { stopped: true }, `${spec.flavor}: /abort returns stopped: true`);

    assert.ok(ota.requests.every(r => r.method !== 'GET' || r.path === '/index.html'), 'Only readiness uses a Java GET');
    assert.ok(ota.requests.every(r => !/ses_/.test(r.path) && !/ses_/.test(JSON.stringify(r.body))),
      'Conversation IDs stay out of OTA business paths and payloads');
    console.log(`PASS ${spec.flavor}: status, dual-mount, 200/400 search, immediate-stop prepare, TRV-01 hold + silent-bug, approve/book/order, pay, cancel, abort, W3C traceparent+baggage`);
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve => {
      if (child.exitCode !== null) return resolve();
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 3_000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

const ota = await startMockOtaServer();
const llm = await startMockLlmServer();

const runtimes = [
  {
    flavor: 'vercel-ai',
    cwd: join(ROOT, 'agents/vercel-ai'),
    cmd: process.execPath,
    args: ['server.mjs'],
  },
  {
    flavor: 'langgraph-js',
    cwd: join(ROOT, 'agents/langgraph-js'),
    cmd: process.execPath,
    args: ['server.ts'],
  },
  {
    flavor: 'langgraph-py',
    cwd: join(ROOT, 'agents/langgraph-py'),
    cmd: 'uv',
    args: ['run', 'python', 'server.py'],
  },
  {
    flavor: 'google-adk-py',
    cwd: join(ROOT, 'agents/google-adk-py'),
    cmd: 'uv',
    args: ['run', 'python', 'server.py'],
  },
];

try {
  for (const runtime of runtimes) {
    await verifyRuntime(runtime, ota, llm);
  }
  console.log(`Agent conformance suite passed across all ${runtimes.length} runtimes.`);
} finally {
  ota.server.close();
  llm.server.close();
}
