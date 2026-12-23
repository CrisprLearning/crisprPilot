import React from 'react';
import { ICON_MAP, receiptIcon } from '../lib/iconMap';
import { instituteCurrency } from '../lib/localisation';
import { useSettings } from '../lib/settingsStore';

// Drop-in replacement for `<i className="fa fa-x" />` / `<i className="ti ti-x" />`.
// Every class stays on the wrapping <i>, so existing CSS (sizes, colours,
// fa-spin, page selectors like `.foo .ti-close`) still applies; the matching
// Lucide icon is drawn inside it at 1em in the current text colour.
export default function Icon({ className = '', ...rest }) {
  const classes = String(className || '');
  const name = classes.split(/\s+/).find((c) => ICON_MAP[c]);

  // Unknown name: fall back to the old font glyph rather than render nothing.
  if (!name) return <i className={classes} {...rest} />;

  const { icon, fill, byCurrency } = ICON_MAP[name];
  const Glyph = byCurrency ? CurrencyReceipt : icon;
  return (
    <i className={`${classes} lucide-i`} {...rest}>
      <Glyph size="1em" fill={fill ? 'currentColor' : 'none'} aria-hidden="true" focusable="false" />
    </i>
  );
}

// The receipt with the symbol of the institute's currency (Settings →
// Localisation); redrawn when that is changed.
function CurrencyReceipt(props) {
  useSettings();
  const Glyph = receiptIcon(instituteCurrency());
  return <Glyph {...props} />;
}
