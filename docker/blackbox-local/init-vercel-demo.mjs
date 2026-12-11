import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { context, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { injectTraceHeaders } from '@softprobe/tracing';
import { initVercelAiTelemetry } from '@softprobe/vercel-ai-sdk';

const telemetry = initVercelAiTelemetry({
  serviceName: process.env.SOFTPROBE_AI_SERVICE_NAME,
  agentName: process.env.SOFTPROBE_AGENT_NAME,
  registerProvider: true,
  useSimpleProcessor: true,
});

// Vercel executes tools in their own OTel context. Propagate that exact parent to the booking API.
const bookingOrigin = new URL(process.env.TRAVEL_OTA_BASE_URL).origin;
const sdkFetch = globalThis.fetch;
globalThis.fetch = function bookingFetch(input, init) {
  if (typeof input === 'string' && input.startsWith(bookingOrigin + '/api/flights/')) {
    const path = new URL(input).pathname;
    const send = () => sdkFetch(input, {
      ...init, headers: injectTraceHeaders(Object.fromEntries(new Headers(init?.headers)), context.active()),
    });
    if (init?.method !== 'POST') return send();
    return telemetry.tracer.startActiveSpan(`POST ${path}`, {
      kind: SpanKind.CLIENT,
      attributes: {
        'http.request.method': 'POST', 'url.full': input,
        'url.path': path, 'server.address': new URL(input).hostname,
      },
    }, context.active(), async span => {
      try {
        if (typeof init.body === 'string') {
          if (path === '/api/flights/payandissue') {
            const { paymentDetails, ...payment } = JSON.parse(init.body);
            if (paymentDetails) payment.paymentDetails = {
              ...paymentDetails, cardNumber: '[REDACTED]', cvv: '[REDACTED]',
            };
            span.setAttribute('http.request.body', JSON.stringify(payment));
          } else {
            span.setAttribute('http.request.body', init.body);
          }
        }
        const response = await send();
        span.setAttribute('http.response.status_code', response.status);
        if (!response.ok) span.setStatus({ code: SpanStatusCode.ERROR });
        if (response.headers.get('content-type')?.includes('application/json')) {
          try { span.setAttribute('http.response.body', await response.clone().text()); }
          catch { /* The application owns the original response stream. */ }
        }
        return response;
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        span.end();
      }
    });
  }
  return sdkFetch(input, init);
};

// Trace the chat turn once. Status checks and the UI's polling requests stay out of the graph.
const createServer = http.createServer;
http.createServer = function (...args) {
  const listener = args.at(-1);
  if (typeof listener !== 'function') return createServer.apply(this, args);
  args[args.length - 1] = function (req, res) {
    const match = /^\/(?:agent\/)?api\/sessions\/(ses_[a-zA-Z0-9_-]+)\/(?:messages|approve|pay|cancel-booking)$/.exec(req.url);
    if (req.method !== 'POST' || !match) return listener.call(this, req, res);
    return telemetry.tracer.startActiveSpan('POST ' + req.url, {
      kind: SpanKind.SERVER,
      attributes: {
        'session.id': match[1], 'sp.session.id': match[1], 'http.request.method': 'POST', 'url.path': req.url,
        'sp.metadata.agent_version': process.env.TRAVEL_AGENT_VERSION || 'v1',
      },
    }, span => {
      // The agent accepts at most 16 KiB of JSON and uses res.end(json) for its reply.
      let size = 0;
      const chunks = [];
      req.on('data', chunk => {
        size += chunk.length;
        if (size <= 16384) chunks.push(chunk);
      });
      req.once('end', () => {
        if (size && size <= 16384) span.setAttribute('http.request.body', Buffer.concat(chunks).toString('utf8'));
      });
      const end = res.end;
      res.end = function (body, ...rest) {
        if (typeof body === 'string' && Buffer.byteLength(body) <= 16384) span.setAttribute('http.response.body', body);
        return end.call(this, body, ...rest);
      };
      res.once('close', () => {
        span.setAttribute('http.response.status_code', res.statusCode);
        span.end();
      });
      return listener.call(this, req, res);
    });
  };
  return createServer.apply(this, args);
};
syncBuiltinESMExports();
