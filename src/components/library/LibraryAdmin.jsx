import React, { useEffect, useMemo, useState } from 'react';
import Icon from '../Icon';
import Select from '../Select';
import MultiSelectDropdown from '../MultiSelectDropdown';
import { DEFAULT_RULES, createCategory, createLibrary, libraryError, updateCategory, updateLibrary } from '../../lib/libraryApi';
import { ActivePill, EmptyState, Field, KebabCell, Modal, Th, plural, rulesLabel, useKebab, useSort } from './libraryUi';

// Admin side of the Library screen: the libraries with their lending rules
// and assigned batches, and the categories titles are filed under.

const EMPTY_LIBRARY = { name: '', locationId: '', status: 'active', batchIds: [], ...DEFAULT_RULES };

export function LibraryFormModal({ open, onClose, library, libraries, locations, batches, onSaved, showToast }) {
  const [form, setForm] = useState(EMPTY_LIBRARY);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const isEdit = Boolean(library?.id);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(library
      ? { ...EMPTY_LIBRARY, ...library, locationId: String(library.locationId || ''), batchIds: library.batches.map((b) => b.id) }
      : EMPTY_LIBRARY);
  }, [open, library]);

  // A batch uses one library: batches of the other libraries are not offered.
  const batchNames = useMemo(() => {
    const names = new Map(batches.map((b) => [b.id, b.name]));
    (library?.batches || []).forEach((b) => names.set(b.id, b.name));
    return names;
  }, [batches, library]);
  const batchOptions = useMemo(() => {
    const taken = new Set(libraries.filter((l) => l.id !== library?.id).flatMap((l) => l.batches.map((b) => b.id)));
    return [...batchNames.keys()].filter((id) => !taken.has(id));
  }, [batchNames, libraries, library]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    const found = {};
    if (!form.name.trim()) found.name = 'Give the library a name.';
    if (!form.locationId) found.locationId = 'Choose the location this library is at.';
    ['maxBooks', 'maxDays'].forEach((k) => { if (!(Number(form[k]) >= 1)) found[k] = 'Enter 1 or more.'; });
    if (form.extensionAllowed) ['extensionDays', 'maxExtensions'].forEach((k) => { if (!(Number(form[k]) >= 1)) found[k] = 'Enter 1 or more.'; });
    setErrors(found);
    if (Object.keys(found).length) return;

    const body = {
      name: form.name.trim(), locationId: Number(form.locationId), status: form.status, batchIds: form.batchIds,
      maxBooks: Number(form.maxBooks), maxDays: Number(form.maxDays), extensionAllowed: Boolean(form.extensionAllowed),
      blockWhenOverdue: Boolean(form.blockWhenOverdue),
      ...(form.extensionAllowed ? { extensionDays: Number(form.extensionDays), maxExtensions: Number(form.maxExtensions) } : {}),
    };
    setBusy(true);
    try {
      const saved = isEdit ? await updateLibrary(library.id, body) : await createLibrary(body);
      showToast('success', isEdit ? 'Library updated' : 'Library created', `${saved.name}: ${rulesLabel(saved)}.`);
      onSaved?.(saved);
      onClose();
    } catch (err) {
      const info = libraryError(err);
      if (info.fields) setErrors(info.fields);
      showToast('error', isEdit ? 'Could not save' : 'Could not create', info.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit Library' : 'Create Library'}
      icon={isEdit ? 'ti-pencil' : 'ti-plus'}
      size="legacy-large"
      drawer=""
      busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lib-library-form" className="legacy-btn legacy-btn-success" disabled={busy}>{busy ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Library'}</button>
        </>
      )}
    >
      <form id="lib-library-form" className="form-modal" onSubmit={submit} noValidate>
        <div className="asset-form-section">
          <div className="asset-form-section-title"><Icon className="ti ti-home" /> Library</div>
          <div className="asset-form-grid">
            <Field label="Library name" required full error={errors.name} hint="e.g. Library 1, Calicut Main Library">
              <input className="float-control" placeholder=" " value={form.name} onChange={set('name')} autoFocus maxLength={120} />
            </Field>
            <Field label="Branch / physical location" required error={errors.locationId} hint="A location can have more than one library.">
              <Select className="float-control" value={form.locationId} onChange={set('locationId')}>
                <option value="">Select location…</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </Select>
            </Field>
            <Field label="Status" hint="Books cannot be issued from an inactive library.">
              <Select className="float-control" value={form.status} onChange={set('status')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </Field>
            <div className="field-cell full-span">
              <span className="lib-field-label">Assigned batches</span>
              <MultiSelectDropdown
                value={form.batchIds}
                onChange={(batchIds) => setForm((f) => ({ ...f, batchIds }))}
                options={batchOptions}
                getLabel={(id) => batchNames.get(id) || `Batch ${id}`}
                allLabel="No batches assigned"
                plural="batches"
                searchPlaceholder="Search batches…"
                panelZIndex={5000}
                panelMinWidth={320}
              />
              {errors.batchIds
                ? <span className="field-error">{errors.batchIds}</span>
                : <span className="field-hint">Only students of these batches can borrow from this library. A batch uses one library, so batches of other libraries are not listed.</span>}
            </div>
          </div>
        </div>

        <div className="asset-form-section">
          <div className="asset-form-section-title"><Icon className="ti ti-settings" /> Lending rules</div>
          <div className="asset-form-grid">
            <Field label="Max books per student" required error={errors.maxBooks} hint="Held at one time.">
              <input type="number" min="1" max="50" className="float-control" placeholder=" " value={form.maxBooks} onChange={set('maxBooks')} />
            </Field>
            <Field label="Max days a book can be kept" required error={errors.maxDays} hint="The due date is the issue date plus this.">
              <input type="number" min="1" max="365" className="float-control" placeholder=" " value={form.maxDays} onChange={set('maxDays')} />
            </Field>
            <Field label="Extension allowed?">
              <Select className="float-control" value={form.extensionAllowed ? 'yes' : 'no'} onChange={(e) => setForm((f) => ({ ...f, extensionAllowed: e.target.value === 'yes' }))}>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </Select>
            </Field>
            <Field label="Refuse a new book while one is overdue?">
              <Select className="float-control" value={form.blockWhenOverdue ? 'yes' : 'no'} onChange={(e) => setForm((f) => ({ ...f, blockWhenOverdue: e.target.value === 'yes' }))}>
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </Select>
            </Field>
            {form.extensionAllowed && (
              <>
                <Field label="Days per extension" required error={errors.extensionDays}>
                  <input type="number" min="1" max="365" className="float-control" placeholder=" " value={form.extensionDays} onChange={set('extensionDays')} />
                </Field>
                <Field label="Max extensions per loan" required error={errors.maxExtensions}>
                  <input type="number" min="1" max="20" className="float-control" placeholder=" " value={form.maxExtensions} onChange={set('maxExtensions')} />
                </Field>
              </>
            )}
          </div>
          <p className="lib-sub" style={{ margin: '10px 0 0' }}>Overdue books are flagged and listed. Fines are not calculated.</p>
        </div>
      </form>
    </Modal>
  );
}

