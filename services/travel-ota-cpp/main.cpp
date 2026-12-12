#include <algorithm>
#include <chrono>
#include <cctype>
#include <cmath>
#include <cstdlib>
#include <ctime>
#include <iomanip>
#include <iostream>
#include <map>
#include <memory>
#include <mutex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

#include <curl/curl.h>
#include <httplib.h>
#include <nlohmann/json.hpp>

using Json = nlohmann::json;
using namespace std::chrono;

namespace {
constexpr std::size_t max_json_bytes = 10 << 20;
const Json null;
const Json empty_array = Json::array();
const std::string airline_default = "https://spair.softprobe.ai/ndc/v21.3";

std::string setting(const char* name, const std::string& default_value) {
    const char* value = std::getenv(name);
    return value && *value ? value : default_value;
}

const Json& member(const Json& value, const char* key) {
    const auto it = value.find(key);
    return it == value.end() ? null : *it;
}

const Json& array(const Json& value) {
    return value.is_array() ? value : empty_array;
}

std::string text(const Json& value, const std::string& default_value = {}) {
    if (value.is_string()) {
        auto result = value.get<std::string>();
        if (!result.empty()) {
            return result;
        }
    }
    return default_value;
}

std::string required(const Json& input, const char* key) {
    auto value = text(member(input, key));
    if (value.find_first_not_of(" \r\n\t") == std::string::npos) {
        throw std::runtime_error(std::string{key} + " is required");
    }
    return value;
}

double amount(const Json& value) {
    if (value.is_number()) {
        auto result = value.get<double>();
        if (std::isfinite(result)) {
            return result;
        }
    }
    if (value.is_string()) {
        auto raw = value.get<std::string>();
        std::size_t length = 0;
        auto result = std::stod(raw, &length);
        if (length == raw.size() && std::isfinite(result)) {
            return result;
        }
    }
    throw std::runtime_error("invalid amount");
}

double with_tax(double amount, int percent) {
    return std::round(amount * (100 + percent)) / 100;
}

year_month_day parse_date(std::string_view value) {
    if (value.size() != 10 || value[4] != '-' || value[7] != '-') {
        throw std::runtime_error("departure date must be YYYY-MM-DD");
    }
    std::tm fields{};
    std::istringstream input{std::string{value}};
    input >> std::get_time(&fields, "%Y-%m-%d");
    auto date = year(fields.tm_year + 1900) / month(fields.tm_mon + 1) / day(fields.tm_mday);
    if (!input || !input.eof() || !date.ok()) {
        throw std::runtime_error("invalid departure date");
    }
    return date;
}

int duration_minutes(const std::string& departure, const std::string& arrival) {
    auto parse = [](const std::string& value) {
        if (value.size() < 19) {
            throw std::runtime_error("invalid flight time");
        }
        std::tm fields{};
        std::istringstream input{value.substr(0, 19)};
        input >> std::get_time(&fields, "%Y-%m-%dT%H:%M:%S");
        if (!input) {
            throw std::runtime_error("invalid flight time");
        }
        return timegm(&fields);
    };
    return (parse(arrival) - parse(departure)) / 60;
}

std::size_t receive(char* data, std::size_t size, std::size_t count, void* target) {
    auto* body = static_cast<std::string*>(target);
    const auto bytes = size * count;
    if (bytes > max_json_bytes - body->size()) {
        return 0;
    }
    body->append(data, bytes);
    return bytes;
}

Json post(const std::string& base, const std::string& path, const Json& data) {
    std::unique_ptr<CURL, decltype(&curl_easy_cleanup)> client(curl_easy_init(), &curl_easy_cleanup);
    if (!client) {
        throw std::runtime_error("could not create HTTP client");
    }
    std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)>
        headers(curl_slist_append(nullptr, "Content-Type: application/json"), &curl_slist_free_all);
    std::string url = base.substr(0, base.find_last_not_of('/') + 1) + path;
    std::string payload = data.dump();
    std::string response;
    curl_easy_setopt(client.get(), CURLOPT_URL, url.c_str());
    curl_easy_setopt(client.get(), CURLOPT_HTTPHEADER, headers.get());
    curl_easy_setopt(client.get(), CURLOPT_POSTFIELDS, payload.c_str());
    curl_easy_setopt(client.get(), CURLOPT_POSTFIELDSIZE_LARGE, static_cast<curl_off_t>(payload.size()));
    curl_easy_setopt(client.get(), CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(client.get(), CURLOPT_TIMEOUT, 10L);
    curl_easy_setopt(client.get(), CURLOPT_CONNECTTIMEOUT, 5L);
    curl_easy_setopt(client.get(), CURLOPT_WRITEFUNCTION, &receive);
    curl_easy_setopt(client.get(), CURLOPT_WRITEDATA, &response);
    auto result = curl_easy_perform(client.get());
    if (result != CURLE_OK) {
        throw std::runtime_error(path + " unavailable: " + curl_easy_strerror(result));
    }
    long status = 0;
    curl_easy_getinfo(client.get(), CURLINFO_RESPONSE_CODE, &status);
    if (status < 200 || status >= 300) {
        throw std::runtime_error(path + " returned HTTP " + std::to_string(status));
    }
    return Json::parse(response);
}

struct Contact {
    std::string confirmation;
    std::string email;
};

class Backend {
public:
    Json search(const Json& input) {
        const auto from = required(input, "fromCity");
        const auto to = required(input, "toCity");
        const auto date = required(input, "departureDate");
        required(input, "tripType");
        required(input, "cabinClass");
        const auto day = parse_date(date);
        const auto& passengers = member(input, "passengerInfo");
        if (!passengers.is_object() || passengers.value("adults", 1) < 1 ||
            passengers.value("children", 0) < 0 || passengers.value("infants", 0) < 0) {
            throw std::runtime_error("invalid passenger count");
        }
        const auto result = ndc("/airshopping", "IATA_AirShoppingRQ", {
            {"FlightCriteria", {{"OriginDestCriteria", {
                {"OriginDepCriteria", {{"IATA_LocationCode", from}, {"Date", date}}},
                {"DestArrivalCriteria", {{"IATA_LocationCode", to}}},
            }}}},
        });
        const auto& shopping = member(result, "IATA_AirShoppingRS");
        if (!shopping.is_object()) {
            throw std::runtime_error("invalid AirShopping response");
        }
        if (shopping.contains("Error")) {
            throw std::runtime_error(text(member(shopping["Error"], "DescText"), "AirShopping failed"));
        }
        const auto& response = member(shopping, "Response");
        auto flights = Json::array();
        std::vector<double> prices;
        for (const auto& carrier : array(member(member(response, "OffersGroup"), "CarrierOffers"))) {
            if (const auto& offer = member(carrier, "Offer"); offer.is_object()) {
                flights.push_back(flight(offer, prices));
            }
        }
        Json output = {{"flights", flights}};
        auto summary = member(member(response, "DataLists"), "Summary");
        if (summary.is_object()) {
            summary["sortBy"] = text(member(summary, "sortBy"), "Best");
            if (!summary.contains("totalResults")) {
                summary["totalResults"] = flights.size();
            }
            for (const char* key : {"lowestPrice", "highestPrice"}) {
                if (summary.contains(key)) {
                    summary[key] = with_tax(amount(summary[key]), tax);
                }
            }
            if (!member(summary, "datePrices").is_array()) {
                summary["datePrices"] = Json::array();
            }
            for (auto& item : summary["datePrices"]) {
                if (item.contains("minPrice")) {
                    item["minPrice"] = with_tax(amount(item["minPrice"]), tax);
                }
            }
            output["summary"] = summary;
        } else if (!flights.empty()) {
            const auto [minimum, maximum] = std::minmax_element(prices.begin(), prices.end());
            const auto min_price = prices.empty() ? 0.0 : with_tax(*minimum, tax);
            const auto max_price = prices.empty() ? 0.0 : with_tax(*maximum, tax);
            auto date_prices = Json::array();
            for (int index = 0; index < 6; ++index) {
                auto epoch = system_clock::to_time_t(sys_days{day} + days{index});
                auto date_fields = std::tm{};
                gmtime_r(&epoch, &date_fields);
                std::ostringstream label;
                label << std::put_time(&date_fields, "%d %b");
                date_prices.push_back({{"date", label.str()}, {"selected", index == 0}, {"minPrice", min_price}});
            }
            output["summary"] = {
                {"totalResults", flights.size()}, {"sortBy", "Best"}, {"datePrices", date_prices},
                {"lowestPrice", min_price}, {"highestPrice", max_price},
            };
        }
        return output;
    }

