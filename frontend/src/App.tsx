import { useState } from "react";
import { EventList } from "./components/EventList";
import { EventCatalog } from "./components/EventCatalog";
import { Checkout } from "./components/Checkout";
import { Confirmation } from "./components/Confirmation";
import type { BookingResponse } from "./types";

export type Cart = Record<string, number>; // tierId -> quantity

type View =
  | { name: "events" }
  | { name: "catalog"; eventId: string }
  | { name: "checkout"; eventId: string }
  | { name: "confirmation"; eventId: string; booking: BookingResponse };

export default function App() {
  const [view, setView] = useState<View>({ name: "events" });
  const [cart, setCart] = useState<Cart>({});

  function selectEvent(eventId: string) {
    setCart({});
    setView({ name: "catalog", eventId });
  }

  function setQuantity(tierId: string, quantity: number) {
    setCart((prev) => {
      if (quantity <= 0) {
        const { [tierId]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [tierId]: quantity };
    });
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <span className="app-header__logo" onClick={() => setView({ name: "events" })}>
          🎫 Ticket Booking
        </span>
      </header>

      <div className="app-content">
        {view.name === "events" && <EventList onSelect={selectEvent} />}

        {view.name === "catalog" && (
          <EventCatalog
            eventId={view.eventId}
            cart={cart}
            onChangeQuantity={setQuantity}
            onBack={() => setView({ name: "events" })}
            onContinue={() => setView({ name: "checkout", eventId: view.eventId })}
          />
        )}

        {view.name === "checkout" && (
          <Checkout
            eventId={view.eventId}
            cart={cart}
            onBack={() => setView({ name: "catalog", eventId: view.eventId })}
            onBooked={(booking) => setView({ name: "confirmation", eventId: view.eventId, booking })}
          />
        )}

        {view.name === "confirmation" && (
          <Confirmation
            booking={view.booking}
            onDone={() => {
              setCart({});
              setView({ name: "events" });
            }}
            onRetry={() => setView({ name: "catalog", eventId: view.eventId })}
          />
        )}
      </div>
    </main>
  );
}
