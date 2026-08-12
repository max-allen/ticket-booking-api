import { pool } from "../db/pool";
import { HttpError } from "../lib/httpError";
import { EventDetail, EventSummary } from "../types";

export async function listEvents(): Promise<EventSummary[]> {
  const { rows } = await pool.query(
    `SELECT id, name, venue, event_date FROM events ORDER BY event_date ASC`
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    venue: r.venue,
    eventDate: r.event_date,
  }));
}

/**
 * NOTE: availability is computed with a live COUNT rather than with counter column.
 * This keeps the tickets table as the single source of truth. Given assumed scale
 * this read path should be put behind a TTL cache (Redis) since it's read more often
 * than it changes.
 */

export async function getEventDetail(eventId: string): Promise<EventDetail> {
  const eventRes = await pool.query(
    `SELECT id, name, venue, event_date FROM events WHERE id = $1`,
    [eventId]
  );
  if (eventRes.rows.length === 0) {
    throw new HttpError(404, "Event not found");
  }
  const event = eventRes.rows[0];

  const tiersRes = await pool.query(
    `SELECT
       t.id,
       t.name,
       t.price_cents,
       t.total_quantity,
       COUNT(tk.id) FILTER (WHERE tk.status = 'available') AS available_quantity
     FROM ticket_tiers t
     LEFT JOIN tickets tk ON tk.tier_id = t.id
     WHERE t.event_id = $1
     GROUP BY t.id
     ORDER BY t.price_cents DESC`,
    [eventId]
  );

  return {
    id: event.id,
    name: event.name,
    venue: event.venue,
    eventDate: event.event_date,
    tiers: tiersRes.rows.map((r) => ({
      id: r.id,
      name: r.name,
      priceCents: r.price_cents,
      totalQuantity: r.total_quantity,
      availableQuantity: Number(r.available_quantity),
    })),
  };
}
