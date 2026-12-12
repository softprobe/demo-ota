<?php

declare(strict_types=1);

use GuzzleHttp\Client;
use GuzzleHttp\Exception\GuzzleException;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Slim\App;

final class JourneyFailure extends RuntimeException {}

final class TravelOta
{
    private const MAX_JSON_BYTES = 10 * 1024 * 1024;
    private Client $http;
    private string $airlineUrl;
    private string $paymentUrl;
    private string $notificationUrl;
    private bool $downstream;
    private bool $skipEmail;
    private int $taxPercent;

    public function __construct()
    {
        $this->http = new Client(['timeout' => 10, 'http_errors' => false, 'allow_redirects' => false]);
        $this->airlineUrl = self::setting('AIRLINE_NDC_BASE_URL', 'https://spair.softprobe.ai/ndc/v21.3');
        $this->paymentUrl = self::setting('PAYMENT_SANDBOX_BASE_URL', 'http://127.0.0.1:8082');
        $this->notificationUrl = self::setting('NOTIFICATION_SANDBOX_BASE_URL', 'http://127.0.0.1:8083');
        $this->downstream = strcasecmp(self::setting('OTA_DOWNSTREAM_ENABLED', 'true'), 'false') !== 0;
        $this->skipEmail = strcasecmp(self::setting('OTA_FAULT_SKIP_EMAIL', 'false'), 'true') === 0;
        $this->taxPercent = strcasecmp(trim(self::setting('TENANT_SALES_REGION', 'MEA')), 'EU') === 0 ? 20 : 8;
    }

    public function registerRoutes(App $app): void
    {
        $routes = [
            '/api/flights/search' => [$this->search(...), 'Flight search failed'],
            '/api/flights/book' => [$this->book(...), 'Flight booking failed'],
            '/api/flights/orders/query' => [$this->query(...), 'Order query failed'],
            '/api/flights/payandissue' => [$this->pay(...), null],
        ];
        $parse = self::handle(...);
        foreach ($routes as $path => [$operation, $errorTitle]) {
            $app->post($path, static fn (ServerRequestInterface $request, ResponseInterface $response): ResponseInterface =>
                $parse($request, $response, $operation, $errorTitle));
        }
    }

