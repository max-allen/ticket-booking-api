import { useQuery } from "@tanstack/react-query";
import { fetchEvent } from "../api/client";
import { formatCents } from "../lib/format";
import { QuantityStepper } from "./QuantityStepper";
import { TIER_LABELS } from "../lib/tierLabels";
import type { Cart } from "../App";

interface Props {
  eventId: string;
  cart: Cart;
  onChangeQuantity: (tierId: string, quantity: number) => void;
  onBack: () => void;
  onContinue: () => void;
}

export function EventCatalog({ eventId, cart, onChangeQuantity, onBack, onContinue }: Props) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["event", eventId],
    queryFn: () => fetchEvent(eventId),
    refetchInterval: 10_000,
  });

  if (isLoading) return <p className="status-text">Loading event…</p>;
  if (isError) {
    return <p className="status-text status-text--error">Couldn't load event: {(error as Error).message}</p>;
  }
  if (!data) return null;

  const totalSelected = Object.values(cart).reduce((sum, qty) => sum + qty, 0);

  return (
    <div>
      <button className="link-btn" onClick={onBack}>
        ← All events
      </button>
      <h1>{data.name}</h1>
      <p className="event-meta">
        {data.venue} ·{" "}
        {new Date(data.eventDate).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
      </p>

      <div className="tier-list">
        {data.tiers.map((tier) => {
          const selected = cart[tier.id] ?? 0;
          const soldOut = tier.availableQuantity === 0;
          return (
            <div key={tier.id} className="tier-row">
              <div className="tier-row__info">
                <span className="tier-row__name">{TIER_LABELS[tier.name]}</span>
                <span className="tier-row__price">{formatCents(tier.priceCents)}</span>
                <span className={`tier-row__availability ${soldOut ? "tier-row__availability--sold-out" : ""}`}>
                  {soldOut ? "Sold out" : `${tier.availableQuantity} left`}
                </span>
              </div>
              <QuantityStepper
                value={selected}
                max={Math.min(tier.availableQuantity, 10)}
                disabled={soldOut}
                onChange={(next) => onChangeQuantity(tier.id, next)}
              />
            </div>
          );
        })}
      </div>

      <button className="primary-btn" disabled={totalSelected === 0} onClick={onContinue}>
        {totalSelected === 0 ? "Select tickets to continue" : `Continue with ${totalSelected} ticket${totalSelected === 1 ? "" : "s"}`}
      </button>
    </div>
  );
}
