// Filters carried in a link's query string, read once when a page opens.
// The Daily Digest links each of its numbers to the page that shows the same
// rows: /commerce-reports?report=payments&from=2026-12-04&to=2026-12-04,
// /expenses?from=…&to=…

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function params() {
  try {
    return new URLSearchParams(window.location.search);
  } catch {
    return new URLSearchParams();
  }
}

/** { from, to } when the link carries both as 'YYYY-MM-DD' in order, else null. */
export function linkedDateRange() {
  const query = params();
  const from = query.get('from') || '';
  const to = query.get('to') || '';
  return DAY.test(from) && DAY.test(to) && from <= to ? { from, to } : null;
}

/** The value of `name` when it is one of `allowed`, else `fallback`. */
export function linkedChoice(name, allowed, fallback) {
  const value = params().get(name) || '';
  return allowed.includes(value) ? value : fallback;
}
