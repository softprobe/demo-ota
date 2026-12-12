using System.Collections.Concurrent;
using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;

sealed class TravelBackend(HttpClient client)
{
    public const int MaxJsonBytes = 10 << 20;

    private readonly string airlineUrl = Setting("AIRLINE_NDC_BASE_URL", "https://spair.softprobe.ai/ndc/v21.3");
    private readonly string paymentUrl = Setting("PAYMENT_SANDBOX_BASE_URL", "http://127.0.0.1:8082");
    private readonly string notificationUrl = Setting("NOTIFICATION_SANDBOX_BASE_URL", "http://127.0.0.1:8083");
    private readonly bool downstream = !string.Equals(Environment.GetEnvironmentVariable("OTA_DOWNSTREAM_ENABLED"), "false", StringComparison.OrdinalIgnoreCase);
    private readonly bool skipEmail = string.Equals(Environment.GetEnvironmentVariable("OTA_FAULT_SKIP_EMAIL"), "true", StringComparison.OrdinalIgnoreCase);
    private readonly int taxPercent = string.Equals(Environment.GetEnvironmentVariable("TENANT_SALES_REGION")?.Trim(), "EU", StringComparison.OrdinalIgnoreCase) ? 20 : 8;
    private readonly ConcurrentDictionary<string, Contact> contacts = new();

    private sealed record Contact(string Confirmation, string Email);

