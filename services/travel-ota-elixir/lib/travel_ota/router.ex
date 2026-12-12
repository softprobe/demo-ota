defmodule TravelOta.Router do
  use Plug.Router

  alias TravelOta.Backend

  @max_json_bytes 10 * 1024 * 1024

  plug(:match)
  plug(:dispatch)

  post "/api/flights/search" do
    serve(conn, "Flight search failed", &Backend.search/1)
  end

  post "/api/flights/book" do
    serve(conn, "Flight booking failed", &Backend.book/1)
  end

  post "/api/flights/orders/query" do
    serve(conn, "Order query failed", &Backend.query/1)
  end

  post "/api/flights/payandissue" do
    serve(conn, nil, &Backend.pay/1)
  end

  match _ do
    send_resp(conn, 404, "")
  end

  defp serve(conn, title, respond) do
    case read_body(conn, length: @max_json_bytes) do
      {:ok, body, conn} ->
        case Jason.decode(body) do
          {:ok, input} when is_map(input) -> run(conn, title, respond, input)
          _ -> invalid_json(conn)
        end

      {:more, _body, conn} ->
        invalid_json(conn)

      {:error, _reason} ->
        invalid_json(conn)
    end
  end

  defp run(conn, title, respond, input) do
    json(conn, 200, respond.(input))
  rescue
    error in TravelOta.JourneyError ->
      if title do
        json(conn, 400, %{
          error: title,
          message: error.message,
          timestamp: DateTime.utc_now() |> DateTime.to_iso8601()
        })
      else
        send_resp(conn, 400, "")
      end
  end

  defp invalid_json(conn) do
    conn |> put_resp_content_type("text/plain") |> send_resp(400, "Invalid JSON request\n")
  end

  defp json(conn, status, result) do
    conn |> put_resp_content_type("application/json") |> send_resp(status, Jason.encode!(result))
  end
end
