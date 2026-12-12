defmodule TravelOta.Application do
  use Application

  def start(_type, _args) do
    port = System.get_env("SERVER_PORT", "8081") |> String.to_integer()

    Supervisor.start_link(
      [
        %{
          id: TravelOta.Contacts,
          start: {Agent, :start_link, [fn -> %{} end, [name: TravelOta.Contacts]]}
        },
        {Plug.Cowboy,
         scheme: :http, plug: TravelOta.Router, options: [ip: {127, 0, 0, 1}, port: port]}
      ],
      strategy: :one_for_one,
      name: TravelOta.Supervisor
    )
  end
end
