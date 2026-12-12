use std::{
    collections::HashMap,
    env,
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::post,
};
use chrono::{NaiveDate, NaiveDateTime, TimeDelta};
use serde_json::{Value, json};

const DEFAULT_NDC_URL: &str = "https://spair.softprobe.ai/ndc/v21.3";
type Result<T> = std::result::Result<T, String>;

struct Backend {
    client: reqwest::Client,
    airline: String,
    payment: String,
    notification: String,
    downstream: bool,
    skip_email: bool,
    tax_percent: u32,
    contacts: Mutex<HashMap<String, Contact>>,
}

#[derive(Clone)]
struct Contact {
    confirmation: String,
    email: String,
}

#[tokio::main]
async fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let state = Arc::new(Backend {
        client: reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::none())
            .build()?,
        airline: setting("AIRLINE_NDC_BASE_URL", DEFAULT_NDC_URL),
        payment: setting("PAYMENT_SANDBOX_BASE_URL", "http://127.0.0.1:8082"),
        notification: setting("NOTIFICATION_SANDBOX_BASE_URL", "http://127.0.0.1:8083"),
        downstream: !setting("OTA_DOWNSTREAM_ENABLED", "true").eq_ignore_ascii_case("false"),
        skip_email: setting("OTA_FAULT_SKIP_EMAIL", "false").eq_ignore_ascii_case("true"),
        tax_percent: if setting("TENANT_SALES_REGION", "MEA")
            .trim()
            .eq_ignore_ascii_case("EU")
        {
            20
        } else {
            8
        },
        contacts: Mutex::new(HashMap::new()),
    });
    let service = Router::new()
        .route("/api/flights/search", post(search))
        .route("/api/flights/book", post(book))
        .route("/api/flights/orders/query", post(order))
        .route("/api/flights/payandissue", post(pay))
        .layer(DefaultBodyLimit::max(10 << 20))
        .with_state(state);
    let port = setting("SERVER_PORT", "8081").parse::<u16>()?;
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    axum::serve(listener, service).await?;
    Ok(())
}

fn setting(name: &str, default: &str) -> String {
    env::var(name)
        .ok()
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| default.into())
}

fn text<'a>(value: &'a Value, default: &'a str) -> &'a str {
    value
        .as_str()
        .filter(|text| !text.is_empty())
        .unwrap_or(default)
}

fn require_fields(input: &Value, fields: &[&str]) -> Result<()> {
    for field in fields {
        if input[field]
            .as_str()
            .is_none_or(|value| value.trim().is_empty())
        {
            return Err(format!("{field} is required"));
        }
    }
    Ok(())
}

fn numeric(value: &Value) -> Option<f64> {
    value
        .as_f64()
        .or_else(|| value.as_str()?.parse().ok())
        .filter(|amount| amount.is_finite())
}

fn as_response(outcome: Result<Value>, error_name: &str) -> Response {
    match outcome {
        Ok(value) => Json(value).into_response(),
        Err(_) if error_name.is_empty() => StatusCode::BAD_REQUEST.into_response(),
        Err(message) => (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": error_name, "message": message})),
        )
            .into_response(),
    }
}

impl Backend {
    async fn send(&self, base: &str, path: &str, data: &Value) -> Result<Value> {
        let response = self
            .client
            .post(format!("{}{path}", base.trim_end_matches('/')))
            .json(data)
            .send()
            .await
            .map_err(|err| format!("{path} unavailable: {err}"))?
            .error_for_status()
            .map_err(|err| format!("{path} returned an error: {err}"))?;
        response
            .json()
            .await
            .map_err(|err| format!("{path} returned invalid JSON: {err}"))
    }

    async fn ndc(&self, path: &str, name: &str, data: Value) -> Result<Value> {
        let mut request = json!({(name): {"Request": data}});
        if path == "/orderchange" {
            request["_ndcChangeType"] = json!("payment");
        }
        self.send(&self.airline, path, &request).await
    }

