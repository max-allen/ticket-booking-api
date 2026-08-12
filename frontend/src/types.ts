/**
 * NOTE: Mirrors backend types. kept as a duplicate rather than shared project
 * given the size of the project. This would likely change as project grows.
 */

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

export interface BookingResponse {
  id: string;
  status: BookingStatus;
  totalAmountCents: number;
  eventId: string;
  createdAt: string;
  failureReason?: "sold_out" | "payment_declined";
  items: { ticketId: string; tierId: string; tierName: TierName }[];
}

export interface ApiError {
  error: string;
  code?: string;
}
