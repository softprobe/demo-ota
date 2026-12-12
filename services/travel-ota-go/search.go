package main

import (
	"context"
	"encoding/json"
	"errors"
	"math/big"
	"time"
)

type searchRequest struct {
	FromCity      string
	ToCity        string
	DepartureDate string
	TripType      string
	CabinClass    string
	PassengerInfo *struct {
		Adults   *int
		Children int
		Infants  int
	}
}

type airport struct {
	Code     string `json:"IATA_LocationCode"`
	CityName string
	DateTime string
}

type offerItem struct {
	OfferItemID string
	Price       struct {
		TotalAmount struct {
			Value   json.Number
			CurCode string
		}
	}
	FareDetail struct {
		CabinClass string
		FareBrand  string
	}
}

type offer struct {
	OfferID         string
	OwnerCode       string
	JourneyOverview struct {
		FlightNumber string
		Departure    airport
		Arrival      airport
	}
	OfferItem []offerItem
}

type datePrice struct {
	Date     string      `json:"date"`
	MinPrice json.Number `json:"minPrice,omitempty"`
	Selected bool        `json:"selected"`
}

type searchSummary struct {
	TotalResults *int        `json:"totalResults"`
	SortBy       string      `json:"sortBy"`
	LowestPrice  json.Number `json:"lowestPrice,omitempty"`
	HighestPrice json.Number `json:"highestPrice,omitempty"`
	DatePrices   []datePrice `json:"datePrices"`
}

type shoppingResult struct {
	AirShopping *struct {
		Error    *struct{ DescText string }
		Response struct {
			OffersGroup struct {
				CarrierOffers []struct{ Offer *offer }
			}
			DataLists struct{ Summary *searchSummary }
		}
	} `json:"IATA_AirShoppingRS"`
}

func (ota *backend) search(ctx context.Context, input searchRequest) (object, error) {
	if !required(input.FromCity, input.ToCity, input.TripType, input.CabinClass) || input.PassengerInfo == nil {
		return nil, errors.New("route, trip type, cabin class and passenger info are required")
	}
	passengers := input.PassengerInfo
	if passengers.Children < 0 || passengers.Infants < 0 || (passengers.Adults != nil && *passengers.Adults < 1) {
		return nil, errors.New("invalid passenger count")
	}
	departureDate, err := time.Parse(time.DateOnly, input.DepartureDate)
	if err != nil {
		return nil, errors.New("departure date must be a valid YYYY-MM-DD date")
	}
	payload := ndcRequest("IATA_AirShoppingRQ", object{
		"FlightCriteria": object{"OriginDestCriteria": object{
			"OriginDepCriteria":   object{"IATA_LocationCode": input.FromCity, "Date": input.DepartureDate},
			"DestArrivalCriteria": object{"IATA_LocationCode": input.ToCity},
		}},
	})
	var result shoppingResult
	if err := ota.post(ctx, ota.airlineURL, "/airshopping", payload, &result); err != nil {
		return nil, err
	}
	if result.AirShopping == nil {
		return nil, errors.New("invalid AirShopping response")
	}
	if result.AirShopping.Error != nil {
		return nil, errors.New(result.AirShopping.Error.DescText)
	}
	response := result.AirShopping.Response
	flights := make([]object, 0, len(response.OffersGroup.CarrierOffers))
	for _, carrierOffer := range response.OffersGroup.CarrierOffers {
		if carrierOffer.Offer != nil {
			flights = append(flights, ota.flight(*carrierOffer.Offer))
		}
	}
	output := object{"flights": flights}
	summary := response.DataLists.Summary
	if summary == nil && len(flights) != 0 {
		summary = defaultSummary(response.OffersGroup.CarrierOffers, departureDate)
	}
	if summary != nil {
		count := len(flights)
		if summary.TotalResults == nil {
			summary.TotalResults = &count
		}
		summary.SortBy = nonempty(summary.SortBy, "Best")
		summary.LowestPrice = withTax(summary.LowestPrice, ota.taxPercent)
		summary.HighestPrice = withTax(summary.HighestPrice, ota.taxPercent)
		for index := range summary.DatePrices {
			price := &summary.DatePrices[index]
			price.MinPrice = withTax(price.MinPrice, ota.taxPercent)
		}
		if summary.DatePrices == nil {
			summary.DatePrices = []datePrice{}
		}
		output["summary"] = summary
	}
	return output, nil
}