    public async Task<object> Search(JsonElement input, CancellationToken cancellation)
    {
        var from = Get(input, "fromCity");
        var to = Get(input, "toCity");
        var passengers = At(input, "passengerInfo");
        if (!Required(from, to, Get(input, "tripType"), Get(input, "cabinClass")) || passengers.ValueKind != JsonValueKind.Object)
            throw new TravelRequestException("route, trip type, cabin class and passenger info are required");
        if (!DateOnly.TryParseExact(Get(input, "departureDate"), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var departureDate))
            throw new TravelRequestException("departure date must be a valid YYYY-MM-DD date");
        if (Count(passengers, "adults", 1) < 1 || Count(passengers, "children", 0) < 0 || Count(passengers, "infants", 0) < 0)
            throw new TravelRequestException("invalid passenger count");

        var request = Ndc("IATA_AirShoppingRQ", new
        {
            FlightCriteria = new { OriginDestCriteria = new
            {
                OriginDepCriteria = new { IATA_LocationCode = from, Date = departureDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) },
                DestArrivalCriteria = new { IATA_LocationCode = to },
            } },
        });
        var exchange = await Post(airlineUrl, "/airshopping", request, cancellation);
        var shopping = At(exchange, "IATA_AirShoppingRS");
        var response = NdcResponse(shopping, "invalid AirShopping response");
        var offers = Items(At(response, "OffersGroup", "CarrierOffers"))
            .Select(item => At(item, "Offer")).Where(item => item.ValueKind == JsonValueKind.Object).ToArray();
        var flights = offers.Select(Flight).ToArray();
        var summary = At(response, "DataLists", "Summary");
        if (summary.ValueKind != JsonValueKind.Object && flights.Length == 0)
            return new { flights };
        return new { flights, summary = SearchSummary(summary, offers, departureDate) };
    }

    private object Flight(JsonElement offer)
    {
        var owner = Get(offer, "OwnerCode");
        var journey = At(offer, "JourneyOverview");
        var departure = At(journey, "Departure");
        var arrival = At(journey, "Arrival");
        var from = Get(departure, "IATA_LocationCode");
        var to = Get(arrival, "IATA_LocationCode");
        var departureTime = Get(departure, "DateTime");
        var arrivalTime = Get(arrival, "DateTime");

        return new
        {
            flightId = Get(offer, "OfferID"), flightNumber = Get(journey, "FlightNumber"),
            airlineCode = Nonempty(owner, "XX"), airlineName = Nonempty(owner, "Airline"),
            departureAirport = from, departureCity = Get(departure, "CityName", from), departureTime,
            arrivalAirport = to, arrivalCity = Get(arrival, "CityName", to), arrivalTime,
            durationMinutes = FlightDuration(departureTime, arrivalTime),
            flightType = "DIRECT", hasWifi = true, hasPowerOutlet = true, co2Emission = "7% less CO2e than typical",
            fareOptions = Items(At(offer, "OfferItem")).Select(item =>
            {
                var total = At(item, "Price", "TotalAmount");
                var detail = At(item, "FareDetail");
                var basePrice = Amount(At(total, "Value")) ?? 0;
                var brand = Get(detail, "FareBrand", "Standard");
                return new
                {
                    fareId = Get(item, "OfferItemID"), providerName = Nonempty(owner, "Airline"),
                    basePrice, price = WithTax(basePrice), currency = Get(total, "CurCode", "USD"),
                    cabinClass = Get(detail, "CabinClass", "ECONOMY"), fareBrand = brand, description = brand,
                    rating = 5, reviewCount = 500, recommended = false,
                    baggageInfo = new { cabinBags = 1, checkedBags = 1, cabinBagIncluded = true, checkedBagIncluded = true },
                };
            }).ToArray(),
        };
    }

    private object SearchSummary(JsonElement summary, JsonElement[] offers, DateOnly departureDate)
    {
        if (summary.ValueKind == JsonValueKind.Object)
        {
            return new
            {
                totalResults = Count(summary, "totalResults", offers.Length), sortBy = Get(summary, "sortBy", "Best"),
                lowestPrice = WithTax(Amount(At(summary, "lowestPrice"))),
                highestPrice = WithTax(Amount(At(summary, "highestPrice"))),
                datePrices = Items(At(summary, "datePrices")).Select(price => new
                {
                    date = Get(price, "date"), minPrice = WithTax(Amount(At(price, "minPrice"))),
                    selected = At(price, "selected").ValueKind == JsonValueKind.True,
                }).ToArray(),
            };
        }
        var prices = offers.SelectMany(offer => Items(At(offer, "OfferItem")))
            .Select(item => Amount(At(item, "Price", "TotalAmount", "Value"))).OfType<decimal>().ToArray();
        var lowest = WithTax(prices.DefaultIfEmpty().Min());
        return new
        {
            totalResults = offers.Length, sortBy = "Best", lowestPrice = lowest,
            highestPrice = WithTax(prices.DefaultIfEmpty().Max()),
            datePrices = Enumerable.Range(0, 6).Select(offset => new
            {
                date = departureDate.AddDays(offset).ToString("dd MMM", CultureInfo.InvariantCulture),
                minPrice = lowest, selected = offset == 0,
            }).ToArray(),
        };
    }

    public async Task<object> Book(JsonElement input, CancellationToken cancellation)
    {
        var flightId = Get(input, "flightId");
        var fareId = Get(input, "fareId");
        var passengers = Items(At(input, "passengers")).ToArray();
        var contactInfo = At(input, "contactInfo");
        if (!Required(flightId, fareId) || passengers.Length == 0 || contactInfo.ValueKind != JsonValueKind.Object)
            throw new TravelRequestException("flight, fare, passengers and contact info are required");

        var offerPrice = Ndc("IATA_OfferPriceRQ", new { PricedOffer = new { OfferRefID = flightId, OfferItemRefID = fareId } });
        await Post(airlineUrl, "/offerprice", offerPrice, cancellation);
        var create = Ndc("IATA_OrderCreateRQ", new
        {
            CreateOrder = new { AcceptSelectedQuotedOfferList = new { SelectedPricedOffer = new
            {
                OfferRefID = flightId, SelectedOfferItem = new[] { new { OfferItemRefID = fareId } },
            } } },
            DataLists = new { PaxList = passengers.Select(passenger => new
            {
                PTC = Get(passenger, "passengerType"),
                Individual = new { GivenName = Get(passenger, "firstName"), Surname = Get(passenger, "lastName") },
                documentType = Get(passenger, "documentType"), documentNumber = Get(passenger, "documentNumber"),
            }).ToArray() },
        });
        var order = await ReadOrder("/ordercreate", create, cancellation);
        var bookingId = Get(order, "OrderID");
        var contact = new Contact(Get(order, "BookingRefID", bookingId), Get(contactInfo, "email"));
        contacts[bookingId] = contact;
        await Notify(bookingId, contact, "BOOKING_CONFIRMED", cancellation);
        return BookingReply(order);
    }

    public async Task<object> Query(JsonElement input, CancellationToken cancellation)
    {
        var confirmation = Get(input, "confirmationNumber");
        var lastName = Get(input, "passengerLastName");
        if (!Required(confirmation, lastName))
            throw new TravelRequestException("confirmation number and passenger last name are required");
        var request = Ndc("IATA_OrderRetrieveRQ", new
        {
            OrderValidationFilterCriteria = new { BookingRefID = confirmation, PassengerLastName = lastName },
        });
        return BookingReply(await ReadOrder("/orderretrieve", request, cancellation));
    }

    public async Task<object> Pay(JsonElement input, CancellationToken cancellation)
    {
        var bookingId = Get(input, "bookingId");
        var currency = Get(input, "currency");
        var method = Get(input, "paymentMethod");
        var amount = Amount(At(input, "amount"));
        var details = At(input, "paymentDetails");
        if (!Required(bookingId, currency, method) || amount is null or < 0.01m || details.ValueKind != JsonValueKind.Object)
            throw new TravelRequestException("invalid payment details");

        if (downstream)
            await Authorize(bookingId, amount.Value, currency, method, Get(details, "cardNumber"), cancellation);
        var request = Ndc("IATA_OrderChangeRQ", new
        {
            OrderChange = new
            {
                Order = new { OrderID = bookingId },
                PaymentFunctions = new[] { new { Amount = amount.Value, Currency = currency, PaymentMethod = method } },
            },
        });
        request["_ndcChangeType"] = "payment";
        var exchange = await Post(airlineUrl, "/orderchange", request, cancellation);
        var view = NdcResponse(At(exchange, "IATA_OrderViewRS"), "payment operation failed");
        var payment = At(view, "Payment");
        var status = Get(payment, "status");
        if (Get(payment, "bookingId") != bookingId || status == "")
            throw new TravelRequestException("invalid payment response");
        if (status == "SUCCESS")
        {
            var contact = contacts.GetValueOrDefault(bookingId, new Contact(bookingId, ""));
            await Notify(bookingId, contact, "TICKET_ISSUED", cancellation);
        }
        return payment;
    }

    private async Task<JsonElement> ReadOrder(string path, object request, CancellationToken cancellation)
    {
        var exchange = await Post(airlineUrl, path, request, cancellation);
        var view = NdcResponse(At(exchange, "IATA_OrderViewRS"), "invalid OrderView response");
        var order = At(view, "Order");
        if (Get(order, "OrderID") == "")
            throw new TravelRequestException("invalid OrderView response");
        return order;
    }

    private static object BookingReply(JsonElement order) => new
    {
        bookingId = Get(order, "OrderID"), confirmationNumber = Get(order, "BookingRefID"),
        status = Get(order, "StatusCode", "CONFIRMED"), bookingDate = Optional(order, "CreationDateTime"),
        flightInfo = Optional(order, "FlightInfo"), passengers = Optional(order, "Passengers"),
        paymentInfo = Optional(order, "PaymentInfo"),
    };

    private async Task Authorize(string bookingId, decimal amount, string currency, string method, string cardNumber, CancellationToken cancellation)
    {
        var request = new Dictionary<string, object>
        {
            ["bookingId"] = bookingId, ["amount"] = amount, ["currency"] = currency, ["paymentMethod"] = method,
        };
        var card = string.Concat(cardNumber.Where(character => !char.IsWhiteSpace(character)));
        if (card.Length >= 4)
            request["cardLast4"] = card[^4..];
        var response = await Post(paymentUrl, "/v1/payments/authorize", request, cancellation);
        if (Get(response, "status") != "AUTHORIZED" || Get(response, "authorizationId") == "")
            throw new TravelRequestException("payment authorization was rejected");
    }

    private async Task Notify(string bookingId, Contact contact, string eventType, CancellationToken cancellation)
    {
        if (!downstream || skipEmail)
            return;
        var request = new Dictionary<string, object>
        {
            ["bookingId"] = bookingId, ["confirmationNumber"] = contact.Confirmation, ["eventType"] = eventType,
        };
        if (!string.IsNullOrWhiteSpace(contact.Email))
            request["recipientEmail"] = contact.Email;
        var response = await Post(notificationUrl, "/v1/notifications/confirmation", request, cancellation);
        if (At(response, "delivered").ValueKind != JsonValueKind.True)
            throw new TravelRequestException("confirmation notification delivery failed");
    }

    private async Task<JsonElement> Post(string origin, string path, object request, CancellationToken cancellation)
    {
        try
        {
            using var body = JsonContent.Create(request, options: new JsonSerializerOptions());
            using var response = await client.PostAsync(origin.TrimEnd('/') + path, body, cancellation);
            if (!response.IsSuccessStatusCode)
                throw new TravelRequestException($"{path} returned HTTP {(int)response.StatusCode}");
            await response.Content.LoadIntoBufferAsync(MaxJsonBytes, cancellation);
            return await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: cancellation);
        }
        catch (HttpRequestException)
        {
            throw new TravelRequestException($"{path} unavailable");
        }
        catch (OperationCanceledException) when (!cancellation.IsCancellationRequested)
        {
            throw new TravelRequestException($"{path} unavailable");
        }
        catch (JsonException)
        {
            throw new TravelRequestException($"{path} returned invalid JSON");
        }
    }

    private static Dictionary<string, object> Ndc(string name, object request) => new() { [name] = new { Request = request } };

    private static JsonElement NdcResponse(JsonElement exchange, string message)
    {
        var error = At(exchange, "Error");
        if (error.ValueKind == JsonValueKind.Object)
            throw new TravelRequestException(Get(error, "DescText", message));
        var response = At(exchange, "Response");
        if (response.ValueKind != JsonValueKind.Object)
            throw new TravelRequestException(message);
        return response;
    }

    private static int FlightDuration(string departure, string arrival)
    {
        const string format = "yyyy-MM-dd'T'HH:mm:ss";
        return departure.Length >= 19 && arrival.Length >= 19
            && DateTime.TryParseExact(departure[..19], format, CultureInfo.InvariantCulture, DateTimeStyles.None, out var start)
            && DateTime.TryParseExact(arrival[..19], format, CultureInfo.InvariantCulture, DateTimeStyles.None, out var end)
            ? (int)(end - start).TotalMinutes : 0;
    }

    private decimal? WithTax(decimal? price) =>
        price.HasValue ? decimal.Round(price.Value * (100 + taxPercent) / 100, 2, MidpointRounding.AwayFromZero) : null;

    private static bool Required(params string[] fields) => fields.All(field => !string.IsNullOrWhiteSpace(field));
    private static string Setting(string name, string fallback) => Nonempty(Environment.GetEnvironmentVariable(name), fallback);
    private static string Nonempty(string? value, string fallback) => string.IsNullOrEmpty(value) ? fallback : value;
    private static IEnumerable<JsonElement> Items(JsonElement value) => value.ValueKind == JsonValueKind.Array ? value.EnumerateArray() : [];
    private static decimal? Amount(JsonElement value) => decimal.TryParse(Text(value), NumberStyles.Float, CultureInfo.InvariantCulture, out var amount) ? amount : null;
    private static int Count(JsonElement value, string field, int fallback) =>
        int.TryParse(Text(At(value, field)), NumberStyles.Integer, CultureInfo.InvariantCulture, out var count) ? count : fallback;
    private static string Get(JsonElement value, string field, string fallback = "") => Nonempty(Text(At(value, field)), fallback);
    private static JsonElement? Optional(JsonElement value, string field) =>
        At(value, field) is { ValueKind: not JsonValueKind.Undefined } property ? property : null;
    private static string Text(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.String => value.GetString() ?? "",
        JsonValueKind.Number => value.GetRawText(),
        _ => "",
    };

    private static JsonElement At(JsonElement value, params string[] path)
    {
        foreach (var field in path)
        {
            if (value.ValueKind != JsonValueKind.Object || !value.TryGetProperty(field, out value))
                return default;
        }
        return value;
    }
}

sealed class TravelRequestException(string message) : Exception(message);