    Json book(const Json& input) {
        const auto flight_id = required(input, "flightId");
        const auto fare_id = required(input, "fareId");
        const auto& pax = array(member(input, "passengers"));
        if (pax.empty() || !member(input, "contactInfo").is_object()) {
            throw std::runtime_error("passengers and contact info are required");
        }
        auto passengers = Json::array();
        for (const auto& p : pax) {
            passengers.push_back({
                {"PTC", member(p, "passengerType")},
                {"Individual", {{"GivenName", member(p, "firstName")}, {"Surname", member(p, "lastName")}}},
                {"documentType", member(p, "documentType")}, {"documentNumber", member(p, "documentNumber")},
            });
        }
        ndc("/offerprice", "IATA_OfferPriceRQ", {
            {"PricedOffer", {{"OfferRefID", flight_id}, {"OfferItemRefID", fare_id}}},
        });
        auto booking = parse_order(ndc("/ordercreate", "IATA_OrderCreateRQ", {
            {"CreateOrder", {{"AcceptSelectedQuotedOfferList", {{"SelectedPricedOffer", {
                {"OfferRefID", flight_id},
                {"SelectedOfferItem", Json::array({{{"OfferItemRefID", fare_id}}})},
            }}}}}},
            {"DataLists", {{"PaxList", passengers}}},
        }));
        const auto id = booking["bookingId"].get<std::string>();
        const Contact contact = {text(booking["confirmationNumber"], id), text(member(input["contactInfo"], "email"))};
        {
            std::lock_guard lock(contacts_mutex);
            contacts[id] = contact;
        }
        notify(id, contact, "BOOKING_CONFIRMED");
        return booking;
    }

