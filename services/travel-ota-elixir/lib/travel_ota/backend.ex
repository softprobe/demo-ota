defmodule TravelOta.JourneyError do
  defexception [:message]
end

defmodule TravelOta.Backend do
  alias TravelOta.{Contacts, JourneyError}

  def search(input) do
    require_fields(
      input,
      ~w(fromCity toCity tripType cabinClass),
      "route, trip type and cabin class are required"
    )

    passengers = input["passengerInfo"]
    unless is_map(passengers), do: fail("passenger info is required")

    Enum.each([{"adults", 1}, {"children", 0}, {"infants", 0}], fn {kind, minimum} ->
      count = Map.get(passengers, kind, minimum)
      unless is_integer(count) and count >= minimum, do: fail("invalid passenger count")
    end)

    departure_date = input["departureDate"]

    date =
      case is_binary(departure_date) && Date.from_iso8601(departure_date) do
        {:ok, date} -> date
        _ -> fail("departure date must be a valid YYYY-MM-DD date")
      end

    data =
      airline("/airshopping", "IATA_AirShoppingRQ", %{
        "FlightCriteria" => %{
          "OriginDestCriteria" => %{
            "OriginDepCriteria" => %{
              "IATA_LocationCode" => input["fromCity"],
              "Date" => departure_date
            },
            "DestArrivalCriteria" => %{"IATA_LocationCode" => input["toCity"]}
          }
        }
      })
      |> response("IATA_AirShoppingRS")

    offers = get_in(data, ["OffersGroup", "CarrierOffers"]) || []

    tax_percent =
      if String.upcase(String.trim(setting("TENANT_SALES_REGION", "MEA"))) == "EU",
        do: 20,
        else: 8

    flights = for %{"Offer" => offer} <- offers, is_map(offer), do: flight(offer, tax_percent)

    summary = get_in(data, ["DataLists", "Summary"]) || default_summary(flights, date)

    if is_map(summary) do
      days = Map.get(summary, "datePrices") || []

      summary =
        summary
        |> Map.put("totalResults", Map.get(summary, "totalResults") || length(flights))
        |> Map.put("sortBy", text(summary["sortBy"], "Best"))
        |> apply_tax("lowestPrice", tax_percent)
        |> apply_tax("highestPrice", tax_percent)
        |> Map.put("datePrices", Enum.map(days, &apply_tax(&1, "minPrice", tax_percent)))

      %{flights: flights, summary: summary}
    else
      %{flights: flights}
    end
  end

  def book(input) do
    require_fields(input, ~w(flightId fareId), "flight and fare are required")
    travelers = input["passengers"]
    contact = input["contactInfo"]

    unless is_list(travelers) and travelers != [] and is_map(contact),
      do: fail("passengers and contact info are required")

    passengers =
      Enum.map(travelers, fn traveler ->
        unless is_map(traveler), do: fail("invalid passenger details")

        %{
          "PTC" => text(traveler["passengerType"]),
          "Individual" => %{
            "GivenName" => text(traveler["firstName"]),
            "Surname" => text(traveler["lastName"])
          },
          "documentType" => text(traveler["documentType"]),
          "documentNumber" => text(traveler["documentNumber"])
        }
      end)

    offer = input["flightId"]
    fare = input["fareId"]

    airline("/offerprice", "IATA_OfferPriceRQ", %{
      "PricedOffer" => %{"OfferRefID" => offer, "OfferItemRefID" => fare}
    })

    data =
      airline("/ordercreate", "IATA_OrderCreateRQ", %{
        "CreateOrder" => %{
          "AcceptSelectedQuotedOfferList" => %{
            "SelectedPricedOffer" => %{
              "OfferRefID" => offer,
              "SelectedOfferItem" => [%{"OfferItemRefID" => fare}]
            }
          }
        },
        "DataLists" => %{"PaxList" => passengers}
      })

    booked = booking(data)
    id = booked.bookingId
    recipient = {text(booked.confirmationNumber, id), contact["email"]}
    Agent.update(Contacts, &Map.put(&1, id, recipient))
    notify(id, recipient, "BOOKING_CONFIRMED")
    booked
  end

  def query(input) do
    require_fields(
      input,
      ~w(confirmationNumber passengerLastName),
      "confirmation and passenger last name are required"
    )

    airline("/orderretrieve", "IATA_OrderRetrieveRQ", %{
      "OrderValidationFilterCriteria" => %{
        "BookingRefID" => input["confirmationNumber"],
        "PassengerLastName" => input["passengerLastName"]
      }
    })
    |> booking()
  end

  def pay(input) do
    require_fields(input, ~w(bookingId currency paymentMethod), "invalid payment details")
    amount = amount(input["amount"])
    details = input["paymentDetails"]

    unless is_number(amount) and amount >= 0.01 and is_map(details),
      do: fail("invalid payment details")

    id = input["bookingId"]
    currency = input["currency"]
    method = input["paymentMethod"]
    if downstream?(), do: authorize(id, amount, currency, method, details["cardNumber"])

    data =
      airline(
        "/orderchange",
        "IATA_OrderChangeRQ",
        %{
          "OrderChange" => %{
            "Order" => %{"OrderID" => id},
            "PaymentFunctions" => [
              %{"Amount" => amount, "Currency" => currency, "PaymentMethod" => method}
            ]
          }
        },
        %{"_ndcChangeType" => "payment"}
      )
      |> response("IATA_OrderViewRS")

    payment = data["Payment"]

    unless is_map(payment) and payment["bookingId"] == id and text(payment["status"]) != "",
      do: fail("invalid payment response")

    if payment["status"] == "SUCCESS" do
      recipient = Agent.get(Contacts, &Map.get(&1, id, {id, nil}))
      notify(id, recipient, "TICKET_ISSUED")
    end

    payment
  end

  defp flight(offer, tax_percent) do
    journey = offer["JourneyOverview"] || %{}
    departure = journey["Departure"] || %{}
    arrival = journey["Arrival"] || %{}
    owner = offer["OwnerCode"]
    departure_code = text(departure["IATA_LocationCode"])
    arrival_code = text(arrival["IATA_LocationCode"])

    fares =
      Enum.map(offer["OfferItem"] || [], fn item ->
        total = get_in(item, ["Price", "TotalAmount"]) || %{}
        base = amount(total["Value"]) || 0.0
        brand = text(get_in(item, ["FareDetail", "FareBrand"]), "Standard")

        %{
          fareId: item["OfferItemID"],
          providerName: text(owner, "Airline"),
          basePrice: base,
          price: taxed(base, tax_percent),
          currency: text(total["CurCode"], "USD"),
          cabinClass: text(get_in(item, ["FareDetail", "CabinClass"]), "ECONOMY"),
          fareBrand: brand,
          description: brand,
          rating: 5,
          reviewCount: 500,
          recommended: false,
          baggageInfo: %{
            cabinBags: 1,
            checkedBags: 1,
            cabinBagIncluded: true,
            checkedBagIncluded: true
          }
        }
      end)

    %{
      flightId: offer["OfferID"],
      flightNumber: journey["FlightNumber"],
      airlineCode: text(owner, "XX"),
      airlineName: text(owner, "Airline"),
      departureAirport: departure_code,
      departureCity: text(departure["CityName"], departure_code),
      departureTime: departure["DateTime"],
      arrivalAirport: arrival_code,
      arrivalCity: text(arrival["CityName"], arrival_code),
      arrivalTime: arrival["DateTime"],
      durationMinutes: duration(departure["DateTime"], arrival["DateTime"]),
      flightType: "DIRECT",
      hasWifi: true,
      hasPowerOutlet: true,
      co2Emission: "7% less CO2e than typical",
      fareOptions: fares
    }
  end

  defp duration(start, finish) when is_binary(start) and is_binary(finish) do
    with {:ok, departure, _} <- DateTime.from_iso8601(String.slice(start, 0, 19) <> "Z"),
         {:ok, arrival, _} <- DateTime.from_iso8601(String.slice(finish, 0, 19) <> "Z") do
      div(DateTime.diff(arrival, departure), 60)
    else
      _ -> 0
    end
  end

  defp duration(_, _), do: 0

  defp default_summary([], _date), do: nil

  defp default_summary(flights, date) do
    prices = for flight <- flights, fare <- flight.fareOptions, do: fare.basePrice
    {minimum, maximum} = Enum.min_max(prices, fn -> {0.0, 0.0} end)

    days =
      for offset <- 0..5 do
        %{
          "date" => Calendar.strftime(Date.add(date, offset), "%d %b"),
          "minPrice" => minimum,
          "selected" => offset == 0
        }
      end

    %{"lowestPrice" => minimum, "highestPrice" => maximum, "datePrices" => days}
  end

  defp booking(result) do
    order = response(result, "IATA_OrderViewRS")["Order"]
    unless is_map(order) and text(order["OrderID"]) != "", do: fail("invalid OrderView response")

    %{
      bookingId: order["OrderID"],
      confirmationNumber: text(order["BookingRefID"]),
      status: text(order["StatusCode"], "CONFIRMED"),
      bookingDate: order["CreationDateTime"],
      flightInfo: order["FlightInfo"],
      passengers: order["Passengers"],
      paymentInfo: order["PaymentInfo"]
    }
    |> Map.reject(fn {_key, value} -> is_nil(value) end)
  end

  defp authorize(id, amount, currency, method, card) do
    payload = %{bookingId: id, amount: amount, currency: currency, paymentMethod: method}
    number = text(card) |> String.replace(~r/\s/, "")

    payload =
      if String.length(number) >= 4,
        do: Map.put(payload, :cardLast4, String.slice(number, -4, 4)),
        else: payload

    result =
      post(
        setting("PAYMENT_SANDBOX_BASE_URL", "http://127.0.0.1:8082"),
        "/v1/payments/authorize",
        payload
      )

    unless result["status"] == "AUTHORIZED" and text(result["authorizationId"]) != "",
      do: fail("payment authorization was rejected")
  end

  defp notify(id, {confirmation, email}, event) do
    if downstream?() and String.downcase(setting("OTA_FAULT_SKIP_EMAIL", "false")) != "true" do
      payload = %{bookingId: id, confirmationNumber: confirmation, eventType: event}

      payload =
        if String.trim(text(email)) != "",
          do: Map.put(payload, :recipientEmail, email),
          else: payload

      result =
        post(
          setting("NOTIFICATION_SANDBOX_BASE_URL", "http://127.0.0.1:8083"),
          "/v1/notifications/confirmation",
          payload
        )

      unless result["delivered"] == true, do: fail("confirmation notification delivery failed")
    end
  end

  defp airline(path, name, request, extra \\ %{}) do
    post(
      setting("AIRLINE_NDC_BASE_URL", "https://spair.softprobe.ai/ndc/v21.3"),
      path,
      Map.put(extra, name, %{"Request" => request})
    )
  end

  defp response(result, name) do
    case result[name] do
      %{"Error" => %{} = error} -> fail(text(error["DescText"], "airline operation failed"))
      %{"Response" => data} when is_map(data) -> data
      _ -> fail("invalid #{name} response")
    end
  end

  defp post(base, path, payload) do
    case Req.post(String.trim_trailing(base, "/") <> path,
           json: payload,
           retry: false,
           redirect: false,
           receive_timeout: 10_000
         ) do
      {:ok, %{status: status, body: body}} when status in 200..299 and is_map(body) -> body
      {:ok, %{status: status}} when status in 200..299 -> fail("#{path} returned invalid JSON")
      {:ok, %{status: status}} -> fail("#{path} returned HTTP #{status}")
      {:error, _reason} -> fail("#{path} unavailable")
    end
  end

  defp require_fields(input, keys, message) do
    unless Enum.all?(keys, &(String.trim(text(input[&1])) != "")), do: fail(message)
  end

  defp text(value, fallback \\ "")
  defp text(value, _fallback) when is_binary(value) and value != "", do: value
  defp text(_, fallback), do: fallback

  defp amount(value) when is_number(value), do: value * 1.0

  defp amount(value) when is_binary(value) do
    case Float.parse(value) do
      {amount, ""} -> amount
      _ -> nil
    end
  end

  defp amount(_), do: nil

  defp taxed(value, percent), do: Float.round(value * (100 + percent) / 100, 2)

  defp apply_tax(data, field, percent) do
    case amount(data[field]) do
      nil -> data
      value -> Map.put(data, field, taxed(value, percent))
    end
  end

  defp downstream?, do: String.downcase(setting("OTA_DOWNSTREAM_ENABLED", "true")) != "false"
  defp setting(name, fallback), do: text(System.get_env(name), fallback)
  defp fail(message), do: raise(JourneyError, message: message)
end
