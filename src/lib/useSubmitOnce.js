import { useCallback, useRef } from 'react';
import { newIdempotencyKey } from './api';

// One submit at a time, and one Idempotency-Key per open form.
//
//   const submitOnce = useSubmitOnce();
//   function submit(event) {
//     event.preventDefault();
//     submitOnce(save);
//   }
//   async function save(idempotencyKey) {
//     try {
//       onSaved(await recordPayment(id, body, { idempotencyKey }));
//     } catch (err) {
//       showTheError(err);
//       throw err;            // so the key is kept or renewed as it should be
//     }
//   }
//
// `send` deals with its own failure (the form shows it) and rethrows it only
// to tell this hook what happened; the hook does not pass it on, so calling
// `submitOnce(save)` never leaves a rejected promise behind.
//
// - The guard is a ref, not state: two clicks delivered in the same tick both
//   read React state before it has changed, but only the first passes a ref.
//   A call made while one is in flight resolves to `undefined` and runs nothing.
// - The key stays the same until the server has ANSWERED: a retry after the
//   connection dropped (or a 5xx) sends the same key, so a write that did go
//   through is answered from the first response instead of being made twice.
//   Once there is an answer (a success, or a refusal such as a validation
//   error) the key is renewed, because what is sent next is a new request.
export function isUnanswered(err) {
  const status = err?.response?.status ?? 0;
  // No response at all, a server fault, or "the first is still in progress".
  return status === 0 || status >= 500 || err?.apiError?.code === 'idempotency_in_progress';
}

export default function useSubmitOnce() {
  const busy = useRef(false);
  const key = useRef(null);

  return useCallback(async (send) => {
    if (busy.current) return undefined;
    busy.current = true;
    if (!key.current) key.current = newIdempotencyKey();
    try {
      const result = await send(key.current);
      key.current = null;
      return result;
    } catch (err) {
      if (!isUnanswered(err)) key.current = null;
      return undefined;
    } finally {
      busy.current = false;
    }
  }, []);
}
