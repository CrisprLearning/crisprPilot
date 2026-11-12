import { api } from './api';

// GET /api/public/app/metadata — the splash-screen metadata the mobile app
// reads on startup (public, no auth). The curated blocks live in
// system_configs on the server; there is no admin endpoint to change them yet,
// so the console shows them read-only.
//
// {
//   sliders:  [{ order, lineOne, lineTwo, illustration }],
//   login:    { enablePinLogin, supportedCountries: [{ order, countryLabel, countryCode, defaultOTPMode, flag }] },
//   versions: { latest, minimumSupported, mandatoryUpdate },
//   contentMetadata: { prepJourneys: [...] }
// }
export async function getAppMetadata() {
  const { data } = await api.get('/public/app/metadata');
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