    Json query(const Json& input) {
        return parse_order(ndc("/orderretrieve", "IATA_OrderRetrieveRQ", {
            {"OrderValidationFilterCriteria", {
                {"BookingRefID", required(input, "confirmationNumber")},
                {"PassengerLastName", required(input, "passengerLastName")},
            }},
        }));
    }

    Json pay(const Json& input) {
        const auto booking_id = required(input, "bookingId");
        const auto currency = required(input, "currency");
        const auto method = required(input, "paymentMethod");
        const auto price = amount(member(input, "amount"));
        if (price < 0.01 || !member(input, "paymentDetails").is_object()) {
            throw std::runtime_error("invalid payment details");
        }
        if (downstream) {
            Json authorization = {
                {"bookingId", booking_id}, {"amount", price}, {"currency", currency}, {"paymentMethod", method},
            };
            auto card = text(member(input["paymentDetails"], "cardNumber"));
            std::erase_if(card, [](unsigned char ch) { return std::isspace(ch); });
            if (card.size() >= 4) {
                authorization["cardLast4"] = card.substr(card.size() - 4);
            }
            const auto response = post(payment, "/v1/payments/authorize", authorization);
            if (member(response, "status") != "AUTHORIZED" || text(member(response, "authorizationId")).empty()) {
                throw std::runtime_error("payment authorization was rejected");
            }
        }
        const auto result = ndc("/orderchange", "IATA_OrderChangeRQ", {
            {"OrderChange", {
                {"Order", {{"OrderID", booking_id}}},
                {"PaymentFunctions", Json::array({{{"Amount", price}, {"Currency", currency}, {"PaymentMethod", method}}})},
            }},
        });
        auto paid = member(member(member(result, "IATA_OrderViewRS"), "Response"), "Payment");
        if (member(paid, "bookingId") != booking_id || text(member(paid, "status")).empty()) {
            throw std::runtime_error("invalid payment response");
        }
        if (paid["status"] == "SUCCESS") {
            Contact contact{booking_id, {}};
            {
                std::lock_guard lock(contacts_mutex);
                if (const auto saved = contacts.find(booking_id); saved != contacts.end()) {
                    contact = saved->second;
                }
            }
            notify(booking_id, contact, "TICKET_ISSUED");
        }
        return paid;
    }

private:
    const std::string airline = setting("AIRLINE_NDC_BASE_URL", airline_default);
    const std::string payment = setting("PAYMENT_SANDBOX_BASE_URL", "http://127.0.0.1:8082");
    const std::string notification = setting("NOTIFICATION_SANDBOX_BASE_URL", "http://127.0.0.1:8083");
    const bool downstream = setting("OTA_DOWNSTREAM_ENABLED", "true") != "false";
    const bool skip_email = setting("OTA_FAULT_SKIP_EMAIL", "false") == "true";
    const int tax = setting("TENANT_SALES_REGION", "MEA") == "EU" ? 20 : 8;
    std::mutex contacts_mutex;
    std::map<std::string, Contact> contacts;

    Json ndc(const std::string& path, const std::string& name, const Json& data) {
        Json request = {{name, {{"Request", data}}}};
        if (path == "/orderchange") {
            request["_ndcChangeType"] = "payment";
        }
        return post(airline, path, request);
    }

