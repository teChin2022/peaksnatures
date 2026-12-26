"use client";

import { useEffect, useState } from "react";
import { readJson } from "../billing/read-billing";

interface List<Row> {
  /** What was asked for: another filter's rows are never shown as this one's. */
  key: string;
  /** Null: it could not be read. */
  rows: Row[] | null;
  /** Null where the route does not count them. */
  total: number | null;
  page: number;
  more: boolean;
}

/** One page of a list, added to the rows already there. `more`: another page may follow. */
async function readPage<Row extends { id: string }>(url: string, name: string, size: number, page: number, had: Row[]): Promise<Omit<List<Row>, "key">> {
  const body = await readJson(`${url}page=${page}&limit=${size}`);
  const read = body?.[name] as Row[] | undefined;
  if (!read) return { rows: null, total: null, page, more: false };
  // A row added since the page before pushes one that is already here onto this one.
  const ids = new Set(had.map((row) => row.id));
  const rows = [...had, ...read.filter((row) => !ids.has(row.id))];
  const total: number | null = body.total ?? null;
  // shortcut: without a count, a last page that is exactly full offers one more, empty one; count them if hosts notice.
  return { rows, total, page, more: read.length === size && (total === null || rows.length < total) };
}

/** One of the wallet page's lists, a page at a time. `url` ends where `page=` can follow. */
export function usePages<Row extends { id: string }>(url: string, name: string, size: number) {
  const [asked, setAsked] = useState(0);
  const [list, setList] = useState<List<Row> | null>(null);
  const [busy, setBusy] = useState(false);
  const key = `${asked} ${url}`;
  const now = list?.key === key ? list : null;

  useEffect(() => {
    let left = false;
    readPage<Row>(url, name, size, 1, []).then((first) => {
      if (!left) setList({ key, ...first });
    });
    return () => {
      left = true;
    };
  }, [key, url, name, size]);

  return {
    /** Undefined while it is read, null when it could not be. */
    rows: now?.rows,
    total: now?.total ?? null,
    more: now?.more ?? false,
    busy,
    reload: () => setAsked((n) => n + 1),
    /** False: the next page could not be read, and the list is as it was. */
    loadMore: async () => {
      if (!now?.rows) return true;
      setBusy(true);
      const next = await readPage(url, name, size, now.page + 1, now.rows);
      setBusy(false);
      if (!next.rows) return false;
      setList((last) => (last === now ? { key, ...next } : last));
      return true;
    },
  };
}