export function CategoriesModal({ open, onClose, categories, onChanged, showToast }) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(null); // { id, name }
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) { setName(''); setEditing(null); } }, [open]);

  async function run(action, title) {
    setBusy(true);
    try {
      await action();
      onChanged?.();
      return true;
    } catch (err) {
      showToast('error', title, libraryError(err).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e) {
    e.preventDefault();
    const value = name.trim();
    if (!value) return;
    if (await run(() => createCategory(value), 'Could not add category')) {
      showToast('success', 'Category added', `"${value}" can now be chosen for a title.`);
      setName('');
    }
  }

  async function rename(e) {
    e.preventDefault();
    const value = editing.name.trim();
    if (!value) return;
    if (await run(() => updateCategory(editing.id, { name: value }), 'Could not rename')) setEditing(null);
  }

  async function toggle(c) {
    const status = c.status === 'active' ? 'inactive' : 'active';
    if (await run(() => updateCategory(c.id, { status }), 'Could not update')) {
      showToast('success', status === 'active' ? 'Category activated' : 'Category deactivated', status === 'active'
        ? `"${c.name}" can be chosen again.`
        : `"${c.name}" is no longer offered for new titles. Titles already filed under it keep it.`);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Book Categories" icon="ti-tag" drawer="" busy={busy}
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Close</button>}
    >
      <form className="form-modal lib-cat-add" onSubmit={add}>
        <div className="float-field float-always" style={{ flex: 1 }}>
          <input className="float-control" placeholder="e.g. Question Banks" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="New category name" />
          <span className="float-label">New category</span>
        </div>
        <button type="submit" className="legacy-btn legacy-btn-success" disabled={busy || !name.trim()}><Icon className="ti ti-plus" /> Add</button>
      </form>

      <div className="lib-mini-wrap" style={{ marginTop: 14 }}>
        <table className="lib-mini-table">
          <thead><tr><th>Category</th><th>Titles</th><th>Status</th><th style={{ width: 190 }}></th></tr></thead>
          <tbody>
            {categories.map((c) => (
              <tr key={c.id}>
                <td>
                  {editing?.id === c.id ? (
                    <form onSubmit={rename} style={{ display: 'flex', gap: 6 }}>
                      <input className="lib-inline-input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus maxLength={60} aria-label="Category name" />
                      <button type="submit" className="lib-inline-btn primary" disabled={busy}>Save</button>
                      <button type="button" className="lib-inline-btn" onClick={() => setEditing(null)}>Cancel</button>
                    </form>
                  ) : <strong>{c.name}</strong>}
                </td>
                <td className="muted">{c.titles}</td>
                <td><ActivePill active={c.status === 'active'} /></td>
                <td>
                  {editing?.id !== c.id && (
                    <div className="lib-actions">
                      <button type="button" className="lib-inline-btn" onClick={() => setEditing({ id: c.id, name: c.name })} disabled={busy}><Icon className="ti ti-pencil" /> Rename</button>
                      <button type="button" className="lib-inline-btn" onClick={() => toggle(c)} disabled={busy}>{c.status === 'active' ? 'Deactivate' : 'Activate'}</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

// Libraries tab: one row per library with what it holds right now, its
// rules and its batches, and the categories underneath.
export function LibrariesTab({ libraries, categories, loading, canEdit, onAdd, onEdit, onOpen, onToggle }) {
  const kebab = useKebab();
  const sorter = useSort(libraries, {
    name: (l) => l.name, books: (l) => l.counts.copies, issued: (l) => l.counts.issued, overdue: (l) => l.counts.overdue, status: (l) => l.status,
  });

  return (
    <>
      {!loading && libraries.length === 0 ? (
        <EmptyState icon="ti-home" title="No Libraries Yet">
          <p>Create a library, assign its batches and set its lending rules. Titles are then added to it.</p>
          {canEdit && <button type="button" className="legacy-btn legacy-btn-default" onClick={onAdd}><Icon className="ti ti-plus" /> Create Library</button>}
        </EmptyState>
      ) : (
        <div className="students-table-container" ref={kebab.ref}>
          <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <Th sorter={sorter} sortKey="name">Library</Th>
                <Th>Assigned Batches</Th>
                <Th>Lending Rules</Th>
                <Th sorter={sorter} sortKey="books">Books</Th>
                <Th sorter={sorter} sortKey="issued">Issued</Th>
                <Th sorter={sorter} sortKey="overdue">Overdue</Th>
                <Th sorter={sorter} sortKey="status">Status</Th>
                <th className="actions-column">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && libraries.length === 0 ? Array.from({ length: 3 }, (_, i) => (
                <tr key={`sk-${i}`}>{Array.from({ length: 8 }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
              )) : sorter.sorted.map((l) => (
                <tr key={l.id} className={kebab.openId === l.id ? 'row-active-menu' : ''}>
                  <td>
                    <button type="button" className="lib-row-link" onClick={() => onOpen(l)}>{l.name}</button>
                    <div className="lib-sub"><Icon className="ti ti-location-pin" /> {l.locationName || 'No location'}</div>
                  </td>
                  <td style={{ maxWidth: 260 }}>
                    {l.batches.length === 0
                      ? <span className="lib-sub">No batches: nobody can borrow</span>
                      : <div className="lib-chips">{l.batches.map((b) => <span key={b.id} className={`lib-pill ${b.active ? 'muted' : 'warning'}`} title={b.active ? '' : 'This batch is not active'}>{b.name}</span>)}</div>}
                  </td>
                  <td>
                    {rulesLabel(l)}
                    {l.blockWhenOverdue && <div className="lib-sub">No new book while one is overdue</div>}
                  </td>
                  <td>
                    <strong>{l.counts.available}</strong> of {l.counts.copies} available
                    <div className="lib-sub">
                      {plural(l.counts.titles, 'title')}
                      {l.counts.damaged + l.counts.missed > 0 ? ` · ${l.counts.damaged} damaged · ${l.counts.missed} missed` : ''}
                    </div>
                  </td>
                  <td>{l.counts.issued}</td>
                  <td className={l.counts.overdue > 0 ? 'lib-red' : ''}>{l.counts.overdue}</td>
                  <td><ActivePill active={l.status === 'active'} /></td>
                  <KebabCell kebab={kebab} id={l.id} label={l.name} items={[
                    { icon: 'ti-eye', label: 'Open Library', onClick: () => onOpen(l) },
                    canEdit && { icon: 'ti-settings', label: 'Settings', onClick: () => onEdit(l) },
                    canEdit && (l.status === 'active'
                      ? { icon: 'ti-power-off', label: 'Deactivate', tone: 'danger', onClick: () => onToggle(l) }
                      : { icon: 'ti-reload', label: 'Activate', tone: 'enable', onClick: () => onToggle(l) }),
                  ]} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="lib-section-title">
        <Icon className="ti ti-tag" /> Categories <span className="lib-tab-count">{categories.filter((c) => c.status === 'active').length}</span>
      </div>
      <div className="lib-chips">
        {categories.map((c) => (
          <span key={c.id} className={`lib-pill ${c.status === 'active' ? 'info' : 'muted'}`} title={c.status === 'active' ? '' : 'Inactive'}>
            {c.name} · {c.titles}
          </span>
        ))}
      </div>
    </>
  );
}
