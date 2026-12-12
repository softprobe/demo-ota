package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
)

func TestTravelWorkflow(t *testing.T) {
	const (
		bookingID = "order-700"
		pnr       = "PNR700"
		recipient = "traveler@example.test"
	)
	order := object{
		"OrderID": bookingID, "BookingRefID": pnr, "StatusCode": "CONFIRMED",
		"FlightInfo":  object{"flightId": "offer-1", "flightNumber": "DA100"},
		"Passengers":  []object{{"firstName": "Alex", "lastName": "Chen"}},
		"PaymentInfo": object{"amount": 120.50, "currency": "USD", "paymentStatus": "PENDING"},
	}
	var callsMu sync.Mutex
	var calls []string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		callsMu.Lock()
		defer callsMu.Unlock()
		calls = append(calls, r.URL.Path)
		var input object
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Error(err)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		result := object{}
		switch r.URL.Path {
		case "/airshopping":
			checkObject(t, input, ndcRequest("IATA_AirShoppingRQ", object{"FlightCriteria": object{"OriginDestCriteria": object{
				"OriginDepCriteria": object{"IATA_LocationCode": "LHR", "Date": "2026-12-19"}, "DestArrivalCriteria": object{"IATA_LocationCode": "CDG"},
			}}}))
			result = object{"IATA_AirShoppingRS": object{"Response": object{"OffersGroup": object{"CarrierOffers": []object{{
				"Offer": object{
					"OfferID": "offer-1", "OwnerCode": "DA",
					"JourneyOverview": object{
						"FlightNumber": "DA100", "Departure": object{"IATA_LocationCode": "LHR", "DateTime": "2026-12-19T08:00:00"},
						"Arrival": object{"IATA_LocationCode": "CDG", "DateTime": "2026-12-19T10:15:00"},
					},
					"OfferItem": []object{{
						"OfferItemID": "fare-1", "Price": object{"TotalAmount": object{"Value": "120.50", "CurCode": "USD"}},
					}},
				},
			}}}}}}
		case "/offerprice":
			checkObject(t, input, ndcRequest("IATA_OfferPriceRQ", object{"PricedOffer": object{"OfferRefID": "offer-1", "OfferItemRefID": "fare-1"}}))
		case "/ordercreate":
			checkObject(t, input, ndcRequest("IATA_OrderCreateRQ", object{
				"CreateOrder": object{"AcceptSelectedQuotedOfferList": object{"SelectedPricedOffer": object{
					"OfferRefID": "offer-1", "SelectedOfferItem": []object{{"OfferItemRefID": "fare-1"}},
				}}},
				"DataLists": object{"PaxList": []object{{
					"PTC": "ADULT", "Individual": object{"GivenName": "Alex", "Surname": "Chen"},
					"documentType": "PASSPORT", "documentNumber": "TEST700",
				}}},
			}))
			result = object{"IATA_OrderViewRS": object{"Response": object{"Order": order}}}
		case "/orderretrieve":
			checkObject(t, input, ndcRequest("IATA_OrderRetrieveRQ", object{"OrderValidationFilterCriteria": object{
				"BookingRefID": pnr, "PassengerLastName": "Chen",
			}}))
			result = object{"IATA_OrderViewRS": object{"Response": object{"Order": order}}}
		case "/v1/payments/authorize":
			checkObject(t, input, object{"bookingId": bookingID, "amount": 120.50, "currency": "USD", "paymentMethod": "CREDIT_CARD", "cardLast4": "4242"})
			result = object{"status": "AUTHORIZED", "authorizationId": "auth-700"}
		case "/orderchange":
			expected := ndcRequest("IATA_OrderChangeRQ", object{"OrderChange": object{
				"Order": object{"OrderID": bookingID}, "PaymentFunctions": []object{{"Amount": 120.50, "Currency": "USD", "PaymentMethod": "CREDIT_CARD"}},
			}})
			expected["_ndcChangeType"] = "payment"
			checkObject(t, input, expected)
			result = object{"IATA_OrderViewRS": object{"Response": object{"Payment": object{
				"paymentId": "payment-700", "bookingId": bookingID, "status": "SUCCESS", "currency": "USD", "amount": 120.50,
			}}}}
			order["PaymentInfo"] = object{"amount": 120.50, "currency": "USD", "paymentStatus": "PAID"}
		case "/v1/notifications/confirmation":
			event := "BOOKING_CONFIRMED"
			if len(calls) > 4 {
				event = "TICKET_ISSUED"
			}
			checkObject(t, input, object{"bookingId": bookingID, "confirmationNumber": pnr, "recipientEmail": recipient, "eventType": event})
			result = object{"delivered": true}
		default:
			t.Error("unexpected downstream endpoint:", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
			return
		}
		writeJSON(w, http.StatusOK, result)
	}))
	defer upstream.Close()
	ota := &backend{
		airlineURL: upstream.URL, paymentURL: upstream.URL, notificationURL: upstream.URL,
		downstream: true, taxPercent: 8, client: upstream.Client(),
	}
	handler := ota.routes()
	search := perform(t, handler, "/api/flights/search", `{"fromCity":"LHR","toCity":"CDG","departureDate":"2026-12-19","tripType":"ONE_WAY","cabinClass":"ECONOMY","passengerInfo":{"adults":1}}`)
	flights := search["flights"].([]any)
	flight := flights[0].(object)
	fare := flight["fareOptions"].([]any)[0].(object)
	if flight["flightId"] != "offer-1" || flight["durationMinutes"] != float64(135) ||
		fare["fareId"] != "fare-1" || fare["price"] != 130.14 || fare["basePrice"] != 120.50 {
		t.Fatalf("incorrect flight or fare: %v", flight)
	}
	booked := perform(t, handler, "/api/flights/book", `{"flightId":"offer-1","fareId":"fare-1","passengers":[{"passengerType":"ADULT","firstName":"Alex","lastName":"Chen","documentType":"PASSPORT","documentNumber":"TEST700"}],"contactInfo":{"email":"traveler@example.test","phone":"5550101"}}`)
	if booked["bookingId"] != bookingID || booked["confirmationNumber"] != pnr || booked["status"] != "CONFIRMED" {
		t.Fatalf("incorrect booking result: %v", booked)
	}
	query := `{"confirmationNumber":"PNR700","passengerLastName":"Chen"}`
	before := perform(t, handler, "/api/flights/orders/query", query)
	if before["paymentInfo"].(object)["paymentStatus"] != "PENDING" {
		t.Fatalf("incorrect pre-payment order state: %v", before)
	}
	paid := perform(t, handler, "/api/flights/payandissue", `{"bookingId":"order-700","amount":"120.50","currency":"USD","paymentMethod":"CREDIT_CARD","paymentDetails":{"cardNumber":"4242 4242 4242 4242","cvv":"123"}}`)
	if paid["bookingId"] != bookingID || paid["status"] != "SUCCESS" {
		t.Fatalf("incorrect payment response: %v", paid)
	}
	after := perform(t, handler, "/api/flights/orders/query", query)
	if after["paymentInfo"].(object)["paymentStatus"] != "PAID" {
		t.Fatalf("incorrect final order state: %v", after)
	}
	callsMu.Lock()
	defer callsMu.Unlock()
	want := []string{"/airshopping", "/offerprice", "/ordercreate", "/v1/notifications/confirmation", "/orderretrieve", "/v1/payments/authorize", "/orderchange", "/v1/notifications/confirmation", "/orderretrieve"}
	if !reflect.DeepEqual(calls, want) {
		t.Fatalf("downstream calls = %v, want %v", calls, want)
	}
}