    fn tax(&self, amount: f64) -> f64 {
        (amount * f64::from(100 + self.tax_percent)).round() / 100.0
    }

    async fn notify(&self, id: &str, contact: Contact, event: &str) -> Result<()> {
        if !self.downstream || self.skip_email {
            return Ok(());
        }
        let mut data = json!({"bookingId": id, "confirmationNumber": contact.confirmation, "eventType": event});
        if !contact.email.trim().is_empty() {
            data["recipientEmail"] = json!(contact.email);
        }
        let receipt = self
            .send(&self.notification, "/v1/notifications/confirmation", &data)
            .await?;
        if receipt["delivered"] != true {
            return Err("confirmation notification failed".into());
        }
        Ok(())
    }
}

async fn search(State(ota): State<Arc<Backend>>, Json(input): Json<Value>) -> Response {
    as_response(search_flights(&ota, &input).await, "Flight search failed")
}

async fn search_flights(ota: &Backend, input: &Value) -> Result<Value> {
    require_fields(
        input,
        &[
            "fromCity",
            "toCity",
            "departureDate",
            "tripType",
            "cabinClass",
        ],
    )?;
    let date = NaiveDate::parse_from_str(text(&input["departureDate"], ""), "%Y-%m-%d")
        .map_err(|_| "invalid departure date")?;
    let passengers = &input["passengerInfo"];
    if !passengers.is_object()
        || passengers["adults"].as_i64().unwrap_or(1) < 1
        || passengers["children"].as_i64().unwrap_or(0) < 0
        || passengers["infants"].as_i64().unwrap_or(0) < 0
    {
        return Err("invalid passenger count".into());
    }
    let result = ota.ndc("/airshopping", "IATA_AirShoppingRQ", json!({
        "FlightCriteria":{"OriginDestCriteria":{
            "OriginDepCriteria":{"IATA_LocationCode":input["fromCity"], "Date":input["departureDate"]},
            "DestArrivalCriteria":{"IATA_LocationCode":input["toCity"]}
        }}
    })).await?;
    let shopping = &result["IATA_AirShoppingRS"];
    if !shopping.is_object() {
        return Err("invalid AirShopping response".into());
    }
    if !shopping["Error"].is_null() {
        return Err(text(&shopping["Error"]["DescText"], "AirShopping failed").into());
    }
    let response = &shopping["Response"];
    let mut prices = Vec::new();
    let flights: Vec<_> = response["OffersGroup"]["CarrierOffers"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|carrier| carrier.get("Offer"))
        .map(|offer| map_flight(ota, offer, &mut prices))
        .collect();
    let mut output = json!({"flights":flights});
    let source_summary = &response["DataLists"]["Summary"];
    if source_summary.is_object() || !flights.is_empty() {
        prices.sort_by(f64::total_cmp);
        let lowest = source_summary
            .get("lowestPrice")
            .and_then(numeric)
            .or_else(|| prices.first().copied());
        let highest = source_summary
            .get("highestPrice")
            .and_then(numeric)
            .or_else(|| prices.last().copied());
        let date_prices: Vec<_> = if source_summary.is_object() {
            source_summary["datePrices"].as_array().into_iter().flatten().map(|item| {
                json!({"date":item["date"], "selected":item["selected"].as_bool().unwrap_or(false), "minPrice":numeric(&item["minPrice"]).map(|value| ota.tax(value))})
            }).collect()
        } else {
            (0..6).filter_map(|day| date.checked_add_signed(TimeDelta::days(day)).map(|day_date|
                json!({"date":day_date.format("%d %b").to_string(), "selected":day == 0, "minPrice":lowest.map(|value| ota.tax(value))})
            )).collect()
        };
        output["summary"] = json!({
            "totalResults": source_summary["totalResults"].as_u64().unwrap_or(flights.len() as u64),
            "sortBy":text(&source_summary["sortBy"], "Best"),
            "lowestPrice":lowest.map(|value| ota.tax(value)), "highestPrice":highest.map(|value| ota.tax(value)),
            "datePrices":date_prices
        });
    }
    Ok(output)
}

