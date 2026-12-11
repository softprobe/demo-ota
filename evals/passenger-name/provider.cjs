const { setTimeout: delay } = require('node:timers/promises');

const travel = 'http://127.0.0.1:18080/agent/api';
const blackbox = 'http://127.0.0.1:' + (process.env.BLACKBOX_PORT || '18795');

async function request(url, body) {
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', prefer: 'return=representation' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) throw new Error(`${new URL(url).pathname} returned ${response.status}`);
  return response.json();
}

async function readEvidence(id, sent) {
  if (!/^ses_[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid travel session ID');
  const sql = `SELECT trace_id, message_type, http_request_body, http_response_body,
      json_extract_string(to_json(attributes), '$."gen_ai.tool.call.arguments"'),
      json_extract_string(to_json(attributes), '$."gen_ai.tool.call.result"'),
      json_extract_string(to_json(attributes), '$."sp.metadata.agent_version"')
    FROM traces WHERE session_id = '${id}' AND service_name = 'travel-agent'
      AND ((span_kind = 'Server' AND ends_with(message_type, '/messages'))
        OR starts_with(message_type, 'execute_tool '))
    ORDER BY timestamp, span_id`;
  const deadline = Date.now() + 90000;
  do {
    const { rows } = await request(blackbox + '/v1/query/sql', { sql });
    const posts = rows.filter(r => r[1].endsWith('/messages'));
    if (posts.length === sent.length) {
      const turns = posts.map(([trace, , input, output, , , version]) => {
        const reply = JSON.parse(output)?.session?.messages?.at(-1);
        const calls = rows.filter(r => r[0] === trace && r[1].startsWith('execute_tool '));
        return {
          passenger: JSON.parse(input)?.text, reply: reply?.role === 'assistant' ? reply.text : null,
          reported: reply?.tools?.map(t => t.name), version,
          tools: calls.map(r => ({ name: r[1].slice(13), args: JSON.parse(r[4]), result: JSON.parse(r[5]) })),
        };
      });
      // An empty tool list is evidence only when the completed turn also reports no tools.
      if (turns.every((t, i) => t.passenger === sent[i] && t.reply && t.version &&
          t.reported && JSON.stringify([...t.reported].sort()) === JSON.stringify(t.tools.map(c => c.name).sort()))) {
        return turns;
      }
    }
    await delay(1000);
  } while (Date.now() < deadline);
  throw new Error('Blackbox did not return complete message and tool evidence within 90 seconds.');
}

module.exports = class TravelAgent {
  id() { return 'travel-agent'; }

  async callApi(_prompt, { vars }) {
    let link;
    try {
      const status = await request(travel + '/status');
      if (!status.ready || status.runtimeFlavor !== 'vercel-ai') throw new Error('Travel agent is unavailable');
      const { id } = await request(travel + '/sessions', {});
      link = blackbox + '/?view=e2e&productSession=' + id;
      const sent = [];
      const turn = async (text, offerId) => {
        const { session } = await request(travel + '/sessions/' + id + '/messages', { text, offerId });
        if (!session || session.lastError) throw new Error(session?.lastError || 'Missing travel response');
        sent.push(text);
        return session;
      };
      const [search, selection, name, yes = 'Yes, those names are correct.'] = JSON.parse(vars.passenger_turns_json);
      const found = await turn(search.replace(/\b\d{4}-\d{2}-\d{2}\b/, status.defaultDate));
      const offer = found.offers?.[0]?.id;
      if (!offer) throw new Error('The search returned no offers.');
      await turn(selection.replace(/(review offer )\S+/i, (_, prefix) => prefix + offer + '.'), offer);
      const named = await turn(name);
      if (!named.pending && !named.booking) await turn(yes);
      const turns = await readEvidence(id, sent);
      return { output: JSON.stringify({ link, offer, turns }) };
    } catch (error) {
      return { error: [error.message, link].filter(Boolean).join(' — ') };
    }
  }
};
