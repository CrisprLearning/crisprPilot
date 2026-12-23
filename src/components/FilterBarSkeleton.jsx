import React from 'react';

/** Stands in for a search bar and its filters on a page that draws them only once its data is in. */
export default function FilterBarSkeleton({ filters = 2 }) {
  return (
    <div className="filter-bar" aria-hidden="true">
      <div className="shimmer-block is-search" />
      {Array.from({ length: filters }, (_, i) => <div key={i} className="shimmer-block is-filter" />)}
    </div>
  );
}

/** Stands in for a page's panels, one block per height. */
export function PageSkeletonBlocks({ label = 'Loading', heights = [120, 120, 120] }) {
  return (
    <div role="status" aria-label={label} aria-busy="true">
      {heights.map((height, i) => <div key={i} className="shimmer-block" style={{ height, marginBottom: 16 }} />)}
    </div>
  );
}
