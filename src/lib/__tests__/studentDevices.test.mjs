import test from 'node:test';
import assert from 'node:assert/strict';
import { describeDevice } from '../studentDevices.js';

const CHROME_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

test('describes a phone from everything its app sends', () => {
  assert.deepEqual(
    describeDevice({ platform: 'ios', name: 'iPhone 14 Pro', model: 'iPhone15,2', osVersion: 'iOS 18.1', appVersion: '2.1.0', appBuild: '45' }),
    { title: 'iPhone 14 Pro', icon: 'ti-mobile', details: ['iPhone15,2', 'iOS 18.1', 'App 2.1.0 (build 45)'] },
  );
  // The model is already in an Android name, so it is not said twice.
  assert.deepEqual(
    describeDevice({ platform: 'android', name: 'samsung SM-E055F', model: 'SM-E055F', osVersion: 'Android 16', appVersion: '0.1.1', appBuild: null }),
    { title: 'Samsung SM-E055F', icon: 'ti-mobile', details: ['Android 16', 'App 0.1.1'] },
  );
});

test('says what it can about a device an older app left bare', () => {
  assert.deepEqual(describeDevice({ platform: 'android', name: null, osVersion: '16', appVersion: '1.1' }), { title: 'Android device', icon: 'ti-mobile', details: ['Android 16', 'App 1.1'] });
  assert.deepEqual(describeDevice({ platform: 'ios', name: null }), { title: 'iOS device', icon: 'ti-mobile', details: ['iOS'] });
  assert.deepEqual(describeDevice({}), { title: 'Unnamed device', icon: 'ti-mobile', details: [] });
});

test('names a browser and its system instead of showing the user agent', () => {
  assert.deepEqual(describeDevice({ platform: 'web', name: 'chrome', osVersion: CHROME_MAC, appVersion: '0.1.1' }), { title: 'Chrome on Mac', icon: 'ti-world', details: ['Web browser', 'Chrome 158', 'App 0.1.1'] });
  assert.equal(describeDevice({ platform: 'web', osVersion: `${CHROME_MAC} Edg/158.0.0.0` }).title, 'Edge on Mac');
  assert.equal(describeDevice({ platform: 'web', osVersion: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' }).title, 'Safari on iPhone');
  assert.deepEqual(describeDevice({ platform: 'web', name: null, osVersion: null }), { title: 'Web browser', icon: 'ti-world', details: ['Web browser'] });
});
