package main

import (
	"context"
	"encoding/json"
	"errors"
	"math/big"
	"strings"
)

type bookingRequest struct {
	FlightID   string
	FareID     string
	Passengers []struct {
		PassengerType  string
		FirstName      string
		LastName       string
		DocumentType   string
		DocumentNumber string
	}
	ContactInfo *struct{ Email string }
}

type queryRequest struct {
	ConfirmationNumber string
	PassengerLastName  string
}

type paymentRequest struct {
	BookingID      string
	Amount         json.Number
	Currency       string
	PaymentMethod  string
	PaymentDetails *struct{ CardNumber string }
}

type order struct {
	BookingID          string          `json:"OrderID"`
	ConfirmationNumber string          `json:"BookingRefID"`
	Status             string          `json:"StatusCode"`
	BookingDate        string          `json:"CreationDateTime"`
	FlightInfo         json.RawMessage `json:"FlightInfo"`
	Passengers         json.RawMessage `json:"Passengers"`
	PaymentInfo        json.RawMessage `json:"PaymentInfo"`
}

type booking struct {
	BookingID          string          `json:"bookingId"`
	ConfirmationNumber string          `json:"confirmationNumber"`
	Status             string          `json:"status"`
	BookingDate        string          `json:"bookingDate,omitempty"`
	FlightInfo         json.RawMessage `json:"flightInfo,omitempty"`
	Passengers         json.RawMessage `json:"passengers,omitempty"`
	PaymentInfo        json.RawMessage `json:"paymentInfo,omitempty"`
}

type payment struct {
	PaymentID     string      `json:"paymentId"`
	Status        string      `json:"status"`
	BookingID     string      `json:"bookingId"`
	Amount        json.Number `json:"amount"`
	Currency      string      `json:"currency"`
	PaymentMethod string      `json:"paymentMethod"`
	PaymentDate   string      `json:"paymentDate,omitempty"`
	TransactionID string      `json:"transactionId"`
	Message       string      `json:"message"`
	ErrorCode     string      `json:"errorCode,omitempty"`
}

type orderViewResult struct {
	OrderView struct {
		Error    *struct{ DescText string }
		Response struct {
			Order   *order
			Payment *payment
		}
	} `json:"IATA_OrderViewRS"`
}

func (ota *backend) book(ctx context.Context, input bookingRequest) (booking, error) {
	if !required(input.FlightID, input.FareID) || len(input.Passengers) == 0 || input.ContactInfo == nil {
		return booking{}, errors.New("flight, fare, passengers and contact info are required")
	}
	pax := make([]object, 0, len(input.Passengers))
	for _, passenger := range input.Passengers {
		pax = append(pax, object{
			"PTC":          passenger.PassengerType,
			"Individual":   object{"GivenName": passenger.FirstName, "Surname": passenger.LastName},
			"documentType": passenger.DocumentType, "documentNumber": passenger.DocumentNumber,
		})
	}
	price := ndcRequest("IATA_OfferPriceRQ", object{
		"PricedOffer": object{"OfferRefID": input.FlightID, "OfferItemRefID": input.FareID},
	})
	if err := ota.post(ctx, ota.airlineURL, "/offerprice", price, new(json.RawMessage)); err != nil {
		return booking{}, err
	}
	payload := ndcRequest("IATA_OrderCreateRQ", object{
		"CreateOrder": object{"AcceptSelectedQuotedOfferList": object{"SelectedPricedOffer": object{
			"OfferRefID": input.FlightID, "SelectedOfferItem": []object{{"OfferItemRefID": input.FareID}},
		}}},
		"DataLists": object{"PaxList": pax},
	})
	result, err := ota.readOrder(ctx, "/ordercreate", payload)
	if err != nil {
		return booking{}, err
	}
	bookedContact := contact{nonempty(result.ConfirmationNumber, result.BookingID), input.ContactInfo.Email}
	ota.contacts.Store(result.BookingID, bookedContact)
	if err := ota.notify(ctx, result.BookingID, bookedContact, "BOOKING_CONFIRMED"); err != nil {
		return booking{}, err
	}
	return result, nil
}

