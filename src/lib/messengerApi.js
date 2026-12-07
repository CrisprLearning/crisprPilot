import { api } from './api';

// Messenger calls that sit beside notificationsApi.js (campaign CRUD).

const BASE = '/admin/messenger';

// GET /admin/messenger/personalization-fields → { data: [{ key, label, type }] }
// The candidate fields a {{placeholder}} may be mapped to.
export async function listPersonalizationFields() {
  const { data } = await api.get(`${BASE}/personalization-fields`);
  return Array.isArray(data?.data) ? data.data : [];
}

// POST /admin/messenger/campaigns/preview, same body as creating a campaign.
// Sends and stores nothing. → { audience, sample: { userId, name,
// personalised, subject, message } }: the number of students the audience
// holds (each once) and the message as one of them would get it (stand-in
// values when the audience has no one).
export async function previewCampaign(payload) {
  const { data } = await api.post(`${BASE}/campaigns/preview`, payload);
  return data?.data || { audience: 0, sample: null };
}

// Every recipient row of a campaign, across pages.
// GET /admin/messenger/campaigns/{uuid}/recipients → Laravel paginated
// resource: { data: [recipient], meta: { current_page, last_page, total } }.
export async function listAllCampaignRecipients(uuid) {
  const rows = [];
  let page = 1;
  let lastPage = 1;
  do {
    const { data } = await api.get(`${BASE}/campaigns/${uuid}/recipients`, {
      params: { page, per_page: 200 },
    });
    rows.push(...(Array.isArray(data?.data) ? data.data : []));
    lastPage = Number(data?.meta?.last_page) || 1;
    page += 1;
  } while (page <= lastPage && page <= 500);
  return rows;
}

// The ids of the students actively mapped to the given batches.
// GET /admin/enrollment/list-candidates-in-batches?batchIds=1,2 →
// { status, meta: { total }, data: [{ id, batchId, batchMappingStatus, ... }] }.
// The campaign audience filter has no batch key, so a batch audience is sent
// as explicit user ids.
export async function listBatchMemberIds(batchIds) {
  const size = 500;
  const ids = new Set();
  let page = 1;
  for (;;) {
    const { data } = await api.get('/admin/enrollment/list-candidates-in-batches', {
      params: { batchIds: batchIds.join(','), page, size },
    });
    const rows = Array.isArray(data?.data) ? data.data : [];
    rows.forEach((r) => {
      if (r.batchMappingStatus === 1 || r.batchMappingStatus == null) ids.add(Number(r.id));
    });
    if (rows.length < size || page >= 200) break;
    page += 1;
  }
  return Array.from(ids);
}