fn map_flight(ota: &Backend, offer: &Value, prices: &mut Vec<f64>) -> Value {
    let journey = &offer["JourneyOverview"];
    let departure = &journey["Departure"];
    let arrival = &journey["Arrival"];
    let dep_code = text(&departure["IATA_LocationCode"], "");
    let arr_code = text(&arrival["IATA_LocationCode"], "");
    let dep_time = text(&departure["DateTime"], "");
    let arr_time = text(&arrival["DateTime"], "");
    let local_time = |value: &str| {
        NaiveDateTime::parse_from_str(value.get(..19).unwrap_or(value), "%Y-%m-%dT%H:%M:%S").ok()
    };
    let duration = local_time(arr_time)
        .zip(local_time(dep_time))
        .map_or(0, |(end, start)| (end - start).num_minutes());
    let owner = &offer["OwnerCode"];
    let fares: Vec<_> = offer["OfferItem"].as_array().into_iter().flatten().map(|item| {
        let total = &item["Price"]["TotalAmount"];
        let amount = numeric(&total["Value"]).unwrap_or(0.0);
        prices.push(amount);
        let brand = text(&item["FareDetail"]["FareBrand"], "Standard");
        json!({
            "fareId":item["OfferItemID"], "providerName":text(owner, "Airline"),
            "basePrice":amount, "price":ota.tax(amount), "currency":text(&total["CurCode"],"USD"),
            "cabinClass":text(&item["FareDetail"]["CabinClass"],"ECONOMY"), "fareBrand":brand,
            "description":brand, "rating":5, "reviewCount":500, "recommended":false,
            "baggageInfo":{"cabinBags":1,"checkedBags":1,"cabinBagIncluded":true,"checkedBagIncluded":true}
        })
    }).collect();
    json!({
        "flightId":offer["OfferID"], "flightNumber":journey["FlightNumber"],
        "airlineCode":text(owner,"XX"), "airlineName":text(owner,"Airline"),
        "departureAirport":dep_code, "departureCity":text(&departure["CityName"], dep_code), "departureTime":dep_time,
        "arrivalAirport":arr_code, "arrivalCity":text(&arrival["CityName"], arr_code), "arrivalTime":arr_time,
        "durationMinutes":duration, "flightType":"DIRECT", "hasWifi":true, "hasPowerOutlet":true,
        "co2Emission":"7% less CO2e than typical", "fareOptions":fares
    })
}

async fn book(State(ota): State<Arc<Backend>>, Json(input): Json<Value>) -> Response {
    as_response(book_flight(&ota, &input).await, "Flight booking failed")
}

async fn book_flight(ota: &Backend, input: &Value) -> Result<Value> {
    require_fields(input, &["flightId", "fareId"])?;
    let passengers = input["passengers"]
        .as_array()
        .filter(|list| !list.is_empty())
        .ok_or("passengers are required")?;
    if !input["contactInfo"].is_object() {
        return Err("contact info is required".into());
    }
    let pax: Vec<_> = passengers.iter().map(|p| json!({
        "PTC":p["passengerType"], "Individual":{"GivenName":p["firstName"], "Surname":p["lastName"]},
        "documentType":p["documentType"], "documentNumber":p["documentNumber"]
    })).collect();
    ota.ndc(
        "/offerprice",
        "IATA_OfferPriceRQ",
        json!({
            "PricedOffer":{"OfferRefID":input["flightId"], "OfferItemRefID":input["fareId"]}
        }),
    )
    .await?;
    let result = ota.ndc("/ordercreate", "IATA_OrderCreateRQ", json!({
        "CreateOrder":{"AcceptSelectedQuotedOfferList":{"SelectedPricedOffer":{
            "OfferRefID":input["flightId"],"SelectedOfferItem":[{"OfferItemRefID":input["fareId"]}]
        }}},
        "DataLists":{"PaxList":pax}
    })).await?;
    let booking = parse_order(&result)?;
    let id = text(&booking["bookingId"], "");
    let contact = Contact {
        confirmation: text(&booking["confirmationNumber"], id).into(),
        email: text(&input["contactInfo"]["email"], "").into(),
    };
    ota.contacts
        .lock()
        .map_err(|_| "booking contacts unavailable")?
        .insert(id.into(), contact.clone());
    ota.notify(id, contact, "BOOKING_CONFIRMED").await?;
    Ok(booking)
}

