import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { context, SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { initVercelAiTelemetry } from "@softprobe/vercel-ai-sdk";

context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());

const telemetry = initVercelAiTelemetry({
  serviceName: process.env.SOFTPROBE_AI_SERVICE_NAME || "travel-agent",
  useSimpleProcessor: true,
});

const actionPath = /^\/(?:agent\/)?api\/sessions\/(ses_[a-zA-Z0-9_-]+)\/(approve|pay)$/;
const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const requestLimit = 16 * 1024;
const responseLimit = 256 * 1024;

function parsePayload(body) {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

function captureRequest(req, span) {
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size <= requestLimit) chunks.push(chunk);
  });
  req.once("end", () => {
    if (size > requestLimit) return;
    const body = parsePayload(Buffer.concat(chunks).toString("utf8"));
    if (typeof body?.requestId !== "string" || !requestIdPattern.test(body.requestId)) return;
    const payload = { requestId: body.requestId };
    if (typeof body.injectSilentBug === "boolean") payload.injectSilentBug = body.injectSilentBug;
    span.setAttribute("http.request.body", JSON.stringify(payload));
  });
}

function captureResponse(res, span) {
  const end = res.end;
  res.end = function (body, ...args) {
    if (res.statusCode < 400 && typeof body === "string" && Buffer.byteLength(body) <= responseLimit) {
      const reply = parsePayload(body);
      const payload = {};
      for (const key of ["accepted", "awaitingManagerApproval", "completed", "paid"]) {
        if (typeof reply?.[key] === "boolean") payload[key] = reply[key];
      }
      const booking = reply?.booking ?? reply?.session?.booking;
      if (booking && typeof booking === "object") {
        const { bookingId, confirmationNumber, status, paymentStatus, verified } = booking;
        payload.booking = { bookingId, confirmationNumber, status, paymentStatus, verified };
      }
      if (Object.keys(payload).length) span.setAttribute("http.response.body", JSON.stringify(payload));
    }
    return end.call(this, body, ...args);
  };
  res.once("close", () => {
    if (res.headersSent) span.setAttribute("http.response.status_code", res.statusCode);
    if (!res.writableFinished || res.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end();
  });
}

if (telemetry.tracer) {
  // The SDK extracts browser context before calling the request listener and propagates the active span on fetch.
  const createServer = http.createServer;
  http.createServer = function (...args) {
    const listener = args.at(-1);
    if (typeof listener !== "function") return createServer.apply(this, args);
    args[args.length - 1] = function (req, res) {
      const path = req.url.split("?", 1)[0];
      const action = req.method === "POST" && actionPath.exec(path);
      if (!action) return listener.call(this, req, res);
      const [, sessionId, step] = action;
      const route = `/api/sessions/:sessionId/${step}`;
      return telemetry.tracer.startActiveSpan(`POST ${route}`, {
        kind: SpanKind.SERVER,
        attributes: {
          "http.request.method": "POST",
          "http.route": route,
          "url.path": path,
          "session.id": sessionId,
          "sp.session.id": sessionId,
        },
      }, (span) => {
        captureRequest(req, span);
        captureResponse(res, span);
        return listener.call(this, req, res);
      });
    };
    return createServer.apply(this, args);
  };
  syncBuiltinESMExports();
}
