import { api } from './api';

// The splash-screen metadata the mobile app reads on startup. The curated
// blocks (sliders, login, versions) live in system_configs on the server.
//
//   GET /api/public/app/metadata   (public, no auth)
//   PUT /api/admin/app-metadata    (appSettings.edit) — replaces any of the
//       blocks, each sent whole; a block left out keeps what it has:
//         versions  { latest, minimumSupported, mandatoryUpdate }
//         login     { enablePinLogin, supportedCountries: [{ countryLabel, countryCode, defaultOTPMode, flag? }] }
//         sliders   [{ lineOne, lineTwo?, illustration }]
//       Sliders and countries are ordered as listed. → { data: { sliders, login, versions } }
//
// Both resolve to
// {
//   sliders:  [{ order, lineOne, lineTwo, illustration }],
//   login:    { enablePinLogin, supportedCountries: [{ order, countryLabel, countryCode, defaultOTPMode, flag }] },
//   versions: { latest, minimumSupported, mandatoryUpdate },
// }
function normalize(data) {
  return {
    sliders: Array.isArray(data?.sliders) ? data.sliders : [],
    login: {
      enablePinLogin: data?.login?.enablePinLogin ?? null,
      supportedCountries: Array.isArray(data?.login?.supportedCountries) ? data.login.supportedCountries : [],
    },
    versions: {
      latest: data?.versions?.latest || '',
      minimumSupported: data?.versions?.minimumSupported || '',
      mandatoryUpdate: data?.versions?.mandatoryUpdate ?? null,
    },
  };
}

export async function getAppMetadata() {
  const { data } = await api.get('/public/app/metadata');
  return normalize(data);
}

// `blocks` holds any of { versions, login, sliders }.
export async function saveAppMetadata(blocks) {
  const { data } = await api.put('/admin/app-metadata', blocks);
  return normalize(data?.data);
}