async fn order(State(ota): State<Arc<Backend>>, Json(input): Json<Value>) -> Response {
    let outcome = async {
        require_fields(&input, &["confirmationNumber", "passengerLastName"])?;
        let result = ota
            .ndc(
                "/orderretrieve",
                "IATA_OrderRetrieveRQ",
                json!({
                    "OrderValidationFilterCriteria":{
                        "BookingRefID":input["confirmationNumber"],
                        "PassengerLastName":input["passengerLastName"]
                    }
                }),
            )
            .await?;
        parse_order(&result)
    }
    .await;
    as_response(outcome, "Order query failed")
}

fn parse_order(result: &Value) -> Result<Value> {
    let view = &result["IATA_OrderViewRS"];
    if !view["Error"].is_null() {
        return Err(text(&view["Error"]["DescText"], "order operation failed").into());
    }
    let order = &view["Response"]["Order"];
    require_fields(order, &["OrderID"])?;
    Ok(json!({
        "bookingId":order["OrderID"], "confirmationNumber":text(&order["BookingRefID"],""),
        "status":text(&order["StatusCode"], "CONFIRMED"), "bookingDate":order["CreationDateTime"],
        "flightInfo":order["FlightInfo"], "passengers":order["Passengers"], "paymentInfo":order["PaymentInfo"]
    }))
}

async fn pay(State(ota): State<Arc<Backend>>, Json(input): Json<Value>) -> Response {
    as_response(pay_and_issue(&ota, &input).await, "")
}

async fn pay_and_issue(ota: &Backend, input: &Value) -> Result<Value> {
    require_fields(input, &["bookingId", "currency", "paymentMethod"])?;
    let amount = numeric(&input["amount"])
        .filter(|value| *value >= 0.01)
        .ok_or("invalid payment amount")?;
    let details = &input["paymentDetails"];
    if !details.is_object() {
        return Err("payment details are required".into());
    }
    let id = text(&input["bookingId"], "");
    if ota.downstream {
        let mut authorization = json!({
            "bookingId":id, "amount":amount, "currency":input["currency"], "paymentMethod":input["paymentMethod"]
        });
        let card: String = text(&details["cardNumber"], "")
            .chars()
            .filter(|ch| !ch.is_whitespace())
            .collect();
        if card.is_ascii() && card.len() >= 4 {
            authorization["cardLast4"] = json!(&card[card.len() - 4..]);
        }
        let result = ota
            .send(&ota.payment, "/v1/payments/authorize", &authorization)
            .await?;
        if result["status"] != "AUTHORIZED" || text(&result["authorizationId"], "").is_empty() {
            return Err("payment authorization was rejected".into());
        }
    }
    let result = ota.ndc("/orderchange", "IATA_OrderChangeRQ", json!({
        "OrderChange":{"Order":{"OrderID":id},"PaymentFunctions":[{
            "Amount":amount,"Currency":input["currency"],"PaymentMethod":input["paymentMethod"]
        }]}
    })).await?;
    let paid = &result["IATA_OrderViewRS"]["Response"]["Payment"];
    if paid["bookingId"] != id || text(&paid["status"], "").is_empty() {
        return Err("invalid payment response".into());
    }
    if paid["status"] == "SUCCESS" {
        let contact = ota
            .contacts
            .lock()
            .map_err(|_| "booking contacts unavailable")?
            .get(id)
            .cloned()
            .unwrap_or_else(|| Contact {
                confirmation: id.into(),
                email: String::new(),
            });
        ota.notify(id, contact, "TICKET_ISSUED").await?;
    }
    Ok(paid.clone())
}