func (ota *backend) query(ctx context.Context, input queryRequest) (booking, error) {
	if !required(input.ConfirmationNumber, input.PassengerLastName) {
		return booking{}, errors.New("confirmation number and passenger last name are required")
	}
	payload := ndcRequest("IATA_OrderRetrieveRQ", object{
		"OrderValidationFilterCriteria": object{
			"BookingRefID": input.ConfirmationNumber, "PassengerLastName": input.PassengerLastName,
		},
	})
	return ota.readOrder(ctx, "/orderretrieve", payload)
}

func (ota *backend) readOrder(ctx context.Context, path string, payload object) (booking, error) {
	var result orderViewResult
	if err := ota.post(ctx, ota.airlineURL, path, payload, &result); err != nil {
		return booking{}, err
	}
	if result.OrderView.Error != nil {
		return booking{}, errors.New(nonempty(result.OrderView.Error.DescText, "order operation failed"))
	}
	order := result.OrderView.Response.Order
	if order == nil || order.BookingID == "" {
		return booking{}, errors.New("invalid OrderView response")
	}
	return booking{
		BookingID: order.BookingID, ConfirmationNumber: order.ConfirmationNumber,
		Status: nonempty(order.Status, "CONFIRMED"), BookingDate: order.BookingDate,
		FlightInfo: order.FlightInfo, Passengers: order.Passengers, PaymentInfo: order.PaymentInfo,
	}, nil
}

func (ota *backend) pay(ctx context.Context, input paymentRequest) (*payment, error) {
	amount, valid := new(big.Rat).SetString(input.Amount.String())
	if !required(input.BookingID, input.Currency, input.PaymentMethod) || input.PaymentDetails == nil ||
		!valid || amount.Cmp(big.NewRat(1, 100)) < 0 {
		return nil, errors.New("invalid payment details")
	}
	paymentFields := object{"Amount": input.Amount, "Currency": input.Currency, "PaymentMethod": input.PaymentMethod}
	if ota.downstream {
		if err := ota.authorize(ctx, input); err != nil {
			return nil, err
		}
	}
	payload := ndcRequest("IATA_OrderChangeRQ", object{
		"OrderChange": object{
			"Order": object{"OrderID": input.BookingID}, "PaymentFunctions": []object{paymentFields},
		},
	})
	payload["_ndcChangeType"] = "payment"
	var result orderViewResult
	if err := ota.post(ctx, ota.airlineURL, "/orderchange", payload, &result); err != nil {
		return nil, err
	}
	if result.OrderView.Error != nil {
		return nil, errors.New(nonempty(result.OrderView.Error.DescText, "payment operation failed"))
	}
	paid := result.OrderView.Response.Payment
	if paid == nil || paid.BookingID != input.BookingID || paid.Status == "" {
		return nil, errors.New("invalid payment response")
	}
	if paid.Status == "SUCCESS" {
		bookedContact := contact{confirmation: input.BookingID}
		if saved, ok := ota.contacts.Load(input.BookingID); ok {
			bookedContact = saved.(contact)
		}
		if err := ota.notify(ctx, input.BookingID, bookedContact, "TICKET_ISSUED"); err != nil {
			return nil, err
		}
	}
	return paid, nil
}

func (ota *backend) authorize(ctx context.Context, input paymentRequest) error {
	payload := object{
		"bookingId": input.BookingID, "amount": input.Amount, "currency": input.Currency, "paymentMethod": input.PaymentMethod,
	}
	card := strings.Join(strings.Fields(input.PaymentDetails.CardNumber), "")
	if len(card) >= 4 {
		payload["cardLast4"] = card[len(card)-4:]
	}
	var result struct{ Status, AuthorizationID string }
	err := ota.post(ctx, ota.paymentURL, "/v1/payments/authorize", payload, &result)
	if err != nil {
		return err
	}
	if result.Status != "AUTHORIZED" || result.AuthorizationID == "" {
		return errors.New("payment authorization was rejected")
	}
	return nil
}

func (ota *backend) notify(ctx context.Context, bookingID string, recipient contact, eventType string) error {
	if !ota.downstream || ota.skipEmail {
		return nil
	}
	payload := object{"bookingId": bookingID, "confirmationNumber": recipient.confirmation, "eventType": eventType}
	if strings.TrimSpace(recipient.email) != "" {
		payload["recipientEmail"] = recipient.email
	}
	var result struct{ Delivered bool }
	if err := ota.post(ctx, ota.notificationURL, "/v1/notifications/confirmation", payload, &result); err != nil {
		return err
	}
	if !result.Delivered {
		return errors.New("confirmation notification delivery failed")
	}
	return nil
}
