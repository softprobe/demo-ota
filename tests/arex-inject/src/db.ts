import pg from "pg";

export type OrderRow = {
  status: string;
  payment_status: string;
  flight_id: string | null;
  fare_id: string | null;
};

async function withClient<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = process.env.OTA_DATABASE_URL;
  if (!url) throw new Error("OTA_DATABASE_URL is required to assert PostgreSQL rows");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function order(bookingId: string): Promise<OrderRow | null> {
  return withClient(async (client) => {
    const result = await client.query<OrderRow>(
      "SELECT status, payment_status, flight_id, fare_id FROM ota_orders WHERE booking_id = $1",
      [bookingId],
    );
    return result.rows[0] ?? null;
  });
}

export async function paymentCount(bookingId: string): Promise<number> {
  return withClient(async (client) => {
    const result = await client.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM ota_payments WHERE booking_id = $1",
      [bookingId],
    );
    return Number(result.rows[0]?.count ?? "0");
  });
}
