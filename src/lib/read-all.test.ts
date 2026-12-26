import { expect, it, vi } from "vitest";
import { readAll } from "./read-all";

const rows = (n: number) => Array.from({ length: n }, (_, i) => i);

it("keeps reading until a page comes back short", async () => {
  const read = vi.fn(async (from: number, to: number) => ({ data: rows(2500).slice(from, to + 1), error: null }));
  expect(await readAll<number>(read)).toEqual(rows(2500));
  expect(read.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
});

it("throws when a later page fails, instead of returning part of the list", async () => {
  const read = vi.fn().mockResolvedValueOnce({ data: rows(1000), error: null }).mockResolvedValueOnce({ data: null, error: new Error("down") });
  await expect(readAll(read)).rejects.toThrow("down");
});
