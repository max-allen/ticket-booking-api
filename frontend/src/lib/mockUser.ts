const STORAGE_KEY = "ticket-booking:guest-id";

/**
 * Provides a stable per-browser identity as users are mocked.
 * guest id is persisted in localStorage.
 */
export function getMockUserId(): string {
  let id = localStorage.getItem(STORAGE_KEY);
  if (!id) {
    id = `guest-${crypto.randomUUID()}`;
    localStorage.setItem(STORAGE_KEY, id);
  }
  return id;
}
