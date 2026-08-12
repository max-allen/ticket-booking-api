import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app";
import { pool } from "../src/db/pool";

/**
 *
 * NOTE: this test suite is proof-of-correctness for the our double booking requirement.
 * it fires more concurrent booking requests at a tier than it has available ickets for,
 * and confirms the succeeded quantity.
 *
 * requires a reachable postgres instance with migrations applied.
 */

const app = createApp();

let eventId: string;
let tierId: string;
const TICKET_COUNT = 5;
const REQUEST_COUNT = 20;

beforeAll(async () => {
  const eventRes = await pool.query(
    `INSERT INTO events (name, venue, event_date) VALUES ('Concurrency Test Event', 'Test Venue', now()) RETURNING id`
  );
  eventId = eventRes.rows[0].id;

  const tierRes = await pool.query(
    `INSERT INTO ticket_tiers (event_id, name, price_cents, total_quantity)
     VALUES ($1, 'GA', 1000, $2) RETURNING id`,
    [eventId, TICKET_COUNT]
  );
  tierId = tierRes.rows[0].id;

  await pool.query(
    `INSERT INTO tickets (tier_id, event_id, status)
     SELECT $1, $2, 'available' FROM generate_series(1, $3)`,
    [tierId, eventId, TICKET_COUNT]
  );
});

afterAll(async () => {
  await pool.query(`DELETE FROM events WHERE id = $1`, [eventId]);
  await pool.end();
});

describe("booking concurrency", () => {
  it(`allows exactly ${TICKET_COUNT} of ${REQUEST_COUNT} concurrent requests to succeed`, async () => {
    const requests = Array.from({ length: REQUEST_COUNT }, () =>
      request(app)
        .post("/bookings")
        .send({
          eventId,
          items: [{ tierId, quantity: 1 }],
          idempotencyKey: randomUUID(),
          userId: `load-test-${randomUUID()}`,
        })
    );

    const responses = await Promise.all(requests);

    const claimed = responses.filter((r) => r.status === 201 || r.status === 402);
    const soldOut = responses.filter((r) => r.status === 409);

    expect(claimed.length).toBe(TICKET_COUNT);
    expect(soldOut.length).toBe(REQUEST_COUNT - TICKET_COUNT);

    // No two claimed bookings should ever reference the same ticket.
    const claimedTicketIds = claimed.flatMap((r) => r.body.items.map((i: any) => i.ticketId));
    expect(new Set(claimedTicketIds).size).toBe(claimedTicketIds.length);

    const { rows } = await pool.query(
      `SELECT status, COUNT(*) FROM tickets WHERE tier_id = $1 GROUP BY status`,
      [tierId]
    );
    const reserved = rows.find((r) => r.status === "reserved");
    expect(reserved).toBeUndefined();
  });

  it("treats concurrent requests with the same idempotency key as one booking", async () => {
    const dedicatedTier = await pool.query(
      `INSERT INTO ticket_tiers (event_id, name, price_cents, total_quantity)
       VALUES ($1, 'VIP', 10000, 2) RETURNING id`,
      [eventId]
    );
    const dedicatedTierId = dedicatedTier.rows[0].id;
    await pool.query(
      `INSERT INTO tickets (tier_id, event_id, status)
       SELECT $1, $2, 'available' FROM generate_series(1, 2)`,
      [dedicatedTierId, eventId]
    );

    const idempotencyKey = randomUUID();
    const body = {
      eventId,
      items: [{ tierId: dedicatedTierId, quantity: 1 }],
      idempotencyKey,
      userId: "idempotency-test-user",
    };

    const [first, second] = await Promise.all([
      request(app).post("/bookings").send(body),
      request(app).post("/bookings").send(body),
    ]);

    const bookingIds = [first.body.id, second.body.id];
    expect(bookingIds[0]).toBe(bookingIds[1]);

    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS count FROM booking_items WHERE booking_id = $1`,
      [bookingIds[0]]
    );
    expect(rows[0].count).toBe(1);
  });
});