    private static function handle(
        ServerRequestInterface $request,
        ResponseInterface $response,
        Closure $operation,
        ?string $errorTitle
    ): ResponseInterface {
        try {
            $body = $request->getBody()->read(self::MAX_JSON_BYTES + 1);
            if (strlen($body) > self::MAX_JSON_BYTES || !str_starts_with(ltrim($body), '{')) {
                throw new JsonException('Expected a JSON object');
            }
            $input = json_decode($body, true, flags: JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            $response->getBody()->write("Invalid JSON request\n");
            return $response->withStatus(400)->withHeader('Content-Type', 'text/plain');
        }

        try {
            return self::json($response, 200, $operation($input));
        } catch (JourneyFailure $error) {
            if ($errorTitle === null) {
                return $response->withStatus(400);
            }
            return self::json($response, 400, [
                'error' => $errorTitle, 'message' => $error->getMessage(), 'timestamp' => gmdate(DATE_ATOM),
            ]);
        }
    }

    private function search(array $input): array
    {
        self::requireFields($input, ['fromCity', 'toCity', 'tripType', 'cabinClass'], 'route, trip type and cabin class are required');
        $passengers = $input['passengerInfo'] ?? null;
        if (!is_array($passengers)) {
            throw new JourneyFailure('passenger info is required');
        }
        foreach (['adults' => 1, 'children' => 0, 'infants' => 0] as $key => $minimum) {
            $count = $passengers[$key] ?? $minimum;
            if (!is_int($count) || $count < $minimum) {
                throw new JourneyFailure('invalid passenger count');
            }
        }
        $dateText = $input['departureDate'] ?? null;
        $date = is_string($dateText) ? DateTimeImmutable::createFromFormat('!Y-m-d', $dateText) : false;
        if (!$date || $date->format('Y-m-d') !== $dateText) {
            throw new JourneyFailure('departure date must be a valid YYYY-MM-DD date');
        }

        $result = $this->airline('/airshopping', 'IATA_AirShoppingRQ', [
            'FlightCriteria' => ['OriginDestCriteria' => [
                'OriginDepCriteria' => ['IATA_LocationCode' => $input['fromCity'], 'Date' => $dateText],
                'DestArrivalCriteria' => ['IATA_LocationCode' => $input['toCity']],
            ]],
        ]);
        $data = self::response($result, 'IATA_AirShoppingRS');
        $flights = [];
        foreach ($data['OffersGroup']['CarrierOffers'] ?? [] as $carrier) {
            if (is_array($carrier['Offer'] ?? null)) {
                $flights[] = $this->flight($carrier['Offer']);
            }
        }
        $summary = $data['DataLists']['Summary'] ?? null;
        if (!is_array($summary) && $flights !== []) {
            $summary = $this->defaultSummary($flights, $date);
        }
        if (!is_array($summary)) {
            return ['flights' => $flights];
        }
        $summary['totalResults'] ??= count($flights);
        $summary['sortBy'] = self::text($summary['sortBy'] ?? null, 'Best');
        foreach (['lowestPrice', 'highestPrice'] as $field) {
            if (isset($summary[$field])) {
                $summary[$field] = $this->withTax($summary[$field]);
            }
        }
        $summary['datePrices'] ??= [];
        foreach ($summary['datePrices'] as &$day) {
            if (isset($day['minPrice'])) {
                $day['minPrice'] = $this->withTax($day['minPrice']);
            }
        }
        unset($day);
        return ['flights' => $flights, 'summary' => $summary];
    }

    private function flight(array $offer): array
    {
        $journey = $offer['JourneyOverview'] ?? [];
        $departure = $journey['Departure'] ?? [];
        $arrival = $journey['Arrival'] ?? [];
        $owner = $offer['OwnerCode'] ?? null;
        $fares = [];
        foreach ($offer['OfferItem'] ?? [] as $item) {
            $amount = $item['Price']['TotalAmount'] ?? [];
            $base = self::amount($amount['Value'] ?? null) ?? 0.0;
            $brand = self::text($item['FareDetail']['FareBrand'] ?? null, 'Standard');
            $fares[] = [
                'fareId' => $item['OfferItemID'] ?? '', 'providerName' => self::text($owner, 'Airline'),
                'basePrice' => $base, 'price' => $this->withTax($base), 'currency' => self::text($amount['CurCode'] ?? null, 'USD'),
                'cabinClass' => self::text($item['FareDetail']['CabinClass'] ?? null, 'ECONOMY'),
                'fareBrand' => $brand, 'description' => $brand, 'rating' => 5, 'reviewCount' => 500, 'recommended' => false,
                'baggageInfo' => ['cabinBags' => 1, 'checkedBags' => 1, 'cabinBagIncluded' => true, 'checkedBagIncluded' => true],
            ];
        }
        $departureCode = $departure['IATA_LocationCode'] ?? '';
        $arrivalCode = $arrival['IATA_LocationCode'] ?? '';
        $start = $departure['DateTime'] ?? '';
        $end = $arrival['DateTime'] ?? '';
        return [
            'flightId' => $offer['OfferID'] ?? '', 'flightNumber' => $journey['FlightNumber'] ?? '',
            'airlineCode' => self::text($owner, 'XX'), 'airlineName' => self::text($owner, 'Airline'),
            'departureAirport' => $departureCode, 'departureCity' => self::text($departure['CityName'] ?? null, $departureCode),
            'departureTime' => $start, 'arrivalAirport' => $arrivalCode, 'arrivalTime' => $end,
            'arrivalCity' => self::text($arrival['CityName'] ?? null, $arrivalCode), 'durationMinutes' => self::duration($start, $end),
            'flightType' => 'DIRECT', 'hasWifi' => true, 'hasPowerOutlet' => true,
            'co2Emission' => '7% less CO2e than typical', 'fareOptions' => $fares,
        ];
    }

    private static function duration(string $start, string $end): int
    {
        $utc = new DateTimeZone('UTC');
        $departure = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:s', substr($start, 0, 19), $utc);
        $arrival = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:s', substr($end, 0, 19), $utc);
        return $departure && $arrival ? intdiv($arrival->getTimestamp() - $departure->getTimestamp(), 60) : 0;
    }

    private function defaultSummary(array $flights, DateTimeImmutable $date): array
    {
        $prices = array_merge(...array_map(static fn (array $flight): array => array_column($flight['fareOptions'], 'basePrice'), $flights));
        $minimum = $prices === [] ? 0.0 : min($prices);
        $days = [];
        for ($offset = 0; $offset < 6; ++$offset) {
            $days[] = ['date' => $date->modify("+$offset days")->format('d M'), 'minPrice' => $minimum, 'selected' => $offset === 0];
        }
        return ['lowestPrice' => $minimum, 'highestPrice' => $prices === [] ? 0.0 : max($prices), 'datePrices' => $days];
    }

    private function book(array $input): array
    {
        self::requireFields($input, ['flightId', 'fareId'], 'flight and fare are required');
        $contact = $input['contactInfo'] ?? null;
        $travelers = $input['passengers'] ?? null;
        if (!is_array($contact) || !is_array($travelers) || $travelers === []) {
            throw new JourneyFailure('passengers and contact info are required');
        }
        $passengers = [];
        foreach ($travelers as $traveler) {
            if (!is_array($traveler)) {
                throw new JourneyFailure('invalid passenger details');
            }
            $passengers[] = [
                'PTC' => $traveler['passengerType'] ?? '',
                'Individual' => ['GivenName' => $traveler['firstName'] ?? '', 'Surname' => $traveler['lastName'] ?? ''],
                'documentType' => $traveler['documentType'] ?? '', 'documentNumber' => $traveler['documentNumber'] ?? '',
            ];
        }
        $offer = $input['flightId'];
        $fare = $input['fareId'];
        $this->airline('/offerprice', 'IATA_OfferPriceRQ', ['PricedOffer' => ['OfferRefID' => $offer, 'OfferItemRefID' => $fare]]);
        $selected = ['OfferRefID' => $offer, 'SelectedOfferItem' => [['OfferItemRefID' => $fare]]];
        $booking = self::booking($this->airline('/ordercreate', 'IATA_OrderCreateRQ', [
            'CreateOrder' => ['AcceptSelectedQuotedOfferList' => ['SelectedPricedOffer' => $selected]],
            'DataLists' => ['PaxList' => $passengers],
        ]));
        $id = $booking['bookingId'];
        $recipient = [self::text($booking['confirmationNumber'] ?? null, $id), $contact['email'] ?? ''];
        if ($this->downstream && !$this->skipEmail) {
            self::storeContact($id, $recipient);
        }
        $this->notify($id, $recipient, 'BOOKING_CONFIRMED');
        return $booking;
    }

    private function query(array $input): array
    {
        self::requireFields($input, ['confirmationNumber', 'passengerLastName'], 'confirmation and passenger last name are required');
        return self::booking($this->airline('/orderretrieve', 'IATA_OrderRetrieveRQ', [
            'OrderValidationFilterCriteria' => [
                'BookingRefID' => $input['confirmationNumber'], 'PassengerLastName' => $input['passengerLastName'],
            ],
        ]));
    }

    private static function booking(array $result): array
    {
        $order = self::response($result, 'IATA_OrderViewRS')['Order'] ?? null;
        if (!is_array($order) || self::text($order['OrderID'] ?? null) === '') {
            throw new JourneyFailure('invalid OrderView response');
        }
        return array_filter([
            'bookingId' => $order['OrderID'], 'confirmationNumber' => $order['BookingRefID'] ?? null,
            'status' => self::text($order['StatusCode'] ?? null, 'CONFIRMED'), 'bookingDate' => $order['CreationDateTime'] ?? null,
            'flightInfo' => $order['FlightInfo'] ?? null, 'passengers' => $order['Passengers'] ?? null,
            'paymentInfo' => $order['PaymentInfo'] ?? null,
        ], static fn (mixed $value): bool => $value !== null);
    }

    private function pay(array $input): array
    {
        self::requireFields($input, ['bookingId', 'currency', 'paymentMethod'], 'invalid payment details');
        $amount = self::amount($input['amount'] ?? null);
        $details = $input['paymentDetails'] ?? null;
        if ($amount === null || $amount < 0.01 || !is_array($details)) {
            throw new JourneyFailure('invalid payment details');
        }
        $id = $input['bookingId'];
        $currency = $input['currency'];
        $method = $input['paymentMethod'];
        if ($this->downstream) {
            $this->authorize($id, $amount, $currency, $method, $details['cardNumber'] ?? null);
        }
        $result = $this->airline('/orderchange', 'IATA_OrderChangeRQ', [
            'OrderChange' => [
                'Order' => ['OrderID' => $id],
                'PaymentFunctions' => [['Amount' => $amount, 'Currency' => $currency, 'PaymentMethod' => $method]],
            ],
        ], ['_ndcChangeType' => 'payment']);
        $payment = self::response($result, 'IATA_OrderViewRS')['Payment'] ?? null;
        if (!is_array($payment) || ($payment['bookingId'] ?? null) !== $id || self::text($payment['status'] ?? null) === '') {
            throw new JourneyFailure('invalid payment response');
        }
        if ($payment['status'] === 'SUCCESS') {
            $this->notify($id, self::loadContact($id), 'TICKET_ISSUED');
        }
        return $payment;
    }

    private function authorize(string $id, float $amount, string $currency, string $method, mixed $card): void
    {
        $payload = ['bookingId' => $id, 'amount' => $amount, 'currency' => $currency, 'paymentMethod' => $method];
        $number = preg_replace('/\s+/', '', self::text($card));
        if (strlen($number) >= 4) {
            $payload['cardLast4'] = substr($number, -4);
        }
        $result = $this->post($this->paymentUrl, '/v1/payments/authorize', $payload);
        if (($result['status'] ?? null) !== 'AUTHORIZED' || self::text($result['authorizationId'] ?? null) === '') {
            throw new JourneyFailure('payment authorization was rejected');
        }
    }

    private function notify(string $id, array $recipient, string $event): void
    {
        if (!$this->downstream || $this->skipEmail) {
            return;
        }
        [$confirmation, $email] = $recipient;
        $payload = ['bookingId' => $id, 'confirmationNumber' => $confirmation, 'eventType' => $event];
        if (trim(self::text($email)) !== '') {
            $payload['recipientEmail'] = $email;
        }
        $result = $this->post($this->notificationUrl, '/v1/notifications/confirmation', $payload);
        if (($result['delivered'] ?? false) !== true) {
            throw new JourneyFailure('confirmation notification delivery failed');
        }
    }

    private static function contactPath(string $id): string
    {
        return sys_get_temp_dir() . '/ota-contacts/' . hash('sha256', $id) . '.json';
    }

    private static function storeContact(string $id, array $recipient): void
    {
        $path = self::contactPath($id);
        $directory = dirname($path);
        if (!is_dir($directory) && !@mkdir($directory, 0700) && !is_dir($directory)) {
            throw new JourneyFailure('booking contact could not be stored');
        }
        $temporary = tempnam($directory, 'contact-');
        if ($temporary === false) {
            throw new JourneyFailure('booking contact could not be stored');
        }
        if (file_put_contents($temporary, json_encode($recipient, JSON_THROW_ON_ERROR)) === false || !rename($temporary, $path)) {
            @unlink($temporary);
            throw new JourneyFailure('booking contact could not be stored');
        }
    }

    private static function loadContact(string $id): array
    {
        $path = self::contactPath($id);
        if (!is_file($path)) {
            return [$id, ''];
        }
        $raw = file_get_contents($path);
        $record = $raw === false ? null : json_decode($raw, true);
        return is_array($record) && count($record) === 2 ? $record : [$id, ''];
    }

    private function airline(string $path, string $name, array $request, array $extra = []): array
    {
        return $this->post($this->airlineUrl, $path, [$name => ['Request' => $request]] + $extra);
    }

    private static function response(array $result, string $key): array
    {
        $envelope = $result[$key] ?? null;
        if (!is_array($envelope)) {
            throw new JourneyFailure("invalid $key response");
        }
        if (is_array($envelope['Error'] ?? null)) {
            throw new JourneyFailure(self::text($envelope['Error']['DescText'] ?? null, 'airline operation failed'));
        }
        $response = $envelope['Response'] ?? null;
        if (!is_array($response)) {
            throw new JourneyFailure("invalid $key response");
        }
        return $response;
    }

    private function post(string $base, string $path, array $payload): array
    {
        try {
            $result = $this->http->post(rtrim($base, '/') . $path, ['json' => $payload]);
        } catch (GuzzleException) {
            throw new JourneyFailure("$path unavailable");
        }
        $status = $result->getStatusCode();
        if ($status < 200 || $status >= 300) {
            throw new JourneyFailure("$path returned HTTP $status");
        }
        try {
            $decoded = json_decode($result->getBody()->read(self::MAX_JSON_BYTES + 1), true, flags: JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new JourneyFailure("$path returned invalid JSON");
        }
        if (!is_array($decoded)) {
            throw new JourneyFailure("$path returned invalid JSON");
        }
        return $decoded;
    }

    private static function json(ResponseInterface $response, int $status, array $result): ResponseInterface
    {
        $response->getBody()->write(json_encode($result, JSON_THROW_ON_ERROR));
        return $response->withStatus($status)->withHeader('Content-Type', 'application/json');
    }

    private static function requireFields(array $input, array $keys, string $error): void
    {
        foreach ($keys as $key) {
            if (trim(self::text($input[$key] ?? null)) === '') {
                throw new JourneyFailure($error);
            }
        }
    }

    private static function text(mixed $value, string $fallback = ''): string
    {
        return is_string($value) && $value !== '' ? $value : $fallback;
    }

    private static function amount(mixed $value): ?float
    {
        return is_numeric($value) && is_finite((float) $value) ? (float) $value : null;
    }

    private function withTax(mixed $value): ?float
    {
        $amount = self::amount($value);
        return $amount === null ? null : round($amount * (100 + $this->taxPercent) / 100, 2);
    }

    private static function setting(string $name, string $fallback): string
    {
        return self::text(getenv($name), $fallback);
    }
}
