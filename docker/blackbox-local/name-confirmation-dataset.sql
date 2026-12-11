WITH reviews AS (
    SELECT session_id, config_id, string_value AS observed_outcome
    FROM scores
    WHERE config_id = 'travel-agent-passenger-name-check'
      AND source = 'annotation' AND trace_id IS NULL AND span_id IS NULL
      AND timestamp >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '30 days'
    QUALIFY row_number() OVER (
        PARTITION BY session_id ORDER BY timestamp DESC, score_id DESC
    ) = 1
), turns AS (
    SELECT t.session_id, t.timestamp, t.span_id,
           json_extract_string(to_json(t.attributes), '$."sp.metadata.agent_version"') AS version,
           json_extract_string(t.http_request_body, '$.text') AS request_text,
           json_extract_string(to_json(t.attributes), '$."sp.input"') AS model_input,
           t.message_type, t.span_kind, t.http_request_method
    FROM traces t
    JOIN reviews r ON r.session_id = t.session_id
    WHERE t.agent_id = 'travel-agent' AND t.service_name = 'travel-agent'
      AND (t.message_type = 'travel-agent-turn' OR ends_with(t.message_type, '/messages'))
      AND t.timestamp >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '30 days'
), passenger_messages AS (
    -- Vercel records one message POST per turn. Earlier LangGraph recordings stored the turn on the root agent span.
    SELECT session_id, timestamp, span_id, version, request_text AS passenger_input
    FROM turns
    WHERE span_kind = 'Server' AND http_request_method = 'POST' AND version IS NOT NULL
    UNION ALL
    SELECT session_id, timestamp, span_id, version, json_extract_string(model_input, '$.messages[#-1].content')
    FROM turns
    WHERE message_type = 'travel-agent-turn' AND json_extract_string(model_input, '$.messages[#-1].role') = 'human'
), inputs AS (
    SELECT session_id, coalesce(max(version), 'unversioned') AS source_version,
           list(passenger_input ORDER BY timestamp, span_id) AS passenger_turns
    FROM passenger_messages
    WHERE passenger_input IS NOT NULL
    GROUP BY session_id
)
SELECT i.session_id AS source_session_id, i.source_version, i.passenger_turns,
       r.observed_outcome, c.description AS expected_behavior
FROM inputs i
JOIN reviews r USING (session_id)
JOIN score_configs c ON c.config_id = r.config_id
ORDER BY i.session_id
