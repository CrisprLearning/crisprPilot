// How many emails, SMS and WhatsApp messages the product sent, and which
// modules they came from (crispr-api app/Modules/MessageUsage,
// GET /api/admin/message-usage). Super admins only.
//
// getMessageUsage({ from, to }) — both YYYY-MM-DD, at most 366 days; this
// month so far when neither is given:
//   { from, to,
//     trackedSince,                        // the first day anything was counted, or null
//     channels: [{ channel: 'email' | 'sms' | 'whatsapp',
//                  sent, failed,           // accepted / refused by the provider
//                  previousSent,           // the same number of days just before
//                  modules: [{ module, label, sent, failed, share }] }],   // share: % of the channel's sent
//     daily: [{ day, email, sms, whatsapp }] }   // only the days that had any
import { api } from './api';

export async function getMessageUsage({ from, to } = {}, { signal } = {}) {
  const { data } = await api.get('/admin/message-usage', { params: { from: from || undefined, to: to || undefined }, signal });
  return data?.data;
}
