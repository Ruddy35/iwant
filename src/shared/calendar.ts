const minuteMs = 60_000;

export function earliestReservationDate(offset: unknown, now = Date.now()): string | null {
  // Older v1 clients use the earliest current calendar day across time zones.
  if (offset === undefined) return new Date(now - 720 * minuteMs).toISOString().slice(0, 10);
  if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < -720 || offset > 840) return null;
  return new Date(now + offset * minuteMs).toISOString().slice(0, 10);
}
