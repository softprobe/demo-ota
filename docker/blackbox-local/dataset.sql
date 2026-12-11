SELECT t.session_id AS source_session_id,
       json_extract_string(t.http_request_body, '$.message') AS passenger_input,
       s.string_value AS expected_behavior
FROM traces AS t
JOIN scores AS s ON s.session_id = t.session_id
WHERE t.service_name = 'travel-sql-smoke'
  AND t.timestamp >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '7 days'
  AND s.timestamp >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '7 days'
  AND s.name = 'name_confirmation'
  AND s.source = 'annotation'
ORDER BY t.timestamp DESC
