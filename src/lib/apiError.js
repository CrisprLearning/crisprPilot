// Every API error has one shape and a real HTTP status (2xx is always a
// success; see crispr-api docs/API_ERRORS.md):
//   HTTP <status> { success: false, error: { code, message, fields? }, ...extra }
// `code` is lower_snake_case and stable, `message` is safe to show, `fields`
// maps a field name to its messages, and a few errors add top-level keys
// (retryAfterSeconds, conflicts, …) that land in `extra`.
//
// apiError(err) reads a rejected call into { status, code, message, fields,
// extra }. It takes:
//   - an axios error with a response: the body above, or whatever a proxy or
//     CDN in front of the API answered;
//   - an axios error without one: the request never got an answer (offline,
//     DNS, CORS, a timeout) or was cancelled;
//   - anything else a screen throws on the way (a plain Error such as "This
//     course has no catalog item"): its own message, not "Network error".
// No imports, so node --test can load it (src/lib/__tests__/apiError.test.mjs).

const NETWORK_MESSAGE = 'Network error. Check your connection and try again.';
const OFFLINE_MESSAGE = 'You are offline. Check your connection and try again.';
const TIMEOUT_MESSAGE = 'The server took too long to answer. Please try again.';
const CANCELED_MESSAGE = 'The request was cancelled.';

function isCanceled(err) {
  return err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.__CANCEL__ === true;
}

/** Did the request never reach the server? Many can fail at once this way. */
export function isConnectionMessage(message) {
  return message === NETWORK_MESSAGE || message === OFFLINE_MESSAGE;
}

export function apiError(err, fallback = 'Something went wrong. Please try again.') {
  if (err?.apiError) return err.apiError;
  const response = err?.response;
  const status = response?.status ?? 0;
  const body = response?.data;
  const env = body && typeof body.error === 'object' && body.error !== null ? body.error : null;
  if (env) {
    const { success: _s, error: _e, ...extra } = body;
    return {
      status,
      code: String(env.code || 'error').toLowerCase(),
      message: env.message || fallback,
      fields: env.fields || null,
      extra,
    };
  }

  if (!response) {
    if (isCanceled(err)) {
      return { status: 0, code: 'canceled', message: CANCELED_MESSAGE, fields: null, extra: {} };
    }
    if (err?.isAxiosError) {
      const timedOut = err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT';
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      return {
        status: 0,
        code: timedOut ? 'timeout' : 'network_error',
        message: offline ? OFFLINE_MESSAGE : timedOut ? TIMEOUT_MESSAGE : NETWORK_MESSAGE,
        fields: null,
        extra: {},
      };
    }
    // Not a request failure at all: an error thrown by the screen's own code.
    const own = typeof err === 'string' ? err : err?.message;
    return { status: 0, code: 'error', message: own || fallback, fields: null, extra: {} };
  }

  // A response that is not an API error body: something in front of the API
  // (proxy, CDN) or an older endpoint.
  const message = typeof body?.message === 'string' ? body.message
    : typeof body?.error === 'string' ? body.error
      : (err?.message && !/^Request failed with status code/.test(err.message) ? err.message : fallback);
  return { status, code: 'error', message, fields: null, extra: {} };
}
