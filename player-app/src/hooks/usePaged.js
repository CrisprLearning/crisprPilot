import { useEffect, useMemo, useState } from 'react';

// Splits a long list into pages and steps through them within the slide's
// own duration, so a list never overflows the screen.
export function usePaged(items, perPage, durationSeconds) {
  const list = Array.isArray(items) ? items : [];
  const pages = useMemo(() => {
    const out = [];
    for (let i = 0; i < list.length; i += perPage) out.push(list.slice(i, i + perPage));
    return out;
  }, [list, perPage]);
  const [page, setPage] = useState(0);
  const count = pages.length;
  useEffect(() => {
    if (count < 2) return undefined;
    const every = Math.max(4, (Number(durationSeconds) || 12) / count) * 1000;
    const t = setInterval(() => setPage((p) => (p + 1) % count), every);
    return () => clearInterval(t);
  }, [count, durationSeconds]);
  const index = count ? page % count : 0;
  return { items: pages[index] || [], page: index, pages: count };
}
