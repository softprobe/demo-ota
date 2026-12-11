// The entrypoint captures stdout for the ingestion key. Errors go to stderr.
const { SOFTPROBE_BASE_URL: base, SOFTPROBE_AGENT_NAME: name, SOFTPROBE_ENVIRONMENT: environment } = process.env;
if (!process.env.OPENAI_API_KEY && !process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
  throw new Error('Set OPENAI_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY before starting travel-agent.');
}
async function api(path, method = 'GET', body) {
  const res = await fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (method === 'GET' && res.status === 404) return null;
  if (!res.ok) throw new Error(`${method} ${path} returned HTTP ${res.status}`);
  return res.json();
}
const path = '/api/agents/' + encodeURIComponent(name);
const framework = 'Vercel AI';
let record = await api(path);
if (!record) record = await api('/api/agents', 'POST', { id: name, name, framework, environment });
if (record.agent.name !== name) throw new Error('Existing Blackbox agent has a different name.');
if (record.agent.framework !== framework) await api(path, 'PUT', { framework });
const key = record.ingestionKey || (await api(path + '/ingestion-key', 'POST', {})).ingestionKey;
if (!key) throw new Error('Blackbox returned no ingestion key.');
process.stdout.write(key);
