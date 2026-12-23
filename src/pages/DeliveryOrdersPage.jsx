import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import CourierFields, { courierFormErrors, courierFormOf, errorsAfterCourierEdit, willBook } from '../components/CourierFields';
import { dispatchPayload } from '../lib/couriers';
import { getCachedSettings, useSettings } from '../lib/settingsStore';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { fmtDay } from '../components/CommerceOrderPanels';
import { instituteToday } from '../lib/instituteTime';
import { formatPhone, telHref } from '../lib/phone';
import { apiError, apiFieldErrors } from '../lib/api';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  CALLBACK_COST_MAX, DELIVERY_FIELD_MAX, DELIVERY_NEXT, DELIVERY_STATUSES, NOTE_MAX, deliveryStatusMeta, getDeliverySummary, itemTypeLabel, listDeliveries, updateDelivery,
} from '../lib/ordersApi';
import './OrdersPage.css';
import './DeliveryOrdersPage.css';
import { currencySymbol, formatMoney, paiseToDecimal, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { useToast } from '../lib/toast';
import { confirmDialog } from '../components/DialogHost';

// The warehouse's list (crispr-api /api/admin/commerce/deliveries): the paid
// orders with books or materials on them, what to pack, where it goes and
// where it stands. One tab per step of the delivery pipeline
//   Received → Processing → Dispatched → Completed → Called Back → Returned (back in inventory)
//   (Cancelled from any stage before Completed)
// and one button per row for the step that comes next. An order only moves
// where the API says it can (`delivery.next`). Dispatching takes the goods
// out of inventory, so each line shows what is in stock; moving a called-back
// or cancelled order back to inventory puts them back. No amounts are shown
// or even fetched, except what a call back cost. Search, tabs and paging are
// done by the API.

const ALL = 'all';
const TABS = [...DELIVERY_STATUSES, ALL];
// Work still to do is shown oldest first, so the longest-waiting order is on top.
const OPEN_STATUSES = ['received', 'processing', 'despatched', 'called_back'];
const PAGE_SIZES = [20, 50, 100];

const EMPTY_TEXT = {
  received: 'No new orders are waiting. New paid orders for books and materials show up here.',
  processing: 'Nothing is being packed right now.',
  despatched: 'Nothing is on its way right now.',
  completed: 'No delivery has been completed yet.',
  called_back: 'No delivered order has been called back.',
  returned: 'Nothing has been moved back to inventory.',
  cancelled: 'No delivery has been cancelled.',
  all: 'No one has ordered books or materials yet.',
};

function addressLines(order) {
  const a = order.address || {};
  const name = a.name || order.customer.name || `Student #${order.customer.candidateId}`;
  const street = [a.address, a.locality].filter(Boolean).join(', ');
  const place = [a.city, a.state].filter(Boolean).join(', ');
  // The recipient's number with its code ("+91 9876543210"), else the student's.
  const phoneRow = a.mobile ? a : order.customer;
  return { name, street, place, pincode: a.pincode ? String(a.pincode) : '', mobile: formatPhone(phoneRow, 'mobile'), tel: telHref(phoneRow, 'mobile') };
}

// "today", "yesterday", "5 days ago" for a YYYY-MM-DD day, counted on the institute's calendar.
function daysAgo(day) {
  if (!day) return '';
  const diff = Math.round((Date.parse(`${instituteToday()}T00:00:00Z`) - Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`)) / 86400000);
  if (!Number.isFinite(diff) || diff < 0) return '';
  if (diff === 0) return 'today';
  return diff === 1 ? 'yesterday' : `${diff} days ago`;
}

export default function DeliveryOrdersPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const canDeliver = can(PERMS.ORDERS_DELIVER);
  const [searchParams] = useSearchParams();
  // "Open In Delivery Orders" on the Orders page lands here with ?order=<number>.
  const linkedOrder = (searchParams.get('order') || '').trim().slice(0, 80);

  const [tab, setTab] = useState(linkedOrder ? ALL : 'received');
  const [searchInput, setSearchInput] = useState(linkedOrder);
  const [searchQuery, setSearchQuery] = useState(linkedOrder);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);

  const [result, setResult] = useState(null); // { rows, total, lastPage }
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [counts, setCounts] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [savingId, setSavingId] = useState(null);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [despatchTarget, setDespatchTarget] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [callbackTarget, setCallbackTarget] = useState(null);
  const [returnTarget, setReturnTarget] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setCurrentPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const closeMenus = (event) => {
      if (listRef.current && !event.target.closest?.('.dlv-more')) setOpenMenuId(null);
    };
    document.addEventListener('click', closeMenus);
    return () => document.removeEventListener('click', closeMenus);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    listDeliveries({
      q: searchQuery,
      status: tab === ALL ? '' : tab,
      direction: OPEN_STATUSES.includes(tab) ? 'asc' : 'desc',
      page: currentPage,
      perPage: pageSize,
    }, { signal: controller.signal })
      .then((data) => {
        setResult(data);
        // The last page empties out as its orders are moved on.
        if (data.rows.length === 0 && data.total > 0 && currentPage > data.lastPage) setCurrentPage(data.lastPage);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoadError(apiError(error, 'Could not load the delivery orders.').message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [tab, searchQuery, currentPage, pageSize, reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    getDeliverySummary({ q: searchQuery }, { signal: controller.signal })
      .then(setCounts)
      .catch(() => {
        if (!controller.signal.aborted) setCounts(null);
      });
    return () => controller.abort();
  }, [searchQuery, reloadKey]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  function chooseTab(next) {
    setTab(next);
    setCurrentPage(1);
    setOpenMenuId(null);
  }

  // Moves one order to a status. Resolves true when it was saved.
  async function move(order, payload) {
    if (savingId) return false;
    setSavingId(order.id);
    setOpenMenuId(null);
    try {
      const updated = await updateDelivery(order.id, payload);
      const status = updated?.delivery?.status || payload.status;
      // Sent the status it already has, the order did not move: its details were corrected.
      const corrected = order.delivery.status === status;
      const detail = status === 'despatched'
        ? `Courier details updated: ${[updated?.delivery?.courier, updated?.delivery?.trackingNumber ? `tracking ${updated.delivery.trackingNumber}` : 'no tracking number'].filter(Boolean).join(', ')}.`
        : 'Call-back details updated.';
      // A dispatch that booked the consignment says the AWB the courier gave.
      const booked = !corrected && status === 'despatched' && payload.weightGrams !== undefined && updated?.delivery?.trackingNumber
        ? ` Booked with ${updated.delivery.courier}: AWB ${updated.delivery.trackingNumber}.` : '';
      showToast('success', `Order #${order.orderNumber}`, corrected ? detail : `Now ${deliveryStatusMeta(status).label}.${booked}`);
      reload();
      return true;
    } catch (error) {
      const failure = apiError(error, 'Could not update this order.');
      // Refunded, removed or moved by someone else meanwhile: the list is out of date.
      if (['nothing_to_deliver', 'order_not_found', 'invalid_delivery_move', 'delivery_changed'].includes(failure.code)) reload();
      // The dispatch and call-back forms show their own errors.
      if (payload.status === 'despatched' || payload.status === 'called_back') throw error;
      showToast('error', `Order #${order.orderNumber} Not Updated`, failure.message);
      return false;
    } finally {
      setSavingId(null);
    }
  }

  function start(order, status) {
    if (status === 'despatched') setDespatchTarget(order);
    else if (status === 'cancelled') setCancelTarget(order);
    else if (status === 'called_back') setCallbackTarget(order);
    else if (status === 'returned') setReturnTarget(order);
    else confirmMove(order, status);
    setOpenMenuId(null);
  }

  // A step with nothing more to fill in (Start Processing, Mark Completed)
  // still changes what the customer and the store see: ask first.
  async function confirmMove(order, status) {
    const meta = deliveryStatusMeta(status);
    const ok = await confirmDialog({
      title: meta.action || meta.label,
      message: `Move order #${order.orderNumber} to "${meta.label}"?`,
      confirmLabel: meta.action || 'Confirm',
      icon: meta.icon,
    });
    if (ok) move(order, { status });
  }

  async function copyAddress(order) {
    const a = addressLines(order);
    const text = [a.name, a.street, [a.place, a.pincode].filter(Boolean).join(' - '), a.mobile ? `Phone: ${a.mobile}` : ''].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast('success', 'Address Copied', `Order #${order.orderNumber}`);
    } catch {
      showToast('error', 'Could Not Copy', 'Select the address and copy it by hand.');
    }
  }

  const rows = result?.rows || [];
  const total = result?.total || 0;
  const totalPages = Math.max(1, result?.lastPage || 1);
  const firstLoad = isLoading && !result;
  const count = (key) => (counts ? (key === ALL ? counts.total : counts[key]) ?? 0 : null);
  const tabLabel = (key) => (key === ALL ? 'All' : deliveryStatusMeta(key).label);
  const emptyText = useMemo(() => (searchQuery ? `No ${tab === ALL ? '' : `${tabLabel(tab).toLowerCase()} `}order matches “${searchQuery}”.` : EMPTY_TEXT[tab]), [searchQuery, tab]);

  return (
    <section className="delivery-orders-page orders-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-truck" /></span>
          <div>
            <h2>Delivery Orders</h2>
            <p>Books and materials to pack and send. Work each order from Received to Completed; stock leaves inventory when an order is dispatched.</p>
          </div>
        </div>
      </div>

      <div className="dlv-tabs" role="tablist" aria-label="Delivery status">
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`stat-card dlv-tab is-${key} ${tab === key ? 'active' : ''}`}
            onClick={() => chooseTab(key)}
          >
            <span className="stat-icon"><Icon className={`ti ${key === ALL ? 'ti-layout-list' : deliveryStatusMeta(key).icon}`} /></span>
            <span className="stat-info">
              <span className="dlv-tab-count">{count(key) ?? '…'}</span>
              <span className="dlv-tab-label">{tabLabel(key)}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="filter-bar dlv-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search by order number, name, phone, or pincode..."
            value={searchInput}
            maxLength={80}
            onChange={(event) => setSearchInput(event.target.value)}
            aria-label="Search delivery orders"
          />
        </div>
      </div>

      {!isLoading && loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load The Delivery Orders</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {firstLoad ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading orders…</div> : null}

      {!loadError && !firstLoad && rows.length > 0 ? (
        <div className={`dlv-list ${isLoading ? 'co-table-refreshing' : ''}`} ref={listRef}>
          {rows.map((order) => {
            const status = order.delivery.status;
            const meta = deliveryStatusMeta(status);
            // Only the moves the pipeline allows from where the order stands.
            const allowed = Array.isArray(order.delivery.next) ? order.delivery.next : [];
            // Completed is where an order normally ends: a call back is the exception, so it is not the big button.
            const next = allowed.includes(DELIVERY_NEXT[status]) && DELIVERY_NEXT[status] !== 'called_back' ? DELIVERY_NEXT[status] : null;
            const address = addressLines(order);
            const saving = savingId === order.id;
            const others = allowed.filter((value) => value !== next);
            const editable = status === 'despatched' || status === 'called_back';
            const stockByCode = Object.fromEntries((order.stock || []).map((line) => [line.code, line]));
            // Stock matters until the goods have left: before the dispatch.
            const beforeDispatch = status === 'received' || status === 'processing';
            const age = daysAgo(order.orderDate);
            return (
              <article key={order.id} className={`dlv-card is-${status}`} aria-label={`Order ${order.orderNumber}`}>
                <div className="dlv-col dlv-order">
                  <div className="dlv-number">#{order.orderNumber}</div>
                  <div className="dlv-sub">{fmtDay(order.orderDate)}{age ? ` · ${age}` : ''}</div>
                  <span className={`dlv-status is-${status}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>
                </div>

                <div className="dlv-col dlv-items">
                  <h5>Pack {order.units} {order.units === 1 ? 'item' : 'items'}</h5>
                  <ul>
                    {order.items.map((item, index) => (
                      <li key={`${item.code || 'item'}-${index}`}>
                        <span className="dlv-qty">{item.quantity} ×</span>
                        <span>
                          {item.title}
                          <small>{[itemTypeLabel(item.type), item.code].filter(Boolean).join(' · ')}</small>
                          {beforeDispatch ? <StockNote line={stockByCode[item.code]} /> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="dlv-col dlv-ship">
                  <h5>Send to</h5>
                  <p className="dlv-name">{address.name}</p>
                  {address.street ? <p>{address.street}</p> : <p className="dlv-missing"><Icon className="ti ti-alert" /> No street address on this order. Call the buyer.</p>}
                  {address.place || address.pincode ? <p>{address.place}{address.pincode ? <strong className="dlv-pin"> {address.pincode}</strong> : null}</p> : null}
                  {address.mobile ? <p><Icon className="ti ti-mobile" /> <a href={address.tel}>{address.mobile}</a></p> : null}
                  <button type="button" className="opc-link" onClick={() => copyAddress(order)}><Icon className="ti ti-files" /> Copy address</button>
                </div>

                <div className="dlv-col dlv-action">
                  {order.delivery.courier || order.delivery.trackingNumber ? (
                    <p className="dlv-courier">
                      <Icon className="ti ti-truck" /> {order.delivery.courier || 'Courier not noted'}
                      {order.delivery.trackingNumber ? <span>Tracking: <strong>{order.delivery.trackingNumber}</strong></span> : null}
                    </p>
                  ) : null}
                  {order.delivery.callbackCost !== null || order.delivery.callbackNote ? (
                    <p className="dlv-callback">
                      Call-back cost: <strong>{order.delivery.callbackCost === null ? 'not noted' : formatMoney(order.delivery.callbackCost, { currency: order.delivery.currency || order.currency })}</strong>
                      {order.delivery.callbackNote ? <span>{order.delivery.callbackNote}</span> : null}
                    </p>
                  ) : null}
                  {canDeliver && next ? (
                    <button type="button" className={`dlv-next is-${next}`} onClick={() => start(order, next)} disabled={Boolean(savingId)}>
                      <Icon className={`ti ${saving ? 'ti-reload co-spin' : deliveryStatusMeta(next).icon}`} /> {saving ? 'Saving…' : deliveryStatusMeta(next).action}
                    </button>
                  ) : null}
                  {canDeliver && (others.length > 0 || editable) ? (
                    <div className="dlv-more">
                      <button type="button" className="opc-link" aria-haspopup="menu" aria-expanded={openMenuId === order.id} onClick={() => setOpenMenuId((current) => (current === order.id ? null : order.id))} disabled={Boolean(savingId)}>
                        Other actions <Icon className="ti ti-angle-down" />
                      </button>
                      {openMenuId === order.id ? (
                        <div className="dlv-menu" role="menu">
                          {status === 'despatched' ? (
                            <button type="button" role="menuitem" onClick={() => start(order, 'despatched')}><Icon className="ti ti-pencil" /> Edit courier details</button>
                          ) : null}
                          {status === 'called_back' ? (
                            <button type="button" role="menuitem" onClick={() => start(order, 'called_back')}><Icon className="ti ti-pencil" /> Edit call-back cost</button>
                          ) : null}
                          {others.map((value) => (
                            <button key={value} type="button" role="menuitem" className={value === 'cancelled' ? 'is-danger' : ''} onClick={() => start(order, value)}>
                              <Icon className={`ti ${deliveryStatusMeta(value).icon}`} /> {deliveryStatusMeta(value).action}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}

          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {(currentPage - 1) * pageSize + 1} to {Math.min((currentPage - 1) * pageSize + rows.length, total)} of {total} orders</span>
              <Select className="page-size-select" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }} aria-label="Orders per page">
                {PAGE_SIZES.map((size) => <option key={size} value={size}>Show {size}</option>)}
              </Select>
            </div>
            {totalPages > 1 ? (
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((current) => Math.max(1, current - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                <span className="dlv-page">Page {currentPage} of {totalPages}</span>
                <button type="button" className="pagination-btn" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((current) => Math.min(totalPages, current + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {!isLoading && !loadError && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className={`ti ${tab === ALL ? 'ti-truck' : deliveryStatusMeta(tab).icon}`} />
          <h4>{searchQuery ? 'No Orders Found' : 'All Clear'}</h4>
          <p>{emptyText} {searchQuery ? <button type="button" onClick={() => setSearchInput('')}>Clear the search</button> : null}</p>
        </div>
      ) : null}

      {despatchTarget ? (
        <DespatchModal
          order={despatchTarget}
          onClose={() => setDespatchTarget(null)}
          onSave={async (details) => {
            if (await move(despatchTarget, { status: 'despatched', ...details })) setDespatchTarget(null);
          }}
        />
      ) : null}

      {callbackTarget ? (
        <CallBackModal
          order={callbackTarget}
          onClose={() => setCallbackTarget(null)}
          onSave={async (details) => {
            if (await move(callbackTarget, { status: 'called_back', ...details })) setCallbackTarget(null);
          }}
        />
      ) : null}

      {returnTarget ? (
        <ReturnModal
          order={returnTarget}
          saving={savingId === returnTarget.id}
          onClose={() => setReturnTarget(null)}
          onConfirm={async () => {
            await move(returnTarget, { status: 'returned' });
            setReturnTarget(null);
          }}
        />
      ) : null}

      {cancelTarget ? (
        <CancelModal
          order={cancelTarget}
          saving={savingId === cancelTarget.id}
          onClose={() => setCancelTarget(null)}
          onConfirm={async () => {
            await move(cancelTarget, { status: 'cancelled' });
            setCancelTarget(null);
          }}
        />
      ) : null}
    </section>
  );
}

// What a line ships from inventory and whether there is enough of it. A line
// whose catalog item is not mapped to an inventory item is not counted.
function StockNote({ line }) {
  if (!line) return <span className="dlv-stock is-out">Not tracked in inventory</span>;
  const from = line.variant ? `${line.item} (${line.variant})` : line.item;
  return (
    <span className={`dlv-stock ${line.enough ? '' : 'is-short'}`} title={`Ships from ${from}`}>
      {line.enough ? `${line.inStock} in stock` : `Only ${line.inStock} in stock, ${line.needed} needed`}
    </span>
  );
}

// ── Hand an order to the courier ─────────────────────────────────────────────

function DespatchModal({ order, onClose, onSave }) {
  const editing = order.delivery.status === 'despatched';
  // The couriers come from Settings; a courier that needs no tracking number (hand delivery, "Other") is sent without one.
  const settings = useSettings();
  const [form, setForm] = useState(() => courierFormOf(getCachedSettings(), order.delivery));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const tracked = order.stock || [];
  const short = editing ? [] : tracked.filter((line) => !line.enough);
  const storedCode = useMemo(() => courierFormOf(settings, order.delivery).code, [settings, order.delivery]);
  // Sent as it stands, the dispatch books the consignment with the courier (Delhivery).
  const booking = willBook(settings, form, !editing);

  // On a browser that had never loaded the settings, the stored courier is matched once they arrive.
  const settled = useRef(Boolean(getCachedSettings()));
  useEffect(() => {
    if (!settings || settled.current) return;
    settled.current = true;
    setForm((current) => (current.code ? current : courierFormOf(settings, order.delivery)));
  }, [settings, order.delivery]);

  const setField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => errorsAfterCourierEdit(current, field));
  };

  async function submit(event) {
    event.preventDefault();
    if (busy.current) return;
    const missing = courierFormErrors(settings, form, !editing);
    if (Object.keys(missing).length > 0) {
      setErrors(missing);
      return;
    }
    busy.current = true;
    setSaving(true);
    setErrors({});
    try {
      await onSave(dispatchPayload(settings, form, !editing));
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors({ ...fields, form: fields.courierCode || fields.courier || fields.trackingNumber || fields.weightGrams ? '' : apiError(error, 'Could not update this order.').message });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog dlv-dialog" role="dialog" aria-modal="true" aria-label="Despatch order">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-truck" /> {editing ? 'Courier Details' : 'Dispatch'} · Order #{order.orderNumber}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="dlv-form" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            <p className="dlv-form-lead">
              {order.units} {order.units === 1 ? 'item' : 'items'} for <strong>{addressLines(order).name}</strong>. Choose the courier and enter the tracking number it gave, if it gives one; the student sees them in the app.
            </p>
            {!editing && tracked.length > 0 ? (
              <ul className="dlv-form-stock" aria-label="Stock this dispatch takes">
                {tracked.map((line) => (
                  <li key={line.code}>
                    <span>{line.variant ? `${line.item} (${line.variant})` : line.item}</span>
                    <span>{line.inStock} in stock → {line.inStock - line.needed} after</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {short.length > 0 ? (
              <p className="dlv-form-warning" role="alert"><Icon className="ti ti-alert" /> There is not enough stock to dispatch this order. Correct the count in Inventory first.</p>
            ) : null}
            <CourierFields settings={settings} form={form} storedCode={storedCode} onChange={setField} errors={errors} disabled={saving} moving={!editing} />
            {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? (booking ? 'Booking…' : 'Saving…') : (editing ? 'Save' : (booking ? 'Book and Dispatch' : 'Mark as Dispatched'))}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Cancel a delivery ────────────────────────────────────────────────────────

function CancelModal({ order, saving, onClose, onConfirm }) {
  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog dlv-dialog" role="dialog" aria-modal="true" aria-label="Cancel delivery">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-close" /> Cancel Delivery · Order #{order.orderNumber}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">
          <p className="dlv-form-lead">
            This order ({order.units} {order.units === 1 ? 'item' : 'items'} for <strong>{addressLines(order).name}</strong>) will be marked as cancelled and nothing will be sent. The student sees this in the app.
          </p>
          <p className="dlv-form-lead">
            The payment is not refunded by this, and a cancelled delivery cannot be reopened.
            {order.delivery.stockReduced ? ' Its goods have left inventory: once they are back, move the order back to inventory from the Cancelled tab.' : ''}
          </p>
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Keep It</button>
          <button type="button" className="legacy-btn legacy-btn-danger" onClick={onConfirm} disabled={saving}><Icon className="ti ti-close" /> {saving ? 'Cancelling…' : 'Cancel Delivery'}</button>
        </div>
      </div>
    </div>
  );
}

// ── Call back a delivered order ──────────────────────────────────────────────

function CallBackModal({ order, onClose, onSave }) {
  const editing = order.delivery.status === 'called_back';
  // A cost the institute paid: in its currency (a noted one in its own).
  const currency = { currency: order.delivery.currency };
  const [cost, setCost] = useState(paiseToRupeesInput(order.delivery.callbackCost, currency));
  const [note, setNote] = useState(order.delivery.callbackNote || '');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    // Typed in major units (up to the currency's decimals), sent in minor units; left empty it is not noted.
    const amount = cost.trim() === '' ? null : rupeesToPaise(cost, currency);
    if (cost.trim() !== '' && (amount === null || amount > CALLBACK_COST_MAX)) {
      setErrors({ callbackCost: amount === null ? rupeesInputError(cost, 'The cost', currency) : `Enter an amount from ${formatMoney(0, currency)} to ${formatMoney(CALLBACK_COST_MAX, currency)}.` });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      await onSave({ callbackCost: amount, callbackNote: note.trim() });
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors({ ...fields, form: fields.callbackCost || fields.callbackNote ? '' : apiError(error, 'Could not update this order.').message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog dlv-dialog" role="dialog" aria-modal="true" aria-label="Call back order">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-back-left" /> {editing ? 'Call-Back Cost' : 'Call Back'} · Order #{order.orderNumber}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="dlv-form" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            <p className="dlv-form-lead">
              {editing
                ? 'Correct what the call back cost. It shows against the order and its payments.'
                : <>Use this when <strong>{addressLines(order).name}</strong> asks for a refund after delivery and a reverse pickup is arranged. Stock comes back only when the order is moved back to inventory. The refund itself is recorded separately.</>}
            </p>
            <label className={errors.callbackCost ? 'has-error' : ''}>Call-back cost ({currencySymbol(order.delivery.currency)})
              <input type="number" autoFocus min="0" max={paiseToRupeesInput(CALLBACK_COST_MAX, currency)} step={paiseToDecimal(1, currency)} inputMode="decimal" value={cost} disabled={saving} onChange={(event) => setCost(event.target.value)} placeholder="Reverse pickup and other out-of-pocket expenses" />
              {errors.callbackCost ? <span className="co-field-error">{errors.callbackCost}</span> : null}
            </label>
            <label className={errors.callbackNote ? 'has-error' : ''}>Note
              <input type="text" maxLength={NOTE_MAX} value={note} disabled={saving} onChange={(event) => setNote(event.target.value)} placeholder="Why it was called back" />
              {errors.callbackNote ? <span className="co-field-error">{errors.callbackNote}</span> : null}
            </label>
            {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : (editing ? 'Save' : 'Call Back')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Put a called-back or cancelled order's goods back into inventory ─────────

function ReturnModal({ order, saving, onClose, onConfirm }) {
  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog dlv-dialog" role="dialog" aria-modal="true" aria-label="Move back to inventory">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-archive" /> Move Back To Inventory · Order #{order.orderNumber}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">
          <p className="dlv-form-lead">
            Do this once the {order.units === 1 ? 'item is' : `${order.units} items are`} physically back. The stock that was taken out when this order was dispatched is added back to inventory.
          </p>
          <p className="dlv-form-lead">This is the last step for this order and cannot be undone here; a wrong count is corrected in Inventory.</p>
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Not Yet</button>
          <button type="button" className="legacy-btn legacy-btn-success" onClick={onConfirm} disabled={saving}><Icon className="ti ti-archive" /> {saving ? 'Saving…' : 'Move Back To Inventory'}</button>
        </div>
      </div>
    </div>
  );
}
