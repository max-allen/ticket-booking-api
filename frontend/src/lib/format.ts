/**
* Single currency display per the assignment's constraints (USD only,
* regardless of where the buyer is located).
*/
export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}