func (ota *backend) flight(offer offer) object {
	journey := offer.JourneyOverview
	departure, arrival := journey.Departure, journey.Arrival
	fares := make([]object, 0, len(offer.OfferItem))
	for _, item := range offer.OfferItem {
		total := item.Price.TotalAmount
		brand := nonempty(item.FareDetail.FareBrand, "Standard")
		basePrice := json.Number(nonempty(total.Value.String(), "0"))
		fares = append(fares, object{
			"fareId": item.OfferItemID, "providerName": nonempty(offer.OwnerCode, "Airline"),
			"basePrice": basePrice, "price": withTax(basePrice, ota.taxPercent),
			"currency": nonempty(total.CurCode, "USD"), "cabinClass": nonempty(item.FareDetail.CabinClass, "ECONOMY"),
			"fareBrand": brand, "description": brand, "rating": 5, "reviewCount": 500, "recommended": false,
			"baggageInfo": object{"cabinBags": 1, "checkedBags": 1, "cabinBagIncluded": true, "checkedBagIncluded": true},
		})
	}
	return object{
		"flightId": offer.OfferID, "flightNumber": journey.FlightNumber,
		"airlineCode": nonempty(offer.OwnerCode, "XX"), "airlineName": nonempty(offer.OwnerCode, "Airline"),
		"departureAirport": departure.Code, "departureCity": nonempty(departure.CityName, departure.Code), "departureTime": departure.DateTime,
		"arrivalAirport": arrival.Code, "arrivalCity": nonempty(arrival.CityName, arrival.Code), "arrivalTime": arrival.DateTime,
		"durationMinutes": flightDuration(departure.DateTime, arrival.DateTime), "flightType": "DIRECT",
		"hasWifi": true, "hasPowerOutlet": true, "co2Emission": "7% less CO2e than typical", "fareOptions": fares,
	}
}

func flightDuration(dep, arr string) int {
	const localTime = "2006-01-02T15:04:05"
	if len(dep) < len(localTime) || len(arr) < len(localTime) {
		return 0
	}
	start, startErr := time.Parse(localTime, dep[:len(localTime)])
	end, endErr := time.Parse(localTime, arr[:len(localTime)])
	if startErr != nil || endErr != nil {
		return 0
	}
	return int(end.Sub(start).Minutes())
}

func defaultSummary(offers []struct{ Offer *offer }, date time.Time) *searchSummary {
	var lowest, highest json.Number
	var minPrice, maxPrice *big.Rat
	for _, carrier := range offers {
		if carrier.Offer == nil {
			continue
		}
		for _, item := range carrier.Offer.OfferItem {
			price := item.Price.TotalAmount.Value
			decimal, valid := new(big.Rat).SetString(price.String())
			if !valid {
				continue
			}
			if minPrice == nil || decimal.Cmp(minPrice) < 0 {
				minPrice, lowest = decimal, price
			}
			if maxPrice == nil || decimal.Cmp(maxPrice) > 0 {
				maxPrice, highest = decimal, price
			}
		}
	}
	summary := &searchSummary{
		LowestPrice: json.Number(nonempty(lowest.String(), "0")), HighestPrice: json.Number(nonempty(highest.String(), "0")),
	}
	for offset := range 6 {
		summary.DatePrices = append(summary.DatePrices, datePrice{
			Date: date.AddDate(0, 0, offset).Format("02 Jan"), MinPrice: summary.LowestPrice, Selected: offset == 0,
		})
	}
	return summary
}

func withTax(price json.Number, percent int) json.Number {
	amount, valid := new(big.Rat).SetString(price.String())
	if !valid {
		return ""
	}
	return json.Number(amount.Mul(amount, big.NewRat(int64(100+percent), 100)).FloatString(2))
}

func nonempty(value, defaultValue string) string {
	if value == "" {
		return defaultValue
	}
	return value
}
