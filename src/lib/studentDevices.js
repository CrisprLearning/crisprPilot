// Plain words for the devices a student signed in on (GET candidate/{id}/app-settings `devices`).
// The app sends what the phone reports: on the web that is a browser's code name and its whole
// user agent, on Android a lower-case maker, and older apps leave parts out.

const PLATFORMS = { android: 'Android', ios: 'iOS', web: 'Web browser' };

// Order matters: Edge, Opera and Samsung Internet also say Chrome, and Chrome also says Safari.
const BROWSERS = [
  ['Edge', /Edg(?:e|A|iOS)?\/(\d+)/], ['Opera', /OPR\/(\d+)/], ['Samsung Internet', /SamsungBrowser\/(\d+)/],
  ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/], ['Chrome', /(?:Chrome|CriOS)\/(\d+)/], ['Safari', /Version\/(\d+).*Safari/],
];
const SYSTEMS = [
  ['Android', /Android/], ['iPhone', /iPhone/], ['iPad', /iPad/], ['Windows', /Windows/], ['Mac', /Macintosh/], ['ChromeOS', /CrOS/], ['Linux', /Linux/],
];

const text = (value) => String(value ?? '').trim();
const upperFirst = (value) => value.charAt(0).toUpperCase() + value.slice(1);

// → { title, icon, details: [string] }: what to call the device, and what is known about it.
export function describeDevice(device) {
  const platform = text(device?.platform).toLowerCase();
  const platformName = PLATFORMS[platform] || upperFirst(platform);
  const name = text(device?.name);
  const model = text(device?.model);
  const os = text(device?.osVersion);
  const version = text(device?.appVersion);
  const build = text(device?.appBuild);
  const app = version ? `App ${version}${build ? ` (build ${build})` : ''}` : '';

  if (platform === 'web') {
    const browser = BROWSERS.find(([, pattern]) => pattern.test(os));
    const system = SYSTEMS.find(([, pattern]) => pattern.test(os));
    const browserName = browser?.[0] || upperFirst(name) || 'Web browser';
    return {
      title: system ? `${browserName} on ${system[0]}` : browserName,
      icon: 'ti-world',
      details: [platformName, browser ? `${browser[0]} ${os.match(browser[1])[1]}` : '', app].filter(Boolean),
    };
  }

  return {
    // Android makers come in lower case ("samsung"); "iPhone" must stay as it is.
    title: (platform === 'android' ? upperFirst(name) : name) || model || (platformName ? `${platformName} device` : 'Unnamed device'),
    icon: 'ti-mobile',
    details: [
      name && model && !name.includes(model) ? model : '',
      /^\d/.test(os) ? `${platformName} ${os}`.trim() : os || platformName,
      app,
    ].filter(Boolean),
  };
}