    Json flight(const Json& offer, std::vector<double>& prices) {
        const auto owner = text(member(offer, "OwnerCode"), "Airline");
        const auto& journey = member(offer, "JourneyOverview");
        const auto& departure = member(journey, "Departure");
        const auto& arrival = member(journey, "Arrival");
        const auto dep_code = text(member(departure, "IATA_LocationCode"));
        const auto arr_code = text(member(arrival, "IATA_LocationCode"));
        const auto dep_time = text(member(departure, "DateTime"));
        const auto arr_time = text(member(arrival, "DateTime"));
        auto fares = Json::array();
        for (const auto& item : array(member(offer, "OfferItem"))) {
            const auto& total = member(member(item, "Price"), "TotalAmount");
            const auto& detail = member(item, "FareDetail");
            const auto base_price = amount(member(total, "Value"));
            const auto brand = text(member(detail, "FareBrand"), "Standard");
            prices.push_back(base_price);
            fares.push_back({
                {"fareId", member(item, "OfferItemID")}, {"providerName", owner}, {"basePrice", base_price},
                {"price", with_tax(base_price, tax)}, {"currency", text(member(total, "CurCode"), "USD")},
                {"cabinClass", text(member(detail, "CabinClass"), "ECONOMY")}, {"fareBrand", brand},
                {"description", brand}, {"rating", 5}, {"reviewCount", 500}, {"recommended", false},
                {"baggageInfo", {{"cabinBags", 1}, {"checkedBags", 1}, {"cabinBagIncluded", true}, {"checkedBagIncluded", true}}},
            });
        }
        return {
            {"flightId", member(offer, "OfferID")}, {"flightNumber", member(journey, "FlightNumber")},
            {"airlineCode", text(member(offer, "OwnerCode"), "XX")}, {"airlineName", owner},
            {"departureAirport", dep_code}, {"departureCity", text(member(departure, "CityName"), dep_code)}, {"departureTime", dep_time},
            {"arrivalAirport", arr_code}, {"arrivalCity", text(member(arrival, "CityName"), arr_code)}, {"arrivalTime", arr_time},
            {"durationMinutes", duration_minutes(dep_time, arr_time)}, {"flightType", "DIRECT"},
            {"hasWifi", true}, {"hasPowerOutlet", true}, {"co2Emission", "7% less CO2e than typical"}, {"fareOptions", fares},
        };
    }

    Json parse_order(const Json& result) {
        const auto& view = member(result, "IATA_OrderViewRS");
        if (view.contains("Error")) {
            throw std::runtime_error(text(member(view["Error"], "DescText"), "order operation failed"));
        }
        const auto& order = member(member(view, "Response"), "Order");
        return {
            {"bookingId", required(order, "OrderID")}, {"confirmationNumber", text(member(order, "BookingRefID"))},
            {"status", text(member(order, "StatusCode"), "CONFIRMED")}, {"bookingDate", member(order, "CreationDateTime")},
            {"flightInfo", member(order, "FlightInfo")}, {"passengers", member(order, "Passengers")},
            {"paymentInfo", member(order, "PaymentInfo")},
        };
    }

    void notify(const std::string& booking, const Contact& contact, const char* event) {
        if (!downstream || skip_email) {
            return;
        }
        Json data = {{"bookingId", booking}, {"confirmationNumber", contact.confirmation}, {"eventType", event}};
        if (!contact.email.empty()) {
            data["recipientEmail"] = contact.email;
        }
        if (member(post(notification, "/v1/notifications/confirmation", data), "delivered") != true) {
            throw std::runtime_error("confirmation notification failed");
        }
    }
};

}  // namespace

int main() {
    if (curl_global_init(CURL_GLOBAL_DEFAULT) != CURLE_OK) {
        std::cerr << "Could not initialize HTTP client\n";
        return EXIT_FAILURE;
    }
    Backend backend;
    httplib::Server server;
    server.set_payload_max_length(max_json_bytes);
    auto add_route = [&](const char* path, const char* error, Json (Backend::*handle)(const Json&)) {
        server.Post(path, [&, error, handle](const httplib::Request& request, httplib::Response& response) {
            try {
                auto result = (backend.*handle)(Json::parse(request.body));
                response.set_content(result.dump(), "application/json");
            } catch (const std::exception& reason) {
                response.status = 400;
                if (*error) {
                    response.set_content(Json{{"error", error}, {"message", reason.what()}}.dump(), "application/json");
                }
            }
        });
    };
    add_route("/api/flights/search", "Flight search failed", &Backend::search);
    add_route("/api/flights/book", "Flight booking failed", &Backend::book);
    add_route("/api/flights/orders/query", "Order query failed", &Backend::query);
    add_route("/api/flights/payandissue", "", &Backend::pay);
    const auto listening = server.listen("127.0.0.1", std::stoi(setting("SERVER_PORT", "8081")));
    curl_global_cleanup();
    return listening ? EXIT_SUCCESS : EXIT_FAILURE;
}
