// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { apiError } from '../apiError.js';

const axiosError = (props) => Object.assign(new Error(props.message || 'Request failed'), { isAxiosError: true, ...props });

test('an API error body is read as is', () => {
  const err = axiosError({
    message: 'Request failed with status code 422',
    response: { status: 422, data: { success: false, error: { code: 'VALIDATION_ERROR', message: 'Check the form.', fields: { name: ['Required'] } }, retryAfterSeconds: 5 } },
  });
  assert.deepEqual(apiError(err), {
    status: 422, code: 'validation_error', message: 'Check the form.', fields: { name: ['Required'] }, extra: { retryAfterSeconds: 5 },
  });
});

test('a plain Error thrown by a screen keeps its own message', () => {
  const parsed = apiError(new Error('This course has no catalog item, so it cannot be sold.'));
  assert.equal(parsed.code, 'error');
  assert.equal(parsed.status, 0);
  assert.equal(parsed.message, 'This course has no catalog item, so it cannot be sold.');
  assert.equal(apiError('Pick a batch first.').message, 'Pick a batch first.');
  assert.equal(apiError(null, 'Could not save.').message, 'Could not save.');
});

test('a request that got no answer is a network error, a timeout or a cancellation', () => {
  assert.equal(apiError(axiosError({ code: 'ERR_NETWORK', message: 'Network Error' })).code, 'network_error');
  assert.match(apiError(axiosError({ code: 'ERR_NETWORK' })).message, /^Network error/);
  assert.equal(apiError(axiosError({ code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' })).code, 'timeout');
  assert.equal(apiError(Object.assign(new Error('canceled'), { name: 'CanceledError', code: 'ERR_CANCELED' })).code, 'canceled');
});

test('a non-API response falls back to its text, never axios wording', () => {
  assert.equal(apiError(axiosError({ message: 'Request failed with status code 502', response: { status: 502, data: '<html>Bad gateway</html>' } }), 'Could not load.').message, 'Could not load.');
  assert.equal(apiError(axiosError({ response: { status: 500, data: { message: 'Server Error' } } })).message, 'Server Error');
  assert.equal(apiError(axiosError({ response: { status: 500, data: { message: 'x' } } })).code, 'error');
});

test('an error the interceptor already parsed is returned unchanged', () => {
  const parsed = { status: 409, code: 'conflict', message: 'Already taken.', fields: null, extra: {} };
  assert.equal(apiError({ apiError: parsed }), parsed);
});
