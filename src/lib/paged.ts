/**
 * Every row of a growing list, page by page (P-46, L-41): one PostgREST answer stops at 1000 rows without saying so.
 * `page(from, to)` runs the query with `.range(from, to)` and a stable order (created_at plus id); pages are read until
 * a short one comes back. The first error is returned as is.
 */
export const PAGE_ROWS = 1000;

export async function allPages<R, E>(
  page: (from: number, to: number) => PromiseLike<{ data: R[] | null; error: E | null }>,
  size: number = PAGE_ROWS,
): Promise<{ data: R[]; error: E | null }> {
  const rows: R[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) return { data: rows, error };
    const list = data ?? [];
    rows.push(...list);
    if (list.length < size) return { data: rows, error: null };
  }
}
