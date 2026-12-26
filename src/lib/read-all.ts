const PAGE = 1000;

/** Every row, page by page: PostgREST caps one read. A failed read throws: as an empty page it would pass for ฿0. */
export async function readAll<T>(
  read: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await read(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data as T[] | null) ?? [];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}
