import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createBooking, ApiRequestError, fetchEvent } from "../api/client";
import { formatCents } from "../lib/format";
import { getMockUserId } from "../lib/mockUser";
import { TIER_LABELS } from "../lib/tierLabels";
import type { Cart } from "../App";
import type { BookingResponse } from "../types";

interface Props {
  eventId: string;
  cart: Cart;
  onBack: () => void;
  onBooked: (result: BookingResponse) => void;
}

export function Checkout({ eventId, cart, onBack, onBooked }: Props) {
  const queryClient = useQueryClient();
  const { data: event } = useQuery({
    queryKey: ["event", eventId],
    queryFn: () => fetchEvent(eventId),
  });

  /**
   * NOTE: generated once per checkout attempt and reused across retries of the
   * submission, so a client-side retry after a dropped connection can't
   * create a second booking.
   */
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [submitError, setSubmitError] = useState<string | null>(null);

  const items = useMemo(
    () => Object.entries(cart).filter(([, qty]) => qty > 0).map(([tierId, quantity]) => ({ tierId, quantity })),
    [cart]
  );

  const mutation = useMutation({
    mutationFn: () =>
      createBooking({
        eventId,
        items,
        idempotencyKey,
        userId: getMockUserId(),
      }),
    onSuccess: (result) => {
      // invalidate event queries since availability has now changed
      queryClient.invalidateQueries({ queryKey: ["event", eventId] });
      onBooked(result);
    },
    onError: (err) => {
      setSubmitError(err instanceof ApiRequestError ? err.message : "Something went wrong. Please try again.");
    },
  });

  if (!event) return null;

  const tierById = new Map(event.tiers.map((t) => [t.id, t]));
  const totalCents = items.reduce((sum, item) => sum + (tierById.get(item.tierId)?.priceCents ?? 0) * item.quantity, 0);

  return (
    <div>
      <button className="link-btn" onClick={onBack} disabled={mutation.isPending}>
        ← Back
      </button>
      <h1>Review your order</h1>
      <p className="event-meta">{event.name}</p>

      <div className="order-summary">
        {items.map((item) => {
          const tier = tierById.get(item.tierId);
          if (!tier) return null;
          return (
            <div key={item.tierId} className="order-summary__row">
              <span>
                {item.quantity} × {TIER_LABELS[tier.name]}
              </span>
              <span>{formatCents(tier.priceCents * item.quantity)}</span>
            </div>
          );
        })}
        <div className="order-summary__row order-summary__row--total">
          <span>Total</span>
          <span>{formatCents(totalCents)}</span>
        </div>
      </div>

      {submitError && <p className="status-text status-text--error">{submitError}</p>}

      <button className="primary-btn" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
        {mutation.isPending ? "Processing…" : `Pay ${formatCents(totalCents)}`}
      </button>
      <p className="fine-print">Payment is simulated for this demo -- no real charge occurs.</p>
    </div>
  );
}
