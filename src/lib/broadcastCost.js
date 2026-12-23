import { formatMoney } from './money.js';

// The approximate cost of a Messenger broadcast, shown before it is sent.
// The rates are the console's own estimate, in paise per message: the API
// stores no channel prices. Change them here when a provider's price changes.
export const CHANNEL_COST_PAISE = { Email: 1.5, 'App Push': 0, SMS: 18, WhatsApp: 90 };

/**
 * Paise for `count` students on these channels (the labels above). With
 * `notifyParents` the WhatsApp message goes to the parent instead of the
 * student (crispr-api CampaignDispatcherJob), so it is one WhatsApp message a
 * student whether or not the WhatsApp channel is also ticked.
 */
export function broadcastCostPaise(count, channels, notifyParents) {
  const used = new Set(channels);
  if (notifyParents) used.add('WhatsApp');
  const each = [...used].reduce((sum, channel) => sum + (CHANNEL_COST_PAISE[channel] || 0), 0);
  return Math.round((Number(count) || 0) * each);
}

export function formatBroadcastCost(count, channels, notifyParents) {
  return formatMoney(broadcastCostPaise(count, channels, notifyParents), { currency: 'INR' });
}
