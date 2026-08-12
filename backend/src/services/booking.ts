import { PoolClient } from "pg";
import { pool } from "../db/pool";
import { HttpError } from "../lib/httpError";
import { BookingResponse, CreateBookingRequest } from "../types";

const PAYMENT_SUCCESS_RATE = Number(process.env.PAYMENT_SUCCESS_RATE ?? 0.9);

// NOTE: payments are simulated instead of using a payment service provider.
// everything before createBooking is what needs to be correct under
// concurrency, since ticket inventory is the contended resource
function simulatePayment(): boolean {
  return Math.random() < PAYMENT_SUCCESS_RATE;
}

async function fetchBookingResponse(
  client: PoolClient,
  bookingId: string
): Promise<BookingResponse> {
  const bookingRes = await client.query(
    `SELECT id, status, total_amount_cents, event_id, created_at
     FROM bookings WHERE id = $1`,
    [bookingId]
  );
  const booking = bookingRes.rows[0];

  const itemsRes = await client.query(
    `SELECT bi.ticket_id, t.id AS tier_id, t.name AS tier_name
     FROM booking_items bi
     JOIN tickets tk ON tk.id = bi.ticket_id
     JOIN ticket_tiers t ON t.id = tk.tier_id
     WHERE bi.booking_id = $1`,
    [bookingId]
  );

  return {
    id: booking.id,
    status: booking.status,
    totalAmountCents: booking.total_amount_cents,
    eventId: booking.event_id,
    createdAt: booking.created_at,
    items: itemsRes.rows.map((r) => ({
      ticketId: r.ticket_id,
      tierId: r.tier_id,
      tierName: r.tier_name,
    })),
    ...(booking.status === "failed" ? { failureReason: "payment_declined" as const } : {}),
  };
}

export async function createBooking(
  req: CreateBookingRequest
): Promise<BookingResponse> {
  if (req.items.length === 0) {
    throw new HttpError(400, "At least one ticket item is required");
  }
  for (const item of req.items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new HttpError(400, `Invalid quantity for tier ${item.tierId}`);
    }
  }

  const userId = req.userId ?? "guest";
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // if this exact request was already processed (client retry, double submission, etc),
    // return the original result.
    const existing = await client.query(
      `SELECT id FROM bookings WHERE idempotency_key = $1`,
      [req.idempotencyKey]
    );
    if (existing.rows.length > 0) {
      const response = await fetchBookingResponse(client, existing.rows[0].id);
      await client.query("COMMIT");
      return response;
    }

    let totalAmountCents = 0;
    const claimedTicketIds: string[] = [];

    for (const item of req.items) {
      const tierRes = await client.query(
        `SELECT price_cents FROM ticket_tiers WHERE id = $1 AND event_id = $2`,
        [item.tierId, req.eventId]
      );
      if (tierRes.rows.length === 0) {
        throw new HttpError(404, `Tier ${item.tierId} not found for this event`);
      }
      const priceCents = tierRes.rows[0].price_cents;

      /**
       * NOTE: This is the core of the no double booking guarantee.
       *  We atomically claim `quantity` rows still 'available' in tier.
       * `FOR UPDATE SKIP LOCKED` takes row locks on candidate rows but skips
       * any row another concurrent transaction already has locked instead of
       * blocking it. Two requests reacting for the same tier claim disjoint sets
       * of ticket rows. Neither can claim a ticket the other already has and neither
       * one queues behind anothers lock, which keeps things fast under contention vs
       * a plain `FOR UPDATE` or table level lock, which both serialize every booking
       * for a tier.
       */

      const claim = await client.query(
        `WITH claimed AS (
           SELECT id FROM tickets
           WHERE tier_id = $1 AND status = 'available'
           ORDER BY id
           FOR UPDATE SKIP LOCKED
           LIMIT $2
         )
         UPDATE tickets
         SET status = 'reserved', reserved_by = $3, reserved_at = now()
         WHERE id IN (SELECT id FROM claimed)
         RETURNING id`,
        [item.tierId, item.quantity, userId]
      );

      if (claim.rows.length < item.quantity) {
        // not enough inventory left. Rolling back releases all rows
        // claimed earlier in this loop since none has been committed (all or nothing).
        await client.query("ROLLBACK");
        throw new HttpError(
          409,
          `Only ${claim.rows.length} of ${item.quantity} requested tickets are available for this tier`,
          "SOLD_OUT"
        );
      }

      claimedTicketIds.push(...claim.rows.map((r) => r.id));
      totalAmountCents += priceCents * item.quantity;
    }

    let bookingId: string;
    try {
      const bookingRes = await client.query(
        `INSERT INTO bookings (idempotency_key, user_id, event_id, status, total_amount_cents)
         VALUES ($1, $2, $3, 'pending', $4) RETURNING id`,
        [req.idempotencyKey, userId, req.eventId, totalAmountCents]
      );
      bookingId = bookingRes.rows[0].id;
    } catch (err: any) {
      if (err.code === "23505") {
        // lost the race: another request with the same idempotency key committed first.
        // winner's booking is handed back.
        await client.query("ROLLBACK");
        return await getBooking(req.idempotencyKey, "idempotency_key");
      }
      throw err;
    }

    await client.query(
      `INSERT INTO booking_items (booking_id, ticket_id)
       SELECT $1, unnest($2::uuid[])`,
      [bookingId, claimedTicketIds]
    );
    await client.query(
      `UPDATE tickets SET booking_id = $1 WHERE id = ANY($2::uuid[])`,
      [bookingId, claimedTicketIds]
    );

    // simulate payment inside the same transaction so the ticket and booking status kept in sync.
    const approved = simulatePayment();

    if (approved) {
      await client.query(`UPDATE bookings SET status = 'confirmed' WHERE id = $1`, [bookingId]);
      await client.query(
        `UPDATE tickets SET status = 'booked' WHERE id = ANY($1::uuid[])`,
        [claimedTicketIds]
      );
      await client.query(
        `INSERT INTO payments (booking_id, status, simulated_result) VALUES ($1, 'success', 'approved')`,
        [bookingId]
      );
    } else {
      await client.query(`UPDATE bookings SET status = 'failed' WHERE id = $1`, [bookingId]);
      // releases tickets back to the pool for declined payments
      await client.query(
        `UPDATE tickets
         SET status = 'available', reserved_by = NULL, reserved_at = NULL, booking_id = NULL
         WHERE id = ANY($1::uuid[])`,
        [claimedTicketIds]
      );
      await client.query(
        `INSERT INTO payments (booking_id, status, simulated_result) VALUES ($1, 'failed', 'declined')`,
        [bookingId]
      );
    }

    const response = await fetchBookingResponse(client, bookingId);
    await client.query("COMMIT");
    return response;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function getBooking(
  value: string,
  by: "id" | "idempotency_key" = "id"
): Promise<BookingResponse> {
  const client = await pool.connect();
  try {
    const column = by === "id" ? "id" : "idempotency_key";
    const res = await client.query(`SELECT id FROM bookings WHERE ${column} = $1`, [value]);
    if (res.rows.length === 0) {
      throw new HttpError(404, "Booking not found");
    }
    return await fetchBookingResponse(client, res.rows[0].id);
  } finally {
    client.release();
  }
}
