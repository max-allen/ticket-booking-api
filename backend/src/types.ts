export type TierName = "VIP" | "FRONT_ROW" | "GA";

export interface TierAvailability {
  id: string;
  name: TierName;
  priceCents: number;
  totalQuantity: number;
  availableQuantity: number;
}

export interface EventSummary {
  id: string;
  name: string;
  venue: string;
  eventDate: string;
}

export interface EventDetail extends EventSummary {
  tiers: TierAvailability[];
}

export type BookingStatus = "pending" | "confirmed" | "failed" | "cancelled";

export interface BookingItemRequest {
  tierId: string;
  quantity: number;
}

export interface CreateBookingRequest {
  eventId: string;
  items: BookingItemRequest[];
  idempotencyKey: string;
  userId?: string;
}

export interface BookingResponse {
  id: string;
  status: BookingStatus;
  totalAmountCents: number;
  eventId: string;
  createdAt: string;
  failureReason?: "sold_out" | "payment_declined";
  soldOutTierId?: string;
  items: { ticketId: string; tierId: string; tierName: TierName }[];
}
