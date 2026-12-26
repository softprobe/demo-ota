export const ALL_TARGETS = {
  search: { entry: "/api/flights/search", service: "airline", path: "/airshopping" },
  price: { entry: "/api/flights/book", service: "airline", path: "/offerprice" },
  create: { entry: "/api/flights/book", service: "airline", path: "/ordercreate" },
  booked: { entry: "/api/flights/book", service: "notification", path: "/v1/notifications/confirmation" },
  authorize: { entry: "/api/flights/payandissue", service: "payment", path: "/v1/payments/authorize" },
  issue: { entry: "/api/flights/payandissue", service: "airline", path: "/orderchange" },
  ticketed: { entry: "/api/flights/payandissue", service: "notification", path: "/v1/notifications/confirmation" },
  retrieve: { entry: "/api/flights/orders/query", service: "airline", path: "/orderretrieve" },
  refund: { entry: "/api/flights/refund/process", service: "airline", path: "/ordercancel" },
  reshop: { entry: "/api/flights/change", service: "airline", path: "/airshopping" },
  change: { entry: "/api/flights/change", service: "airline", path: "/orderchange" },
  services: { entry: "/api/flights/baggage/purchase", service: "airline", path: "/servicelist" },
  baggage: { entry: "/api/flights/baggage/purchase", service: "airline", path: "/orderchange" },
};

export type Operation = keyof typeof ALL_TARGETS;
export const {
  search, price, create, booked, authorize, issue, ticketed,
  retrieve, refund, reshop, change, services, baggage,
} = ALL_TARGETS;
