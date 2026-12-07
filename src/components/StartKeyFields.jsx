import React from 'react';
import Icon from './Icon';
import { isStartKey, randomStartKey } from '../lib/quizApi';

// Exam Start Keys of a quiz limited to batches: one optional 6 digit code per
// batch. `batches` is [{ id, name }], `value` is { [batchId]: code } and
// `onChange` receives the next such object. Batches may share a code.
export default function StartKeyFields({ batches, value, onChange, disabled = false }) {
  const set = (batchId, key) => onChange({ ...value, [batchId]: key });
  const firstKey = batches.map((b) => value[b.id] || '').find(isStartKey);

  function sameForAll() {
    const key = firstKey || randomStartKey();
    onChange(Object.fromEntries(batches.map((b) => [b.id, key])));
  }

  return (
    <div className="start-key-fields">
      {batches.length > 1 ? (
        <div className="start-key-toolbar">
          <button type="button" className="start-key-link" onClick={sameForAll} disabled={disabled}>
            <Icon className="ti ti-layers" /> {firstKey ? `Use ${firstKey} for all batches` : 'Generate one key for all batches'}
          </button>
          <button type="button" className="start-key-link" onClick={() => onChange({})} disabled={disabled}>
            <Icon className="ti ti-close" /> Clear all
          </button>
        </div>
      ) : null}
      {batches.map((batch) => {
        const key = value[batch.id] || '';
        const invalid = key !== '' && !isStartKey(key);
        return (
          <div className="start-key-row" key={batch.id}>
            <span className="start-key-batch" title={batch.name}>{batch.name}</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              className={`start-key-input ${invalid ? 'is-invalid' : ''}`}
              placeholder="No key"
              aria-label={`Exam start key for ${batch.name}`}
              value={key}
              disabled={disabled}
              onChange={(event) => set(batch.id, event.target.value.replace(/\D/g, '').slice(0, 6))}
            />
            <button type="button" className="start-key-btn" onClick={() => set(batch.id, randomStartKey())} disabled={disabled}>
              <Icon className="ti ti-reload" /> Generate
            </button>
            <span className="start-key-hint">
              {invalid ? 'Must be 6 digits' : key ? 'Students of this batch enter this key to start' : 'Starts without a key'}
            </span>
          </div>
        );
      })}
    </div>
  );
}
