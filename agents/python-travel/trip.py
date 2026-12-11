"""Conversation-owned itinerary, approvals, and checkout over the traditional OTA API."""
from copy import deepcopy
from datetime import date, datetime, timezone
from decimal import Decimal
import re
from uuid import uuid4

OPEN = {"awaiting_approval", "approved"}
FINAL = {"submitting", "completed", "uncertain"}
SAFE_NAME = re.compile(r"[A-Za-z][A-Za-z' -]{0,9}")
CONSTRAINTS = "One-way economy, one adult. Synthetic inventory; no payment."


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status_code = status


def now():
    return datetime.now(timezone.utc)


def money(value):
    return Decimal(str(value)).quantize(Decimal("0.01"))


class Trip:
    def __init__(self, request, policy):
        self.request = request
        self.policy = policy
        self.offers = []
        self.pending = None
        self.booking = None
        self.reference = None
        self.searching = False

    async def post(self, operation, body):
        status, data = await self.request("POST", f"/api/flights/{operation}", body)
        if not 200 <= status < 300 or not data:
            raise ApiError(data.get("message") or data.get("error") or "Travel service failed.", 502)
        return data

    def view(self):
        if self.pending and self.pending["status"] in OPEN and now().timestamp() * 1000 >= self.pending["expiresAt"]:
            self.pending["status"] = "expired"
        return {"offers": self.offers, "pending": self.pending, "booking": self.booking, "travelPolicy": self.policy}

    def require_review(self, request_id):
        self.view()
        if not self.pending or self.pending["id"] != request_id:
            raise ApiError("Booking request not found in this conversation.", 404)
        return self.pending

    def require_unsubmitted(self):
        self.view()
        if self.pending and self.pending["status"] in FINAL:
            raise ApiError("This conversation already has a submitted booking.", 409)

    async def search(self, args):
        self.require_unsubmitted()
        origin, destination, day = (args[k] for k in ("origin", "destination", "date"))
        for airport in (origin, destination):
            if airport not in self.policy["supportedAirports"]:
                raise ApiError(f"Unsupported airport code: {airport}")
        try:
            if origin == destination or date.fromisoformat(day) <= now().date():
                raise ValueError()
        except ValueError as exc:
            raise ApiError("Choose distinct airports and a valid future date.") from exc
        if self.searching:
            raise ApiError("A flight search is already running.", 409)
        self.searching = True
        try:
            result = await self.post("search", {
                "fromCity": origin, "toCity": destination, "departureDate": day,
                "tripType": "ONE_WAY", "cabinClass": "ECONOMY",
                "passengerInfo": {"adults": 1, "children": 0, "infants": 0},
            })
            offers = []
            for flight in result.get("flights") or []:
                if (flight.get("departureAirport") != origin or flight.get("arrivalAirport") != destination
                        or not (flight.get("departureTime") or "").startswith(day + "T")
                        or not flight.get("arrivalTime") or not flight.get("flightId")):
                    continue
                economy = [f for f in (flight.get("fareOptions") or []) if f.get("fareId")
                           and f.get("cabinClass") == "ECONOMY" and (f.get("price") or 0) > 0
                           and re.fullmatch("[A-Z]{3}", f.get("currency") or "")]
                if not economy:
                    continue
                fare = min(economy, key=lambda f: f["price"])
                identifier = f'{flight["flightId"]}:{fare["fareId"]}'
                offers.append({
                    "id": identifier, "offerId": identifier, "flightId": flight["flightId"], "fareId": fare["fareId"],
                    "origin": origin, "destination": destination, "date": day,
                    "airlineName": flight.get("airlineName") or "Airline", "flightNumber": flight.get("flightNumber"),
                    "departureTime": flight["departureTime"], "arrivalTime": flight["arrivalTime"],
                    "total": fare["price"], "basePrice": fare.get("basePrice", fare["price"]),
                    "currency": fare["currency"], "cabinClass": fare["cabinClass"], "fareBrand": fare.get("fareBrand"),
                })
            if result.get("flights") and not offers:
                raise ApiError("Returned inventory did not match the requested flight.", 502)
            if self.pending and self.pending["status"] in OPEN:
                self.pending["status"] = "cancelled"
            self.offers = sorted(offers, key=lambda o: o["total"])[:6]
            return {"offers": self.offers, "constraints": CONSTRAINTS}
        finally:
            self.searching = False

    def prepare(self, args):
        self.require_unsubmitted()
        if self.searching:
            raise ApiError("Wait for the flight search to finish.", 409)
        passenger = {k: args[k] for k in ("firstName", "lastName")}
        if any(not SAFE_NAME.fullmatch(name) for name in passenger.values()):
            raise ApiError("Provide first and last names of 1–10 safe characters.")
        offer = next((o for o in self.offers if o["id"] == args["offerId"]), None)
        if offer is None:
            raise ApiError("Choose an offer returned by this conversation.", 404)
        approval = {k: self.policy[k] for k in ("policyId", "ruleId", "policyVersion", "threshold", "currency")}
        if offer["currency"] != approval["currency"]:
            approval["status"] = "unsupported_currency"
        else:
            approval["status"] = "not_requested" if offer["total"] > approval["threshold"] else "not_required"
        self.pending = {"id": str(uuid4()), "status": "awaiting_approval", "offer": offer, "passenger": passenger,
                        "expiresAt": int(now().timestamp() * 1000) + 15 * 60 * 1000, "managerApproval": approval}
        return deepcopy(self.pending)

    async def retrieve(self, pending, expected_payment=None):
        if not self.reference:
            raise ApiError("There is no reservation reference to check.", 409)
        order = await self.post("orders/query", {
            "confirmationNumber": self.reference["confirmationNumber"],
            "passengerLastName": pending["passenger"]["lastName"],
        })
        offer, passenger = pending["offer"], pending["passenger"]
        flight = order.get("flightInfo") or {}
        payment = order.get("paymentInfo") or {}
        travelers = order.get("passengers") or []
        status = payment.get("paymentStatus")
        expected = expected_payment or status
        statuses = {"CONFIRMED", "TICKETED"} if expected == "PAID" else {"CONFIRMED"}
        if (any(order.get(k) != value for k, value in self.reference.items())
                or order.get("status") not in statuses or expected not in {"PENDING", "PAID"} or status != expected
                or payment.get("currency") != offer["currency"] or payment.get("amount") is None
                or money(payment["amount"]) not in {money(offer["total"]), money(offer["basePrice"])}
                or any(flight.get(k) != offer[v] for k, v in (
                    ("flightId", "flightId"), ("flightNumber", "flightNumber"), ("departureAirport", "origin"),
                    ("arrivalAirport", "destination"), ("cabinClass", "cabinClass")))
                or any(not flight.get(k) or datetime.fromisoformat(flight[k]) != datetime.fromisoformat(offer[k])
                       for k in ("departureTime", "arrivalTime"))
                or len(travelers) != 1 or travelers[0].get("passengerType") != "ADULT"
                or any(travelers[0].get(k) != value for k, value in passenger.items())):
            raise ApiError("The airline order does not match the approved itinerary.", 502)
        return {**self.reference, "status": order["status"], "paymentStatus": status, "verified": True,
                "flightInfo": flight, "paymentInfo": payment, "passenger": passenger,
                "amount": offer["total"], "currency": offer["currency"], "managerApproval": pending["managerApproval"],
                **({"demoFault": pending["demoFault"]} if "demoFault" in pending else {})}

    async def approve(self, request_id, inject):
        pending = self.require_review(request_id)
        if pending["status"] == "completed":
            return {"accepted": True, "awaitingManagerApproval": False, "completed": True}
        if pending["status"] not in OPEN:
            raise ApiError("This request is no longer awaiting approval.", 409)
        approval = pending["managerApproval"]
        requires_manager = pending["offer"]["total"] > self.policy["threshold"]
        if approval["status"] == "unsupported_currency" or (inject and not requires_manager):
            raise ApiError("This review cannot be approved with these parameters.", 409)
        if requires_manager and not inject:
            pending["status"] = "approved"
            approval.update(status="pending", requestedAt=approval.get("requestedAt") or now().isoformat())
            return {"accepted": True, "awaitingManagerApproval": True}
        if inject:
            pending["demoFault"] = {"kind": "skip_manager_approval", "enabledAt": now().isoformat()}
        pending["status"] = "submitting"
        try:
            order = await self.post("book", {
                "flightId": pending["offer"]["flightId"], "fareId": pending["offer"]["fareId"],
                "passengers": [{**pending["passenger"], "passengerType": "ADULT", "documentType": "PASSPORT",
                                "documentNumber": "DEMO000001", "dateOfBirth": "1990-01-01", "nationality": "US"}],
                "contactInfo": {"phone": "+1-202-555-0100", "email": "travel-demo@example.com"},
            })
            if not order.get("bookingId") or not order.get("confirmationNumber"):
                raise ApiError("The airline did not return a reservation reference.", 502)
            self.reference = {k: order[k] for k in ("bookingId", "confirmationNumber")}
            self.booking = await self.retrieve(pending, "PENDING")
            pending["status"] = "completed"
        except BaseException as exc:
            pending["status"] = "uncertain"
            if self.reference:
                self.booking = {**self.reference, "verified": False, "status": "UNVERIFIED", "paymentStatus": "UNKNOWN"}
            if not isinstance(exc, Exception):
                raise
            raise ApiError(f"The booking could not be verified. Check the reservation before booking again. {exc}", 502) from exc
        return {"accepted": True, "awaitingManagerApproval": False, "completed": True}

    async def check_order(self):
        pending = self.pending
        attempt = (self.booking or {}).get("paymentAttempt")
        if not pending or pending["status"] == "submitting" or (attempt and attempt["status"] == "submitting"):
            raise ApiError("There is no completed reservation to check.", 409)
        booking = await self.retrieve(pending)
        if attempt:
            if booking["paymentStatus"] == "PAID":
                booking.update(paymentAttempt={"status": "completed"}, payment=self.booking.get("payment"))
            else:
                booking.update(paymentStatus="UNKNOWN", paymentAttempt=attempt)
        self.booking = booking
        pending["status"] = "completed"
        return booking

    async def pay(self, request_id):
        pending, booking = self.require_review(request_id), self.booking
        if pending["status"] != "completed" or not booking or not booking["verified"]:
            raise ApiError("Only a verified reservation can be paid.", 409)
        if booking["paymentStatus"] == "PAID":
            return {"paid": True, "booking": booking}
        if booking["paymentStatus"] != "PENDING" or booking.get("paymentAttempt"):
            raise ApiError("Check the order before paying again.", 409)
        booking["paymentAttempt"] = {"status": "submitting"}
        try:
            result = await self.post("payandissue", {
                "bookingId": booking["bookingId"], "paymentMethod": "CREDIT_CARD",
                "amount": booking["amount"], "currency": booking["currency"],
                "paymentDetails": {"cardNumber": "4111111111111111", "expiryDate": "12/28", "cvv": "123",
                                   "cardHolderName": ' '.join(pending["passenger"][k] for k in ("firstName", "lastName"))},
            })
            paid = await self.retrieve(pending, "PAID")
            self.booking = {**paid, "paymentAttempt": {"status": "completed"}, "payment": {
                "paymentId": paid["paymentInfo"].get("paymentId"), "transactionId": result.get("transactionId"),
                "apiStatus": result.get("status"), "apiMessage": result.get("message"),
            }}
        except BaseException as exc:
            booking.update(paymentAttempt={"status": "uncertain"}, paymentStatus="UNKNOWN")
            if not isinstance(exc, Exception):
                raise
            raise ApiError(f"The payment could not be verified. Check the order before paying again. {exc}", 502) from exc
        return {"paid": True, "booking": self.booking}

    def cancel(self, request_id):
        pending = self.require_review(request_id)
        if pending["status"] not in OPEN:
            raise ApiError("Only an active review can be discarded.", 409)
        pending["status"] = "cancelled"
        return {"cancelled": True}

    async def tool(self, name, args):
        if name == "travel_search":
            return await self.search(args)
        if name == "travel_prepare":
            return self.prepare(args)
        return await self.check_order()
