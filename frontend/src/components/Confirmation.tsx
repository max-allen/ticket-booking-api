import { formatCents } from "../lib/format";
import type { BookingResponse } from "../types";

interface Props {
  booking: BookingResponse;
  onDone: () => void;
  onRetry: () => void;
}

export function Confirmation({ booking, onDone, onRetry }: Props) {
  if (booking.status === "confirmed") {
    return (
      <div className="confirmation confirmation--success">
        <h1>You're going! 🎉</h1>
        <p className="status-text">Booking confirmed.</p>
        <dl className="confirmation__details">
          <dt>Confirmation #</dt>
          <dd>{booking.id}</dd>
          <dt>Tickets</dt>
          <dd>{booking.items.length}</dd>
          <dt>Total charged</dt>
          <dd>{formatCents(booking.totalAmountCents)}</dd>
        </dl>
        <button className="primary-btn" onClick={onDone}>
          Back to events
        </button>
      </div>
    );
  }

  return (
    <div className="confirmation confirmation--failure">
      <h1>Payment declined</h1>
      <p className="status-text status-text--error">
        Your simulated payment was declined and no tickets were reserved for you.
      </p>
      <button className="primary-btn" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
