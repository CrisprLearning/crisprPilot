// The prep journey a student row belongs to: an exam (IAT, NEST) and the year
// it is sat in, e.g. "IAT 2027". crispr-api stores it on transactional rows as
// prepJourneyCode + prepJourneyYear and returns the code's name as
// prepJourneyType. This is the one place the console reads, labels, keys and
// matches a journey. No imports, so it runs in plain Node: see
// __tests__/prepJourneys.test.mjs.

// The codes of crispr-api's Journey enum. The journey master list
// (/admin/preparation-journey/list) returns the name only, so the code of a
// name is kept here.
export const JOURNEY_CODES = { IAT: 1, NEST: 2 };

// What a filter sends for rows that carry no journey (older rows, and rows
// the console made before it recorded one).
export const NO_JOURNEY = 'none';

export function journeyTypeForCode(code) {
  const number = Number(code);
  return Object.keys(JOURNEY_CODES).find((type) => JOURNEY_CODES[type] === number) || '';
}

export function journeyCodeForType(type) {
  return JOURNEY_CODES[String(type || '').trim().toUpperCase()] || 0;
}

// "IAT:2027", or '' when the type or the year is missing.
export function journeyKey(type, year) {
  const name = String(type || '').trim().toUpperCase();
  const number = Number(year);
  return name && number > 0 ? `${name}:${number}` : '';
}

// { type, code, year } of a key; null for '', NO_JOURNEY or anything else.
export function parseJourneyKey(key) {
  const [type, year] = String(key || '').split(':');
  if (!type || !(Number(year) > 0)) return null;
  return { type, code: journeyCodeForType(type), year: Number(year) };
}

// "IAT 2027"; the type or the year alone when only one is known; '' for neither.
export function journeyLabel(type, year) {
  const name = String(type || '').trim().toUpperCase();
  return [name, Number(year) > 0 ? Number(year) : ''].filter(Boolean).join(' ');
}

// The journey of an API row, whichever of prepJourneyType / prepJourneyCode it
// carries. `key` is '' when the row has no complete journey.
export function journeyOf(row) {
  const type = String(row?.prepJourneyType || '').trim().toUpperCase() || journeyTypeForCode(row?.prepJourneyCode);
  const year = Number(row?.prepJourneyYear) > 0 ? Number(row.prepJourneyYear) : null;
  return { type, year, key: journeyKey(type, year), label: journeyLabel(type, year) };
}

// Does a row (anything with a `journeyKey`) pass a journey filter? '' keeps
// every row, NO_JOURNEY the ones without a journey.
export function matchesJourney(rowKey, filter) {
  if (!filter) return true;
  if (filter === NO_JOURNEY) return !rowKey;
  return rowKey === filter;
}

// A master-list row ({ journey, year, status }) as { key, type, year, label, active }.
function fromMaster(row) {
  const type = String(row?.journey || '').trim().toUpperCase();
  const year = Number(row?.year);
  const key = journeyKey(type, year);
  return key ? { key, type, year, label: journeyLabel(type, year), active: String(row?.status || '').toLowerCase() !== 'completed' } : null;
}

// The journeys a picker offers: the configured ones plus any the rows on
// screen already use (`usedKeys`), newest year first, IAT before NEST.
export function journeyChoices(master = [], usedKeys = []) {
  const byKey = new Map();
  master.forEach((row) => {
    const journey = fromMaster(row);
    if (journey) byKey.set(journey.key, journey);
  });
  usedKeys.forEach((key) => {
    const parsed = parseJourneyKey(key);
    if (parsed && !byKey.has(key)) {
      byKey.set(key, { key, type: parsed.type, year: parsed.year, label: journeyLabel(parsed.type, parsed.year), active: true });
    }
  });
  return [...byKey.values()].sort((a, b) => b.year - a.year || (journeyCodeForType(a.type) || 99) - (journeyCodeForType(b.type) || 99) || a.type.localeCompare(b.type));
}

// The exam names a form offers: the enum's, plus any the master list adds.
export function journeyTypes(master = []) {
  const types = new Set(Object.keys(JOURNEY_CODES));
  master.forEach((row) => { if (row?.journey) types.add(String(row.journey).toUpperCase()); });
  return [...types];
}

// The years a form offers: the configured ones plus `extra` (a value being
// edited), oldest first. With no master list yet: this year to two ahead.
export function journeyYears(master = [], extra = [], thisYear = new Date().getFullYear()) {
  const years = new Set();
  master.forEach((row) => { if (Number(row?.year) > 0) years.add(Number(row.year)); });
  if (years.size === 0) [thisYear, thisYear + 1, thisYear + 2].forEach((year) => years.add(year));
  extra.forEach((year) => { if (Number(year) > 0) years.add(Number(year)); });
  return [...years].sort((a, b) => a - b);
}

// A batch's name with its journey, for pickers that show the name only:
// "Alpha Batch · IAT 2027".
export function batchLabelWithJourney(name, row) {
  const { label } = journeyOf(row);
  return label ? `${name} · ${label}` : name;
}
