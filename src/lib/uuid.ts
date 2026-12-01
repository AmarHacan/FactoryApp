/** A random v4 UUID for idempotency keys (one per attempt; a retry of the same attempt reuses it). */
export const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
  const r = Math.floor(Math.random() * 16);
  return (ch === 'x' ? r : (r % 4) + 8).toString(16);
});
