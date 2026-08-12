import { pool } from "./pool";

// NOTE: seeds two demo events with tiers and pre-populates one row in `tickets`
// per unit of inventory (that's what the booking transaction claims rows
// from). Safe to re-run: wipes and recreates the demo data each time.
const EVENTS = [
  {
    name: "Aurora Skyline — Live in Concert",
    venue: "Meridian Arena",
    eventDate: "2026-11-14T19:30:00-05:00",
    tiers: [
      { name: "VIP", priceCents: 10_000, quantity: 15 },
      { name: "FRONT_ROW", priceCents: 5_000, quantity: 40 },
      { name: "GA", priceCents: 1_000, quantity: 200 },
    ],
  },
  {
    name: "The Midnight Collective World Tour",
    venue: "Harborview Amphitheater",
    eventDate: "2026-12-05T20:00:00-05:00",
    tiers: [
      { name: "VIP", priceCents: 10_000, quantity: 10 },
      { name: "FRONT_ROW", priceCents: 5_000, quantity: 25 },
      { name: "GA", priceCents: 1_000, quantity: 150 },
    ],
  },
];

async function seed() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // wipe demo data (children cascade from events).
    await client.query("DELETE FROM events");

    for (const event of EVENTS) {
      const eventRes = await client.query(
        `INSERT INTO events (name, venue, event_date) VALUES ($1, $2, $3) RETURNING id`,
        [event.name, event.venue, event.eventDate]
      );
      const eventId = eventRes.rows[0].id;

      for (const tier of event.tiers) {
        const tierRes = await client.query(
          `INSERT INTO ticket_tiers (event_id, name, price_cents, total_quantity)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [eventId, tier.name, tier.priceCents, tier.quantity]
        );
        const tierId = tierRes.rows[0].id;

        // one row per unit of inventory.
        await client.query(
          `INSERT INTO tickets (tier_id, event_id, status)
           SELECT $1, $2, 'available' FROM generate_series(1, $3)`,
          [tierId, eventId, tier.quantity]
        );
      }
    }

    await client.query("COMMIT");
    console.log(`Seeded ${EVENTS.length} events.`);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
