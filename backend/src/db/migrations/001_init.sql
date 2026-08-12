-- NOTE: see services/booking.ts for the full write path.
-- each individual ticket is its own row with a status. Booking N tickets in a
-- tier is implemented as an atomic claim over N available rows using
-- `SELECT ... FOR UPDATE SKIP LOCKED`, which lets concurrent requests race
-- for *different* rows instead of serializing behind one lock. This
-- prevents double-booking without collapsing throughput under contention.

CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gives gen_random_uuid()

CREATE TYPE tier_name AS ENUM ('VIP', 'FRONT_ROW', 'GA');
CREATE TYPE ticket_status AS ENUM ('available', 'reserved', 'booked', 'released');
CREATE TYPE booking_status AS ENUM ('pending', 'confirmed', 'failed', 'cancelled');

CREATE TABLE events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  venue TEXT NOT NULL,
  event_date TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ticket_tiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name tier_name NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  total_quantity INTEGER NOT NULL CHECK (total_quantity >= 0),
  UNIQUE (event_id, name)
);

-- One row per sellable ticket unit (GA tickets are unassigned but still each
-- get a row, since the requirement is the same ticket must not be
-- booked twice. this gives us that guarantee directly instead of relying
-- on a decrament counter).
CREATE TABLE tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tier_id UUID NOT NULL REFERENCES ticket_tiers(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  status ticket_status NOT NULL DEFAULT 'available',
  reserved_by TEXT,
  reserved_at TIMESTAMPTZ,
  booking_id UUID
);

-- The claim query filters on (tier_id, status) and locks rows in id order;
-- this index makes that scan cheap even with millions of ticket rows.
CREATE INDEX idx_tickets_tier_status ON tickets (tier_id, status);

CREATE TABLE bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NOTE: Unique constraint here is what makes retried booking
  -- requests (double-click, client timeout + retry) safe. subsequent
  -- attempts conflict and return the original result instead of
  -- claiming tickets twice.
  idempotency_key TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  status booking_status NOT NULL DEFAULT 'pending',
  total_amount_cents INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE booking_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE
);

CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  simulated_result TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_booking_items_booking ON booking_items (booking_id);
CREATE INDEX idx_payments_booking ON payments (booking_id);
