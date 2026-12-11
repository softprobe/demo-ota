import { readFileSync, writeFileSync } from 'node:fs';

const base = process.env.SOFTPROBE_BASE_URL;
const agent = encodeURIComponent(process.env.SOFTPROBE_AGENT_NAME);
const res = await fetch(base + '/api/agents/' + agent + '/ingestion-key', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(15000),
});
if (!res.ok) throw new Error(`Cannot load OBI ingestion key (HTTP ${res.status})`);
const { ingestionKey } = await res.json();
if (!ingestionKey) throw new Error('Missing OBI ingestion key');
const config = readFileSync('/opt/softprobe/obi.yaml.template', 'utf8')
  .replace('${OTEL_EXPORTER_OTLP_TRACES_ENDPOINT}', base + '/v1/traces')
  .replace('${INGESTION_KEY}', ingestionKey);
writeFileSync('/tmp/obi.yaml', config, { mode: 0o600 });
