defmodule TravelOta.MixProject do
  use Mix.Project

  def project do
    [app: :travel_ota, version: "3.0.0", elixir: "~> 1.19", deps: deps()]
  end

  def application do
    [mod: {TravelOta.Application, []}, extra_applications: [:logger]]
  end

  defp deps do
    [{:plug_cowboy, "== 2.9.0"}, {:jason, "== 1.4.5"}, {:req, "== 0.7.5"}]
  end
end
