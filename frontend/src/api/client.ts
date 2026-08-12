import { ApiError, BookingResponse, EventDetail, EventSummary } from "../types";

const BASE_URL = "/api";

export class ApiRequestError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });

  if (!res.ok) {
    const body: ApiError = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiRequestError(res.status, body.error, body.code);
  }

  return res.json();
}

export function fetchEvents(): Promise<EventSummary[]> {
  return request("/events");
}

export function fetchEvent(eventId: string): Promise<EventDetail> {
  return request(`/events/${eventId}`);
}

export interface CreateBookingPayload {
  eventId: string;
  items: { tierId: string; quantity: number }[];
  idempotencyKey: string;
  userId: string;
}

/**
* NOTE: booking failures are modeled two ways intentionally. 409 (sold out) throws
*  as the user's cart is no longer valid, while 402 (simulated payment decline) is
* a well formed BookingResponse with status: 'failed' that the caller renders as a
* normal outcome, not an exception. Handled here rather than via the generic `request`
* helper, which treats every non-2xx as an error.
*/
export async function createBooking(payload: CreateBookingPayload): Promise<BookingResponse> {
  const res = await fetch(`${BASE_URL}/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (res.status === 201 || res.status === 402) {
    return res.json();
  }

  const body: ApiError = await res.json().catch(() => ({ error: res.statusText }));
  throw new ApiRequestError(res.status, body.error, body.code);
}