func TestTraditionalAPIBoundary(t *testing.T) {
	handler := (&backend{}).routes()
	for _, path := range []string{"/agent/api/sessions", "/api/bookings/sessions", "/api/flights/unknown"} {
		result := httptest.NewRecorder()
		handler.ServeHTTP(result, httptest.NewRequest(http.MethodPost, path, strings.NewReader("{}")))
		if result.Code != http.StatusNotFound {
			t.Errorf("%s: status %d, want HTTP 404", path, result.Code)
		}
	}
	for _, body := range []string{`{}`, `{}{}`, `"invalid"`, `{"bookingId":"test","currency":"USD","paymentMethod":"CREDIT_CARD","amount":-1,"paymentDetails":{}}`} {
		result := httptest.NewRecorder()
		handler.ServeHTTP(result, httptest.NewRequest(http.MethodPost, "/api/flights/payandissue", strings.NewReader(body)))
		if result.Code != http.StatusBadRequest {
			t.Errorf("invalid body: status %d, want HTTP 400", result.Code)
		}
	}
}

func perform(t *testing.T, handler http.Handler, path, body string) object {
	t.Helper()
	result := httptest.NewRecorder()
	handler.ServeHTTP(result, httptest.NewRequest(http.MethodPost, path, strings.NewReader(body)))
	if result.Code != http.StatusOK {
		t.Fatalf("%s: status %d: %s", path, result.Code, result.Body.String())
	}
	var decoded object
	if err := json.Unmarshal(result.Body.Bytes(), &decoded); err != nil {
		t.Fatal(err)
	}
	return decoded
}

func checkObject(t *testing.T, got, expected object) {
	t.Helper()
	gotJSON, gotErr := json.Marshal(got)
	expectedJSON, expectedErr := json.Marshal(expected)
	if gotErr != nil || expectedErr != nil || !bytes.Equal(gotJSON, expectedJSON) {
		t.Errorf("request = %s, want %s (errors: %v, %v)", gotJSON, expectedJSON, gotErr, expectedErr)
	}
}
