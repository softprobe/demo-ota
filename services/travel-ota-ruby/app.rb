require "bigdecimal"
require "date"
require "json"
require "net/http"
require "time"

class TravelOta
  MAX_JSON_BYTES = 10 * 1024 * 1024
  ROUTES = {
    "/api/flights/search" => [:search, "Flight search failed"],
    "/api/flights/book" => [:book, "Flight booking failed"],
    "/api/flights/orders/query" => [:query, "Order query failed"],
    "/api/flights/payandissue" => [:pay, nil]
  }.freeze

  class JourneyError < StandardError
  end

  def initialize(settings = ENV)
    @airline_url = text(settings["AIRLINE_NDC_BASE_URL"], "https://spair.softprobe.ai/ndc/v21.3")
    @payment_url = text(settings["PAYMENT_SANDBOX_BASE_URL"], "http://127.0.0.1:8082")
    @notification_url = text(settings["NOTIFICATION_SANDBOX_BASE_URL"], "http://127.0.0.1:8083")
    @downstream = settings["OTA_DOWNSTREAM_ENABLED"].to_s.downcase != "false"
    @skip_email = settings["OTA_FAULT_SKIP_EMAIL"].to_s.downcase == "true"
    @tax_percent = settings["TENANT_SALES_REGION"].to_s.strip.casecmp?("EU") ? 20 : 8
    @contacts = {}
    @contacts_lock = Mutex.new
  end

  def call(env)
    operation, error_title = ROUTES.fetch(env["PATH_INFO"], [nil, nil])
    return [404, {}, []] unless operation
    return [405, { "allow" => "POST" }, []] unless env["REQUEST_METHOD"] == "POST"

    raw = env.fetch("rack.input").read(MAX_JSON_BYTES + 1).to_s
    raise JSON::ParserError if raw.bytesize > MAX_JSON_BYTES
    request = JSON.parse(raw)
    raise JSON::ParserError unless request.is_a?(Hash)

    json(200, send(operation, request))
  rescue JSON::ParserError
    [400, { "content-type" => "text/plain" }, ["Invalid JSON request\n"]]
  rescue JourneyError => error
    return [400, {}, []] unless error_title

    json(400, { error: error_title, message: error.message, timestamp: Time.now.iso8601 })
  end

  private

  def search(request)
    require_fields(request, %w[fromCity toCity tripType cabinClass], "route, trip type, and cabin class are required")
    passengers = request["passengerInfo"]
    raise JourneyError, "passenger info is required" unless passengers.is_a?(Hash)
    counts = %w[adults children infants].map { |key| passengers.fetch(key, key == "adults" ? 1 : 0) }
    if !counts.all?(Integer) || counts[0] < 1 || counts.drop(1).any?(&:negative?)
      raise JourneyError, "invalid passenger count"
    end

    date_string = request["departureDate"]
    date = Date.iso8601(date_string) if date_string.is_a?(String) && date_string.match?(/\A\d{4}-\d\d-\d\d\z/)
    raise JourneyError, "departure date must be a valid YYYY-MM-DD date" unless date

    criteria = {
      OriginDepCriteria: { IATA_LocationCode: request["fromCity"], Date: date_string },
      DestArrivalCriteria: { IATA_LocationCode: request["toCity"] }
    }
    result = airline("/airshopping", "IATA_AirShoppingRQ", { FlightCriteria: { OriginDestCriteria: criteria } })
    data = response(result, "IATA_AirShoppingRS")
    offers = Array(data.dig("OffersGroup", "CarrierOffers")).filter_map { |carrier| carrier["Offer"] }
    flights = offers.map { |offer| flight(offer) }
    summary = data.dig("DataLists", "Summary")
    summary ||= default_summary(flights, date) unless flights.empty?
    return { flights: flights } unless summary

    summary["totalResults"] ||= flights.length
    summary["sortBy"] = text(summary["sortBy"], "Best")
    %w[lowestPrice highestPrice].each { |key| summary[key] = with_tax(summary[key]) if summary[key] }
    summary["datePrices"] = Array(summary["datePrices"]).map do |day|
      day.merge("minPrice" => with_tax(day["minPrice"])).compact
    end
    { flights: flights, summary: summary }
  rescue Date::Error
    raise JourneyError, "departure date must be a valid YYYY-MM-DD date"
  end

  def flight(offer)
    journey = offer.fetch("JourneyOverview", {})
    departure = journey.fetch("Departure", {})
    arrival = journey.fetch("Arrival", {})
    airline = text(offer["OwnerCode"], "Airline")
    fares = Array(offer["OfferItem"]).map do |item|
      amount = item.dig("Price", "TotalAmount") || {}
      base = decimal(amount["Value"]) || BigDecimal("0")
      brand = text(item.dig("FareDetail", "FareBrand"), "Standard")
      {
        fareId: item["OfferItemID"], providerName: airline, basePrice: base.to_f, price: with_tax(base),
        currency: text(amount["CurCode"], "USD"), cabinClass: text(item.dig("FareDetail", "CabinClass"), "ECONOMY"),
        fareBrand: brand, description: brand, rating: 5, reviewCount: 500, recommended: false,
        baggageInfo: { cabinBags: 1, checkedBags: 1, cabinBagIncluded: true, checkedBagIncluded: true }
      }
    end
    {
      flightId: offer["OfferID"], flightNumber: journey["FlightNumber"],
      airlineCode: text(offer["OwnerCode"], "XX"), airlineName: airline,
      departureAirport: departure["IATA_LocationCode"], departureCity: text(departure["CityName"], departure["IATA_LocationCode"]),
      departureTime: departure["DateTime"], arrivalAirport: arrival["IATA_LocationCode"],
      arrivalCity: text(arrival["CityName"], arrival["IATA_LocationCode"]), arrivalTime: arrival["DateTime"],
      durationMinutes: duration(departure["DateTime"], arrival["DateTime"]), flightType: "DIRECT",
      hasWifi: true, hasPowerOutlet: true, co2Emission: "7% less CO2e than typical", fareOptions: fares
    }
  end

  def duration(start, finish)
    return 0 unless start.is_a?(String) && finish.is_a?(String) && start.length >= 19 && finish.length >= 19

    ((Time.iso8601(finish[0, 19] + "Z") - Time.iso8601(start[0, 19] + "Z")) / 60).to_i
  rescue ArgumentError
    0
  end

  def default_summary(flights, date)
    prices = flights.flat_map { |flight| flight.fetch(:fareOptions).map { |fare| fare.fetch(:basePrice) } }
    lowest, highest = prices.minmax
    {
      "lowestPrice" => lowest || 0, "highestPrice" => highest || 0,
      "datePrices" => Array.new(6) do |offset|
        { "date" => (date + offset).strftime("%d %b"), "minPrice" => lowest || 0, "selected" => offset.zero? }
      end
    }
  end

  def book(request)
    require_fields(request, %w[flightId fareId], "flight and fare are required")
    travelers = request["passengers"]
    contact = request["contactInfo"]
    unless travelers.is_a?(Array) && !travelers.empty? && travelers.all?(Hash) && contact.is_a?(Hash)
      raise JourneyError, "passengers and contact info are required"
    end

    offer_id = request["flightId"]
    fare_id = request["fareId"]
    passengers = travelers.map do |traveler|
      {
        PTC: traveler["passengerType"], Individual: { GivenName: traveler["firstName"], Surname: traveler["lastName"] },
        documentType: traveler["documentType"], documentNumber: traveler["documentNumber"]
      }
    end
    airline("/offerprice", "IATA_OfferPriceRQ", { PricedOffer: { OfferRefID: offer_id, OfferItemRefID: fare_id } })
    selected = { OfferRefID: offer_id, SelectedOfferItem: [{ OfferItemRefID: fare_id }] }
    data = airline("/ordercreate", "IATA_OrderCreateRQ", {
      CreateOrder: { AcceptSelectedQuotedOfferList: { SelectedPricedOffer: selected } },
      DataLists: { PaxList: passengers }
    })
    booking = read_booking(data)
    id = booking.fetch(:bookingId)
    recipient = [text(booking[:confirmationNumber], id), contact["email"]]
    @contacts_lock.synchronize { @contacts[id] = recipient }
    notify(id, recipient, "BOOKING_CONFIRMED")
    booking
  end

  def query(request)
    require_fields(request, %w[confirmationNumber passengerLastName], "confirmation number and passenger last name are required")
    data = airline("/orderretrieve", "IATA_OrderRetrieveRQ", {
      OrderValidationFilterCriteria: {
        BookingRefID: request["confirmationNumber"], PassengerLastName: request["passengerLastName"]
      }
    })
    read_booking(data)
  end

  def read_booking(data)
    order = response(data, "IATA_OrderViewRS")["Order"]
    raise JourneyError, "invalid OrderView response" unless order.is_a?(Hash) && text(order["OrderID"])

    {
      bookingId: order["OrderID"], confirmationNumber: order["BookingRefID"],
      status: text(order["StatusCode"], "CONFIRMED"), bookingDate: order["CreationDateTime"],
      flightInfo: order["FlightInfo"], passengers: order["Passengers"], paymentInfo: order["PaymentInfo"]
    }.compact
  end

  def pay(request)
    require_fields(request, %w[bookingId currency paymentMethod], "invalid payment details")
    amount = decimal(request["amount"])
    details = request["paymentDetails"]
    raise JourneyError, "invalid payment details" unless amount && amount >= BigDecimal("0.01") && details.is_a?(Hash)

    id, currency, method = request.values_at("bookingId", "currency", "paymentMethod")
    authorize(id, amount.to_f, currency, method, details["cardNumber"]) if @downstream
    fields = { Amount: amount.to_f, Currency: currency, PaymentMethod: method }
    data = airline("/orderchange", "IATA_OrderChangeRQ", {
      OrderChange: { Order: { OrderID: id }, PaymentFunctions: [fields] }
    }, { _ndcChangeType: "payment" })
    payment = response(data, "IATA_OrderViewRS")["Payment"]
    unless payment.is_a?(Hash) && payment["bookingId"] == id && text(payment["status"])
      raise JourneyError, "invalid payment response"
    end
    if payment["status"] == "SUCCESS"
      recipient = @contacts_lock.synchronize { @contacts.fetch(id, [id, nil]) }
      notify(id, recipient, "TICKET_ISSUED")
    end
    payment
  end

  def authorize(id, amount, currency, method, card)
    payload = { bookingId: id, amount: amount, currency: currency, paymentMethod: method }
    digits = card.to_s.gsub(/\s/, "")
    payload[:cardLast4] = digits[-4, 4] if digits.length >= 4
    result = post(@payment_url, "/v1/payments/authorize", payload)
    unless result["status"] == "AUTHORIZED" && text(result["authorizationId"])
      raise JourneyError, "payment authorization was rejected"
    end
  end

  def notify(id, recipient, event)
    return unless @downstream && !@skip_email

    confirmation, email = recipient
    payload = { bookingId: id, confirmationNumber: confirmation, eventType: event }
    payload[:recipientEmail] = email if email.is_a?(String) && !email.strip.empty?
    result = post(@notification_url, "/v1/notifications/confirmation", payload)
    raise JourneyError, "confirmation notification delivery failed" unless result["delivered"] == true
  end

  def airline(path, name, request, extra = {})
    post(@airline_url, path, { name => { Request: request } }.merge(extra))
  end

  def response(result, key)
    envelope = result[key]
    raise JourneyError, "invalid #{key} response" unless envelope.is_a?(Hash)

    error = envelope["Error"]
    raise JourneyError, text(error["DescText"], "airline operation failed") if error.is_a?(Hash)

    data = envelope["Response"]
    raise JourneyError, "invalid #{key} response" unless data.is_a?(Hash)

    data
  end

  def post(base, path, payload)
    uri = URI(base.delete_suffix("/") + path)
    request = Net::HTTP::Post.new(uri, { "Content-Type" => "application/json" })
    request.body = JSON.generate(payload)
    result = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", open_timeout: 5, read_timeout: 10) do |client|
      client.request(request)
    end
    raise JourneyError, "#{path} returned HTTP #{result.code}" unless result.is_a?(Net::HTTPSuccess)

    body = JSON.parse(result.body)
    raise JourneyError, "#{path} returned invalid JSON" unless body.is_a?(Hash)

    body
  rescue JSON::ParserError
    raise JourneyError, "#{path} returned invalid JSON"
  rescue SystemCallError, SocketError, Timeout::Error, OpenSSL::SSL::SSLError
    raise JourneyError, "#{path} unavailable"
  end

  def json(status, result)
    [status, { "content-type" => "application/json" }, [JSON.generate(result)]]
  end

  def require_fields(request, keys, message)
    return if keys.all? { |key| request[key].is_a?(String) && !request[key].strip.empty? }

    raise JourneyError, message
  end

  def text(value, fallback = nil)
    value.is_a?(String) && !value.empty? ? value : fallback
  end

  def decimal(value)
    number = BigDecimal(value.to_s, exception: false)
    number if number&.finite?
  end

  def with_tax(value)
    amount = decimal(value)
    (amount * (100 + @tax_percent) / 100).round(2).to_f if amount
  end
end
