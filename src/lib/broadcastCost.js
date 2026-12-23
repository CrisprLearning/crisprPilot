import { formatMoney } from './money.js';

// The approximate cost of a Messenger broadcast, shown before it is sent.
// The rates are the console's own estimate, in paise per message: the API
// stores no channel prices. Change them here when a provider's price changes.
export const CHANNEL_COST_PAISE = { Email: 1.5, 'App Push': 0, SMS: 18, WhatsApp: 90 };

/**
 * Paise for `count` students on these channels (the labels above).
 * `notifyParents` adds a WhatsApp copy to each student's parent, on top of
 * what the student gets (crispr-api CampaignDispatcherJob).
 */
export function broadcastCostPaise(count, channels, notifyParents) {
  const each = channels.reduce((sum, channel) => sum + (CHANNEL_COST_PAISE[channel] || 0), 0)
    + (notifyParents ? CHANNEL_COST_PAISE.WhatsApp : 0);
  return Math.round((Number(count) || 0) * each);
}

export function formatBroadcastCost(count, channels, notifyParents) {
  return formatMoney(broadcastCostPaise(count, channels, notifyParents), { currency: 'INR' });
}
