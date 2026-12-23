import React from 'react';

/**
 * The line under an empty list that a search, filters or both narrowed. It says
 * which of the two found nothing and offers to clear that one only, because a
 * search is not a filter.
 *
 *   <NoMatches what="orders" search={searchQuery} filtered={hasFilters}
 *     onClearSearch={() => setSearchInput('')} onClearFilters={clearFilters} />
 */
export default function NoMatches({ what, search = '', filtered = false, onClearSearch, onClearFilters }) {
  const term = String(search).trim();
  const clearSearch = <button type="button" onClick={onClearSearch}>Clear the search</button>;
  const clearFilters = <button type="button" onClick={onClearFilters}>{term ? 'clear the filters' : 'Clear the filters'}</button>;
  // The full stop stays on the button's line.
  const end = (button) => <span style={{ whiteSpace: 'nowrap' }}>{button}.</span>;
  if (term && filtered) return <p>No {what} match “{term}” with these filters. {clearSearch} or {end(clearFilters)}</p>;
  if (term) return <p>No {what} match “{term}”. {end(clearSearch)}</p>;
  return <p>No {what} match these filters. {end(clearFilters)}</p>;
}
