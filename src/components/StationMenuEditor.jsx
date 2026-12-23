import React, { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { confirmDialog } from './DialogHost';
import { apiError, apiFieldErrors } from '../lib/api';
import { currencySymbol, formatMoney, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import {
  MENU_ITEMS_MAX, MENU_NAME_MAX, MENU_PRICE_MIN,
  deleteMenuItem, listMenu, reorderMenu, saveMenuItem, setMenuItemActive,
} from '../lib/walletApi';
import './StationMenuEditor.css';

// Names to start a menu from, by station type; the admin types the price.
const SUGGESTIONS = {
  CAFE: ['Tea', 'Coffee', 'Snacks', 'Biscuit', 'Juice', 'Water bottle'],
  STATIONERY: ['Pen', 'Pencil', 'Eraser', 'Notebook', 'Record book'],
  OTHERS: ['Water bottle', 'Snacks'],
};

function priceProblem(input) {
  const problem = rupeesInputError(input, 'Price');
  if (problem) return problem;
  if (rupeesToPaise(input) < MENU_PRICE_MIN) return `Price is at least ${formatMoney(MENU_PRICE_MIN)}.`;
  return '';
}

// A vending station's menu: the few fixed-price items the staff app shows as
// big tiles. Each change is saved at once. Sits inside the station drawer's
// form, so Enter in its fields adds or saves here instead of submitting it.
export default function StationMenuEditor({ stationId, stationType, onChanged }) {
  const [items, setItems] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [draft, setDraft] = useState({ name: '', price: '' });
  const [draftErrors, setDraftErrors] = useState({});
  const [editing, setEditing] = useState(null); // { id, name, price, errors }
  const [busy, setBusy] = useState('');
  const [rowError, setRowError] = useState('');
  const busyRef = useRef(false);
  const nameRef = useRef(null);
  const priceRef = useRef(null);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      setItems(await listMenu(stationId));
    } catch (err) {
      setLoadError(apiError(err).message);
    }
  }, [stationId]);

  useEffect(() => { load(); }, [load]);

  async function run(key, task) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(key);
    setRowError('');
    try {
      await task();
      onChanged?.();
    } finally {
      busyRef.current = false;
      setBusy('');
    }
  }

  function onEnter(event, action) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    action();
  }

  function add() {
    const errors = {};
    const name = draft.name.trim().replace(/\s+/g, ' ');
    if (!name) errors.name = 'Type the item, e.g. Tea.';
    const problem = priceProblem(draft.price);
    if (problem) errors.price = problem;
    setDraftErrors(errors);
    if (Object.keys(errors).length) return;
    run('add', async () => {
      try {
        const saved = await saveMenuItem(stationId, { name, price: rupeesToPaise(draft.price) });
        setItems((list) => [...(list || []), saved]);
        setDraft({ name: '', price: '' });
        nameRef.current?.focus();
      } catch (err) {
        const fields = apiFieldErrors(err);
        if (Object.keys(fields).length) setDraftErrors(fields);
        else setDraftErrors({ name: apiError(err).message });
      }
    });
  }

  function startEdit(item) {
    setEditing({ id: item.id, name: item.name, price: paiseToRupeesInput(item.price), errors: {} });
  }

  function saveEdit() {
    const errors = {};
    const name = editing.name.trim().replace(/\s+/g, ' ');
    if (!name) errors.name = 'Type the item\'s name.';
    const problem = priceProblem(editing.price);
    if (problem) errors.price = problem;
    if (Object.keys(errors).length) {
      setEditing((e) => ({ ...e, errors }));
      return;
    }
    run(`edit-${editing.id}`, async () => {
      try {
        const saved = await saveMenuItem(stationId, { id: editing.id, name, price: rupeesToPaise(editing.price) });
        setItems((list) => list.map((it) => (it.id === saved.id ? saved : it)));
        setEditing(null);
      } catch (err) {
        const fields = apiFieldErrors(err);
        setEditing((e) => ({ ...e, errors: Object.keys(fields).length ? fields : { name: apiError(err).message } }));
      }
    });
  }

  function toggle(item) {
    run(`toggle-${item.id}`, async () => {
      try {
        const saved = await setMenuItemActive(item.id, !item.active);
        setItems((list) => list.map((it) => (it.id === saved.id ? saved : it)));
      } catch (err) {
        setRowError(apiError(err).message);
      }
    });
  }

  async function remove(item) {
    const ok = await confirmDialog({
      title: 'Remove item?',
      message: `${item.name} (${formatMoney(item.price)}) leaves this menu. Past sales keep it in their history.`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    run(`delete-${item.id}`, async () => {
      try {
        await deleteMenuItem(item.id);
        setItems((list) => list.filter((it) => it.id !== item.id));
      } catch (err) {
        setRowError(apiError(err).message);
      }
    });
  }

  function move(index, by) {
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(index + by, 0, moved);
    const previous = items;
    setItems(next);
    run(`move-${moved.id}`, async () => {
      try {
        setItems(await reorderMenu(stationId, next.map((it) => it.id)));
      } catch (err) {
        setItems(previous);
        setRowError(apiError(err).message);
      }
    });
  }

  if (loadError) {
    return (
      <div className="smenu-empty" role="alert">
        <Icon className="ti ti-alert" /> Could not load the menu. {loadError}
        <button type="button" className="smenu-link" onClick={load}>Retry</button>
      </div>
    );
  }
  if (items === null) return <div className="smenu-empty">Loading the menu…</div>;

  const taken = new Set(items.map((it) => it.name.toLowerCase()));
  const suggestions = (SUGGESTIONS[stationType] || SUGGESTIONS.OTHERS).filter((s) => !taken.has(s.toLowerCase()));
  const full = items.length >= MENU_ITEMS_MAX;

  return (
    <div className="smenu">
      {items.length === 0 ? (
        <p className="smenu-empty">No items yet. Add what this counter sells; staff tap them to make the bill.</p>
      ) : (
        <ol className="smenu-list">
          {items.map((item, index) => (
            <li key={item.id} className={`smenu-row ${item.active ? '' : 'is-off'}`}>
              {editing?.id === item.id ? (
                <div className="smenu-edit">
                  <div className="smenu-fields">
                    <label className="smenu-field grow">
                      <input
                        type="text"
                        aria-label="Item name"
                        maxLength={MENU_NAME_MAX}
                        value={editing.name}
                        autoFocus
                        className={editing.errors.name ? 'has-error' : ''}
                        onChange={(e) => setEditing((s) => ({ ...s, name: e.target.value, errors: { ...s.errors, name: undefined } }))}
                        onKeyDown={(e) => onEnter(e, saveEdit)}
                      />
                    </label>
                    <label className="smenu-field price">
                      <span>{currencySymbol()}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Price in ${currencySymbol()}`}
                        maxLength={8}
                        value={editing.price}
                        className={editing.errors.price ? 'has-error' : ''}
                        onChange={(e) => setEditing((s) => ({ ...s, price: e.target.value, errors: { ...s.errors, price: undefined } }))}
                        onKeyDown={(e) => onEnter(e, saveEdit)}
                      />
                    </label>
                    <button type="button" className="smenu-btn primary" onClick={saveEdit} disabled={!!busy}>Save</button>
                    <button type="button" className="smenu-btn" onClick={() => setEditing(null)} disabled={!!busy}>Cancel</button>
                  </div>
                  {editing.errors.name || editing.errors.price ? <span className="smenu-error">{editing.errors.name || editing.errors.price}</span> : null}
                </div>
              ) : (
                <>
                  <div className="smenu-order">
                    <button type="button" className="smenu-arrow" aria-label={`Move ${item.name} up`} disabled={index === 0 || !!busy} onClick={() => move(index, -1)}>
                      <Icon className="ti ti-angle-up" />
                    </button>
                    <button type="button" className="smenu-arrow" aria-label={`Move ${item.name} down`} disabled={index === items.length - 1 || !!busy} onClick={() => move(index, 1)}>
                      <Icon className="ti ti-angle-down" />
                    </button>
                  </div>
                  <button type="button" className="smenu-name" title="Edit" onClick={() => startEdit(item)}>
                    <strong>{item.name}</strong>
                    {!item.active ? <small>Not on sale</small> : null}
                  </button>
                  <span className="smenu-price">{formatMoney(item.price)}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.active}
                    aria-label={`${item.name} on sale`}
                    title={item.active ? 'On sale' : 'Not on sale'}
                    disabled={!!busy}
                    className={`loc-switch ${item.active ? 'on' : ''}`}
                    onClick={() => toggle(item)}
                  />
                  <button type="button" className="smenu-icon" aria-label={`Edit ${item.name}`} onClick={() => startEdit(item)} disabled={!!busy}>
                    <Icon className="ti ti-pencil" />
                  </button>
                  <button type="button" className="smenu-icon danger" aria-label={`Remove ${item.name}`} onClick={() => remove(item)} disabled={!!busy}>
                    <Icon className="ti ti-trash" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ol>
      )}
      {rowError ? <div className="smenu-error" role="alert">{rowError}</div> : null}

      {full ? (
        <p className="smenu-hint">This menu is full ({MENU_ITEMS_MAX} items). Remove one to add another.</p>
      ) : (
        <div className="smenu-add">
          <div className="smenu-fields">
            <label className="smenu-field grow">
              <input
                ref={nameRef}
                type="text"
                placeholder="Item, e.g. Tea"
                aria-label="New item name"
                maxLength={MENU_NAME_MAX}
                value={draft.name}
                className={draftErrors.name ? 'has-error' : ''}
                onChange={(e) => { setDraft((d) => ({ ...d, name: e.target.value })); setDraftErrors((x) => ({ ...x, name: undefined })); }}
                onKeyDown={(e) => onEnter(e, add)}
              />
            </label>
            <label className="smenu-field price">
              <span>{currencySymbol()}</span>
              <input
                ref={priceRef}
                type="text"
                inputMode="decimal"
                placeholder="Price"
                aria-label={`New item price in ${currencySymbol()}`}
                maxLength={8}
                value={draft.price}
                className={draftErrors.price ? 'has-error' : ''}
                onChange={(e) => { setDraft((d) => ({ ...d, price: e.target.value })); setDraftErrors((x) => ({ ...x, price: undefined })); }}
                onKeyDown={(e) => onEnter(e, add)}
              />
            </label>
            <button type="button" className="smenu-btn primary" onClick={add} disabled={busy === 'add'}>
              <Icon className="ti ti-plus" /> {busy === 'add' ? 'Adding…' : 'Add'}
            </button>
          </div>
          {draftErrors.name || draftErrors.price ? <span className="smenu-error">{draftErrors.name || draftErrors.price}</span> : null}
          {suggestions.length ? (
            <div className="smenu-suggest">
              <span>Quick add:</span>
              {suggestions.map((s) => (
                <button key={s} type="button" className="smenu-chip" onClick={() => { setDraft((d) => ({ ...d, name: s })); setDraftErrors({}); priceRef.current?.focus(); }}>
                  {s}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
