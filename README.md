# 🎫 Ticket Booking System

An end-to-end concert ticket booking app: React + TypeScript frontend, Node.js + TypeScript (Express) backend, Postgres for storage. Built as an educational demo; see [non-functional requirements](#non-functional-requirements) for production considerations.

## Contents

- [Quick start](#quick-start)
- [Architecture](#architecture)
- [Preventing double-booking](#preventing-double-booking)
- [API](#api)
- [Trade-offs & decisions](#trade-offs--decisions)
- [Non-functional requirements](#non-functional-requirements)
- [Testing](#testing)

## Quick start

Requires Node 20+, Docker (for Postgres), npm.

```bash
# 1. Start Postgres
docker compose up -d

# 2. Backend
cd backend
cp .env.example .env
npm install
npm run migrate   # creates schema
npm run seed      # seeds 2 demo events with VIP/Front Row/GA tiers
npm run dev       # http://localhost:4000

# 3. Frontend (separate terminal)
cd frontend
npm install
npm run dev       # http://localhost:5173
```

Open <http://localhost:5173> — the Vite dev server proxies `/api/*` to the backend (see `frontend/vite.config.ts`), so no CORS setup or hardcoded backend URL is needed in dev.

Run the test suite (concurrency test suite for double-booking prevention):

```bash
cd backend
npm test
```

## Architecture

```text
ticket-booking/
├── docker-compose.yml        # Postgres instance for local dev
├── backend/                  # Express + TypeScript + pg
│   └── src/
│       ├── db/               # migrations, migrate/seed scripts, pool
│       ├── services/         # events.ts, booking.ts (the core logic)
│       ├── routes/           # thin HTTP layer over services
│       └── app.ts, index.ts
└── frontend/                 # React + TypeScript + Vite
    └── src/
        ├── api/client.ts     # typed fetch wrapper
        ├── components/       # EventList, EventCatalog, Checkout, Confirmation UIs
        └── App.tsx           # small view state machine (no router)
```

Each ticket is modeled as its own row (not just a per-tier counter). See
schema comments in [init.sql](./backend/src/db/migrations/001_init.sql).
This satisfies the double booking requirement and gives each ticket a lifecycle
(`available → reserved → booked`, or `→ released` on a declined payment)
instead of a number that can only ever go up or down. More on that in the
following section.

## Preventing double-booking

This is critical. here's the full mechanism (also commented in [booking.ts](backend/src/services/booking.ts)).

### Problem

Two users request the last GA ticket for an event at the same instant. Exactly
one should succeed.

### Solution

A single Postgres transaction per booking request, using `SELECT ... FOR UPDATE SKIP LOCKED`:

```sql
WITH claimed AS (
  SELECT id FROM tickets
  WHERE tier_id = $1 AND status = 'available'
  ORDER BY id
  FOR UPDATE SKIP LOCKED
  LIMIT $2
)
UPDATE tickets SET status = 'reserved', reserved_by = $3, reserved_at = now()
WHERE id IN (SELECT id FROM claimed)
RETURNING id;
```

- `FOR UPDATE` takes a row lock on each candidate ticket row within the transaction.
- `SKIP LOCKED` means a concurrent transaction that already has a lock on a row is skipped rather than blocked on. Two requests racing for the same tier therefore claim **disjoint** sets of rows — neither can ever walk away with a ticket the other already holds, and neither queues behind the other's lock.
- This keeps the system fast under contention: a naive `SELECT ... FOR UPDATE` (no `SKIP LOCKED`) or a table/tier-level lock would serialize every booking attempt for a hot tier behind a single lock, which falls over exactly when it matters most (a popular show going on sale).
- If fewer rows come back than requested, the transaction rolls back and the client gets a `409`; no partial holds are ever left behind.
- Payment simulation happens **inside the same transaction** as the ticket claim, so a reader can never observe a ticket marked `reserved`/`booked` whose booking is actually `failed`, or vice versa. A declined payment releases its tickets back to `available` in the same commit.

#### Idempotency & Verification

- Idempotency is guaranteed by ensuring every booking request carries a client
generated `idempotencyKey`, stored with a `UNIQUE` constraint. A retried request
(client timeout + retry, double-click) either short-circuits on a fast-path lookup,
or — if it raced a duplicate in true parallel — hits the unique constraint on
insert and returns the original booking instead of claiming tickets twice.

This is proven by a dedicated test case, not just asserted.

**Verification:** Idempotency is verified, not just asserted by
[concurrency.test.ts](./backend/tests/concurrency.test.ts), which fires 20
concurrent booking requests at a tier stocked with 5 tickets and asserts
*exactly* 5 succeed, the other 15 get a clean `409`, and no ticket is ever
claimed by two different bookings. A second test fires two concurrent requests
sharing one idempotency key and asserts they resolve to the identical booking.
Both pass reliably (verified across repeated runs, not a one-off) against a real
Postgres instance; this isn't a mocked-out unit test, it evaluates the actual lock
behavior.

## API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/events` | List events |
| GET | `/events/:id` | Event detail with live tier availability |
| POST | `/bookings` | `{ eventId, items: [{tierId, quantity}], idempotencyKey, userId? }` → booking (201 confirmed / 402 payment declined / 409 sold out) |
| GET | `/bookings/:id` | Booking detail |

## Trade-offs & decisions

- **Ticket-row-per-unit vs. a per-tier counter.** A counter (`UPDATE tiers SET available = available - N WHERE available >= N`) would be simpler and sufficient for unassigned GA inventory, and is the better choice at scale (millions of GA tickets as literal rows is real storage/index overhead). I chose individual rows to frame the guarantee in terms of "the same ticket," and which provides natural audit trail (which ticket, held by whom, since when) essentially for free. Documented here since it's a real trade-off, not an obviously-correct choice — a production system might do rows for VIP/Front Row (small counts, seat-like) and a counter for GA (large counts, unassigned).
- **Synchronous payment simulation, no reservation TTL.** Because payment is simulated in-process, the whole booking resolves in one HTTP request/transaction — there's no window where a ticket is held pending a real external payment call, so no background sweeper is needed to release abandoned holds. Swapping in a real payment provider would reintroduce that window (`reserved` tickets sitting in limbo while the user is on a hosted checkout page) and require a TTL + expiry job. The `reserved_at` column is already there for exactly that extension.
- **No router on the frontend.** Four screens, one linear flow (catalog → checkout → confirmation), driven by a small state union in `App.tsx`. A router (React Router) would add a dependency and URL-sync code without buying much here; worth revisiting if the catalog needs to support deep-linking a specific event.
- **Duplicated types between frontend and backend** [frontend types](./frontend/src/types.ts) mirrors [backend types](backend/src/types.ts) rather than a shared package. Not worth the tooling overhead (workspaces, build ordering) for two small type files at this scale; would extract to a shared package once the API surface grows.
- **Raw SQL over an ORM.** The concurrency-critical query (`SKIP LOCKED` inside a CTE) is exactly the kind of statement that's awkward to express and easy to get subtly wrong through most ORM query builders. Keeping it as plain SQL in `services/booking.ts`, with the transaction boundaries explicit, makes the guarantee this assignment cares about auditable at a glance.
- **Mocked users.** This exercise bypasses auth and user management; The frontend persists a random guest id in [localStorage](./frontend/src/lib/mockUser.ts) so `user_id`/`reserved_by` mean something across a session without building real accounts.

## Non-functional requirements

- **Availability (99.99% intent).** Run the API as stateless instances behind a load balancer with health checks and auto-scaling — no session state lives in the process, so any instance can serve any request. Postgres would run with a synchronous standby and automated failover (e.g., RDS/Aurora Multi-AZ) rather than as the single container in the [docker-compose file](./docker-compose.yml). Idempotency keys make client-side retries across a failover safe by construction — a retried booking during a brief primary failover resolves to the same result instead of double-charging or double-claiming.

- **Scale (1M DAU, 50k peak concurrent).** The booking write path is intentionally a single short transaction, which is what makes it horizontally scalable: more Node instances just means more concurrent transactions hitting the same row-locking logic, and `SKIP LOCKED` degrades gracefully (no thundering-herd lock queue) as concurrency rises. Postgres connections become the real bottleneck before Node compute does at 50k concurrent — PgBouncer (or equivalent pooling) in front of Postgres is the first thing to add. The `GET /events/:id` read path (availability) is read far more often than it's written; at this scale it belongs behind a short-TTL cache (Redis, or even in-process with a few seconds' TTL) with invalidation on booking, and/or served from a read replica, so hot-event availability checks don't compete with the booking transaction for the same connections.

- **Performance (booking p95 < 500ms).** The booking transaction is one round trip: a CTE-based claim, two small inserts, and (in this simulation) no external network call in the hot path — a real payment integration would need to either move off the request's critical path (reserve now, confirm async via webhook) or budget its own latency against the 500ms target. `idx_tickets_tier_status` keeps the claim query's scan cheap regardless of how large the tickets table grows. This is asserted here, not benchmarked — validating it for real would mean load-testing the concurrency test's scenario with `autocannon` or `k6` against a production-sized dataset.

- **Global users, single currency.** No geo-specific logic was needed (no auth, no localization requirement), so this is handled entirely by *not* doing anything currency-related beyond formatting in USD (`frontend/src/lib/format.ts`). At scale, the availability read path is the one worth pushing to the edge — a CDN or regional read replica in front of `GET /events/:id` would cut latency for distant users without touching the correctness-critical booking write path, which should stay centralized against the primary.

## Testing

[concurrency.test.ts](./backend/tests/concurrency.test.ts) covers the critical-path correctness guarantee (see [above](#preventing-double-booking)).
