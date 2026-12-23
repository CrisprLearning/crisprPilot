import React, { useEffect, useMemo, useRef, useState } from 'react';
import DateInput from './DatePicker';
import { showToast } from '../lib/toast';
import ActionMenu from './ActionMenu';
import Icon from './Icon';
import SearchBar from './SearchBar';
import Select from './Select';
import { apiError, apiFieldErrors } from '../lib/api';
import { useUser } from '../lib/userStore';
import { useOrderModes } from '../lib/paymentModes';
import {
  NOTE_MAX, ORDER_TYPE_LABELS, REFERENCE_MAX, createManualOrder, itemTypeLabel, listSellableItems, quoteManualOrder, searchCustomers,
} from '../lib/ordersApi';
import './ManualOrderDrawer.css';
import { currencySymbol, formatMoney, paiseToDecimal, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { instituteToday } from '../lib/instituteTime';
import { codeDigits, formatPhone, mobileProblem, phoneOf, phonePayload } from '../lib/phone';
import PhoneField from './PhoneField';
import { confirmDialog } from './DialogHost';
import useSubmitOnce from '../lib/useSubmitOnce';

// "+ Add Manual Order": a walk-in order entered by staff (crispr-api
// POST /api/admin/commerce/orders/manual). It is the same kind of order as an
// online one, so it lands in the same list, delivery and reports; what
// differs is that someone here created it and says how it was paid.
//
// The form never prices anything itself: the catalogue price, the taxes and
// the final amount come from the API's quote, which is what create stores.

const PRODUCT_TYPES = ['book', 'merchandise'];
const PAYMENT_STATUSES = [
  { value: 'paid', label: 'Paid', hint: 'The full amount was received' },
  { value: 'partial', label: 'Partial', hint: 'Part of it was received now' },
  { value: 'pending', label: 'Pending', hint: 'Nothing was received yet' },
];

const blankAddress = { name: '', countryCode: '', mobile: '', address: '', locality: '', city: '', state: '', pincode: '' };

// A stored address (its mobile beside its countryCode) as the form holds it: the code as digits, the national number.
function addressForm(stored) {
  if (!stored) return {};
  const phone = phoneOf(stored, 'mobile');
  const out = Object.fromEntries(Object.entries(stored).filter(([key, value]) => key in blankAddress && value !== null && value !== undefined).map(([key, value]) => [key, String(value)]));
  return { ...out, countryCode: phone?.countryCode || '', mobile: phone?.number || '' };
}

// Where a field error of the API shows: the customer's number and its code on the customer's
// mobile field, the delivery address's on the recipient's mobile, anything else by its last part.
function errorKey(key) {
  if (key === 'customer.mobile' || key === 'customer.countryCode') return 'mobile';
  if (key === 'address.mobile' || key === 'address.countryCode') return 'addressMobile';
  return key.split('.').pop();
}

export default function ManualOrderDrawer({ batches = [], onClose, onCreated }) {
  // The payment modes switched on in Settings → Payments.
  const methods = useOrderModes();
  const { user } = useUser() || {};
  const today = instituteToday();

  // ── Customer ──
  const [customerMode, setCustomerMode] = useState('search'); // 'search' | 'new'
  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState(null);
  const [searching, setSearching] = useState(false);
  const [customer, setCustomer] = useState(null); // a chosen student
  const [fresh, setFresh] = useState({ name: '', countryCode: '', mobile: '', email: '', leadId: null });
  const [existing, setExisting] = useState(null); // a student who already has the new customer's mobile

  // ── Items ──
  const [catalog, setCatalog] = useState(null);
  const [catalogError, setCatalogError] = useState('');
  const [pick, setPick] = useState('');
  const [lines, setLines] = useState([]); // [{ code, quantity }]
  const [discount, setDiscount] = useState('');
  const [discountNote, setDiscountNote] = useState('');
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [quoting, setQuoting] = useState(false);

  // ── Order, payment, meta ──
  const [orderDate, setOrderDate] = useState(today);
  const [batchId, setBatchId] = useState('');
  const [address, setAddress] = useState(blankAddress);
  const [payStatus, setPayStatus] = useState('paid');
  const [amountPaid, setAmountPaid] = useState('');
  const [method, setMethod] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');

  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const searchRequest = useRef(0);
  // One request at a time and one Idempotency-Key while this form is open, so the order is created once.
  const submitOnce = useSubmitOnce();

  useEffect(() => {
    const controller = new AbortController();
    listSellableItems({ signal: controller.signal })
      .then(setCatalog)
      .catch((error) => {
        if (!controller.signal.aborted) setCatalogError(apiError(error, 'Could not load the catalogue.').message);
      });
    return () => controller.abort();
  }, []);

  // Search students and leads as the name or mobile is typed.
  useEffect(() => {
    const term = search.trim();
    if (customerMode !== 'search' || customer || term.length < 3) {
      setMatches(null);
      return undefined;
    }
    const request = searchRequest.current + 1;
    searchRequest.current = request;
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchCustomers(term)
        .then((rows) => { if (request === searchRequest.current) setMatches(rows); })
        .catch((err) => { if (request === searchRequest.current) { setMatches([]); showToast('error', 'Could not search students', apiError(err, 'Please try again.').message); } })
        .finally(() => { if (request === searchRequest.current) setSearching(false); });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search, customerMode, customer]);

  const byCode = useMemo(() => new Map((catalog || []).map((item) => [item.code, item])), [catalog]);
  const chosen = lines.map((line) => ({ ...line, item: byCode.get(line.code) })).filter((line) => line.item);
  const hasProduct = chosen.some((line) => PRODUCT_TYPES.includes(line.item.type));
  const hasCourse = chosen.some((line) => line.item.type === 'course');
  const linesKey = JSON.stringify(lines);
  // Lines that ask for more than is in stock (items mapped to inventory only; `stock` is null for the rest).
  const shortages = chosen
    .filter(({ item, quantity }) => item.stock !== null && item.stock !== undefined && item.stock < quantity)
    .map(({ code, item, quantity }) => ({ code, title: item.title, inStock: item.stock, ordered: quantity }));

  // Typed in major units of the institute's currency (what a request is in), sent in minor units;
  // null while what is typed is not an amount (at most the currency's decimals).
  const discountPaise = discount === '' ? 0 : rupeesToPaise(discount);

  // The final amount is the API's: price × quantity − discount, plus the item's taxes.
  useEffect(() => {
    if (lines.length === 0) {
      setQuote(null);
      setQuoteError('');
      return undefined;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoting(true);
      quoteManualOrder({ items: lines, discount: discountPaise > 0 ? discountPaise : undefined }, { signal: controller.signal })
        .then((data) => { setQuote(data); setQuoteError(''); })
        .catch((error) => {
          if (controller.signal.aborted) return;
          setQuote(null);
          setQuoteError(apiError(error, 'Could not work out the amount.').message);
        })
        .finally(() => { if (!controller.signal.aborted) setQuoting(false); });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linesKey, discount]);

  const total = quote ? Number(quote.total) : 0;
  const paidNow = payStatus === 'paid' ? total : payStatus === 'partial' ? rupeesToPaise(amountPaid) || 0 : 0;
  const pending = Math.max(0, total - paidNow);

  function chooseCustomer(match) {
    if (match.kind === 'lead') {
      // A lead is not a student yet: its details start a new customer.
      setCustomerMode('new');
      const phone = phoneOf(match, 'mobile');
      setFresh({ name: match.name || '', countryCode: phone?.countryCode || '', mobile: phone?.number || '', email: match.email || '', leadId: match.id });
      setMatches(null);
      return;
    }
    setCustomer(match);
    setMatches(null);
    setErrors((current) => ({ ...current, customer: '' }));
    const own = phoneOf(match, 'mobile');
    const ownPhone = { countryCode: own?.countryCode || '', mobile: own?.number || '' };
    // What was typed already wins; a number keeps its own code.
    const typed = (current) => Object.fromEntries(Object.entries(current).filter(([key, value]) => value && key !== 'countryCode' && !(key === 'mobile')));
    const typedPhone = (current) => (current.mobile ? { countryCode: current.countryCode, mobile: current.mobile } : {});
    if (match.lastAddress) setAddress((current) => ({ ...blankAddress, ...addressForm(match.lastAddress), name: match.name || '', ...(match.lastAddress.mobile ? {} : ownPhone), ...typed(current), ...typedPhone(current) }));
    else setAddress((current) => ({ ...current, name: current.name || match.name || '', ...(current.mobile ? {} : ownPhone) }));
  }

  function addLine(code) {
    if (!code || lines.some((line) => line.code === code)) return;
    setLines((current) => [...current, { code, quantity: 1 }]);
    setPick('');
    setErrors((current) => ({ ...current, items: '' }));
  }

  const setQuantity = (code, quantity) => setLines((current) => current.map((line) => (line.code === code ? { ...line, quantity } : line)));

  function validate() {
    const next = {};
    if (customerMode === 'search' && !customer) next.customer = 'Search and choose the customer, or create a new one.';
    if (customerMode === 'new') {
      if (!fresh.name.trim()) next.name = 'Enter the customer’s name.';
      const problem = mobileProblem(fresh.countryCode, fresh.mobile);
      if (problem) next.mobile = problem;
      if (fresh.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fresh.email.trim())) next.email = 'That email address does not look right.';
    }
    if (chosen.length === 0) next.items = 'Add at least one item.';
    if (discount !== '' && discountPaise === null) next.discount = rupeesInputError(discount, 'Discount');
    else if (discount !== '' && quote && discountPaise > Number(quote.subtotal)) next.discount = 'The discount cannot be more than the price.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(orderDate) || orderDate > today) next.orderDate = 'The order date cannot be in the future.';
    if (hasProduct) {
      if (!address.address.trim()) next.address = 'Enter the delivery address.';
      if (!address.city.trim()) next.city = 'Enter the city.';
      if (!/^\d{6}$/.test(address.pincode.trim())) next.pincode = 'Enter the 6-digit pincode.';
    }
    if (hasProduct && address.mobile.trim()) {
      const problem = mobileProblem(address.countryCode, address.mobile);
      if (problem) next.addressMobile = problem;
    }
    // The amount comes from the API's quote. With no item there is nothing to price, and the line
    // above already says an item is needed; with items, say why there is no amount yet.
    if (!quote && chosen.length > 0) next.form = quoteError || 'The final amount of these items is still being worked out. Try again in a moment.';
    if (payStatus === 'partial' && rupeesToPaise(amountPaid) === null) next.amountPaid = rupeesInputError(amountPaid, 'Amount paid');
    else if (payStatus === 'partial' && !(paidNow > 0 && paidNow < total)) next.amountPaid = `For a partial payment, enter an amount above 0 and below ${formatMoney(total, { currency: quote?.currency })}.`;
    if (payStatus !== 'pending' && !method) next.method = 'Choose how it was paid.';
    // What is still missing, in one line beside the button (each field also says so itself).
    if (!next.form) {
      const missing = [
        next.customer || next.name || next.mobile ? 'the customer' : '',
        next.items ? 'at least one item' : '',
        next.address || next.city || next.pincode || next.addressMobile ? 'the delivery address' : '',
        next.method || next.amountPaid ? 'the payment details' : '',
        next.discount || next.orderDate || next.email ? 'the fields marked above' : '',
      ].filter(Boolean);
      if (missing.length > 0) next.form = `Still needed before the order can be created: ${missing.join(', ')}.`;
    }
    return next;
  }

  // "Only 1 in stock; 2 ordered", for each line that is short.
  const shortageText = (list) => list.map((line) => `${line.title}: ${line.inStock > 0 ? `only ${line.inStock} in stock` : 'out of stock'}; ${line.ordered} ordered`).join('. ');

  // Staff may take an order for more than is in stock, once they have confirmed it (a back-order).
  function confirmBackorder(list) {
    return confirmDialog({
      title: 'More Ordered Than In Stock',
      icon: 'ti-alert',
      message: `${shortageText(list)}. You can still take this order as a back-order: it is saved and can be paid, but it cannot be dispatched until stock arrives and the count is corrected in Inventory. Reduce the quantity instead if the customer should only get what is here.`,
      confirmLabel: 'Create As Back-Order',
      cancelLabel: 'Go Back',
      defaultCancel: true,
    });
  }

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  // The delivery address as the API takes it: what was typed, the mobile as its code and number.
  function deliveryAddress() {
    const { countryCode, mobile, ...rest } = address;
    return {
      ...Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value)),
      ...(mobile.trim() ? phonePayload(countryCode, mobile, 'mobile') : {}),
    };
  }

  async function save(idempotencyKey) {
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    let allowBackorder = false;
    if (shortages.length > 0) {
      if (!(await confirmBackorder(shortages))) return;
      allowBackorder = true;
    }

    const body = {
      customer: customerMode === 'new'
        ? { name: fresh.name.trim(), ...phonePayload(fresh.countryCode, fresh.mobile, 'mobile'), ...(fresh.email.trim() ? { email: fresh.email.trim() } : {}), ...(fresh.leadId ? { leadId: fresh.leadId } : {}) }
        : { candidateId: customer.id },
      items: lines,
      ...(discountPaise > 0 ? { discount: discountPaise, ...(discountNote.trim() ? { discountNote: discountNote.trim() } : {}) } : {}),
      orderDate,
      ...(hasCourse && batchId ? { batchId: Number(batchId) } : {}),
      ...(hasProduct ? { address: deliveryAddress() } : {}),
      payment: {
        status: payStatus,
        ...(payStatus !== 'pending' ? { amountPaid: paidNow, method, paidOn: orderDate, ...(reference.trim() ? { reference: reference.trim() } : {}) } : {}),
      },
      ...(note.trim() ? { note: note.trim() } : {}),
    };

    setSaving(true);
    setExisting(null);
    try {
      let created;
      try {
        created = await createManualOrder({ ...body, ...(allowBackorder ? { allowBackorder: true } : {}) }, { idempotencyKey });
      } catch (error) {
        // Stock went down after this form read it: ask, with the count the API has now. The refused
        // request and the confirmed one are different requests, so the second takes a key of its own.
        const short = apiError(error).code === 'insufficient_stock' ? error?.response?.data?.shortages : null;
        if (allowBackorder || !Array.isArray(short) || short.length === 0) throw error;
        if (!(await confirmBackorder(short))) {
          setSaving(false);
          listSellableItems().then(setCatalog).catch(() => {});
          return;
        }
        created = await createManualOrder({ ...body, allowBackorder: true }, { idempotencyKey: `${idempotencyKey}-backorder` });
      }
      onCreated(created);
    } catch (error) {
      const failure = apiError(error, 'Could not create the order.');
      // The mobile belongs to a student already: offer that student instead of making a second one.
      if (failure.code === 'customer_exists') setExisting(error?.response?.data?.customer || failure.customer || {});
      const fields = apiFieldErrors(error);
      setErrors({ ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [errorKey(key), value])), form: failure.message });
      setSaving(false);
      throw error;
    }
  }

  function useExisting() {
    if (!existing?.id) return;
    setCustomerMode('search');
    setCustomer({ kind: 'student', ...existing });
    setExisting(null);
    setErrors({});
  }

  const available = (catalog || []).filter((item) => !lines.some((line) => line.code === item.code));

  return (
    <div className="legacy-modal-backdrop is-drawer drawer-wide active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Add manual order">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-plus" /> Add Manual Order</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="mo-form form-modal" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            <p className="mo-lead">For a walk-in customer who orders at the centre. It joins the same orders list as online orders, marked <strong>Manual</strong>.</p>

            {/* ── 1. Customer ── */}
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-user" /> Customer</div>
              {customerMode === 'search' && !customer ? (
                <>
                  <SearchBar style={{ width: '100%' }} busy={searching} invalid={!!errors.customer} autoFocus value={search} maxLength={80} onChange={setSearch} placeholder="Search an existing student or lead by name or mobile…" aria-label="Search customer" />
                  {errors.customer ? <span className="co-field-error">{errors.customer}</span> : null}
                  {matches ? (
                    <ul className="mo-matches" aria-label="Matching customers">
                      {matches.map((match) => (
                        <li key={`${match.kind}-${match.id}`}>
                          <button type="button" onClick={() => chooseCustomer(match)}>
                            <span className={`co-source is-${match.kind === 'student' ? 'online' : 'fee'}`}>{match.kind === 'student' ? 'Student' : 'Lead'}</span>
                            <strong>{match.name || '—'}</strong>
                            <span>{[formatPhone(match, 'mobile'), match.email, match.city].filter(Boolean).join(' · ')}</span>
                          </button>
                        </li>
                      ))}
                      {matches.length === 0 ? <li className="mo-none">No student or lead matches “{search.trim()}”.</li> : null}
                    </ul>
                  ) : null}
                  <button type="button" className="opc-link" onClick={() => { setCustomerMode('new'); setFresh((current) => ({ ...current, ...( /^[\d\s-]{6,}$/.test(search.trim()) ? { mobile: search.replace(/\D/g, '') } : search.trim() && !/\d/.test(search) ? { name: search.trim() } : {}) })); setErrors({}); }}>
                    <Icon className="ti ti-plus" /> Create a new customer
                  </button>
                </>
              ) : null}

              {customerMode === 'search' && customer ? (
                <div className="mo-customer">
                  <div>
                    <strong>{customer.name || `Student #${customer.id}`}</strong>
                    <span>{[formatPhone(customer, 'mobile'), customer.email, customer.city].filter(Boolean).join(' · ') || `Student ID ${customer.id}`}</span>
                  </div>
                  <button type="button" className="opc-link" onClick={() => { setCustomer(null); setSearch(''); }} disabled={saving}>Change</button>
                </div>
              ) : null}

              {customerMode === 'new' ? (
                <>
                  <div className="asset-form-grid">
                    <label className="field-cell">
                      <div className={`float-field ${errors.name ? 'has-error' : ''}`}>
                        <input type="text" className="float-control" placeholder=" " autoFocus maxLength={120} value={fresh.name} onChange={(event) => setFresh({ ...fresh, name: event.target.value })} />
                        <span className="float-label">Name <span className="req">*</span></span>
                      </div>
                      {errors.name ? <span className="co-field-error">{errors.name}</span> : null}
                    </label>
                    <div className="field-cell co-phone">
                      <span className="co-phone-label" id="co-phone-mobile">Mobile Number <span className="req">*</span></span>
                        <PhoneField ariaLabelledBy="co-phone-mobile" countryCode={fresh.countryCode} number={fresh.mobile} invalid={!!errors.mobile} required
                          onChange={({ countryCode, number }) => { setFresh((current) => ({ ...current, countryCode: codeDigits(countryCode), mobile: number })); setExisting(null); }} />
                      {errors.mobile ? <span className="co-field-error">{errors.mobile}</span> : null}
                    </div>
                    <label className="field-cell full-span">
                      <div className={`float-field ${errors.email ? 'has-error' : ''}`}>
                        <input type="email" className="float-control" placeholder=" " maxLength={120} value={fresh.email} onChange={(event) => setFresh({ ...fresh, email: event.target.value })} />
                        <span className="float-label">Email (optional)</span>
                      </div>
                      {errors.email ? <span className="co-field-error">{errors.email}</span> : null}
                    </label>
                  </div>
                  {fresh.leadId ? <p className="mo-hint"><Icon className="ti ti-info-alt" /> Filled from a lead. A student record is created for them with this order.</p> : null}
                  {existing ? (
                    <div className="mo-existing" role="alert">
                      <Icon className="ti ti-alert" />
                      <div>
                        <strong>This mobile number already belongs to {existing.name || 'a student'}.</strong>
                        <span>{[formatPhone(existing, 'mobile'), existing.email].filter(Boolean).join(' · ')}</span>
                      </div>
                      <button type="button" className="legacy-btn legacy-btn-default" onClick={useExisting}>Use This Student</button>
                    </div>
                  ) : null}
                  <button type="button" className="opc-link" onClick={() => { setCustomerMode('search'); setExisting(null); setErrors({}); }} disabled={saving}><Icon className="ti ti-search" /> Search existing instead</button>
                </>
              ) : null}
            </div>

            {/* ── 2. Items ── */}
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-package" /> Items</div>
              {catalogError ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {catalogError}</p> : null}
              <div className="float-field float-always">
                <Select className="float-control" value={pick} onChange={(event) => addLine(event.target.value)} disabled={!catalog || saving} aria-label="Add an item">
                  <option value="">{catalog ? 'Choose a course, test series, book or material…' : 'Loading the catalogue…'}</option>
                  {available.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.title} ({item.code}) · {itemTypeLabel(item.type)} · {formatMoney(item.price, { currency: item.currency })}{item.stock !== null && item.stock !== undefined ? ` · ${item.stock} in stock` : ''}
                    </option>
                  ))}
                </Select>
                <span className="float-label">Add Item <span className="req">*</span></span>
              </div>
              {errors.items ? <span className="co-field-error">{errors.items}</span> : null}

              {chosen.length > 0 ? (
                <table className="mo-lines">
                  <thead><tr><th>Item</th><th>Price</th><th>Qty</th><th>Amount</th><th aria-label="Remove" /></tr></thead>
                  <tbody>
                    {chosen.map(({ code, quantity, item }) => (
                      <tr key={code}>
                        <td>
                          <strong>{item.title}</strong>
                          <small>{itemTypeLabel(item.type)} · {code}{item.stock !== null && item.stock !== undefined ? ` · ${item.stock} in stock` : ''}</small>
                          {item.stock !== null && item.stock !== undefined && item.stock < quantity ? (
                            <small className="mo-short" role="alert"><Icon className="ti ti-alert" /> {item.stock > 0 ? `Only ${item.stock} in stock` : 'Out of stock'}; {quantity} ordered. It cannot be dispatched until more arrives.</small>
                          ) : null}
                        </td>
                        <td>{formatMoney(item.price, { currency: item.currency })}</td>
                        <td>
                          {item.maxQuantity > 1 ? (
                            <input type="number" min="1" max={item.maxQuantity} step="1" value={quantity} disabled={saving} aria-label={`Quantity of ${item.title}`}
                              onChange={(event) => setQuantity(code, Math.max(1, Math.min(item.maxQuantity, Math.floor(Number(event.target.value)) || 1)))} />
                          ) : <span title="One per order">1</span>}
                        </td>
                        <td>{formatMoney(item.price * quantity, { currency: item.currency })}</td>
                        <td>
                          <ActionMenu label={`Actions for ${item.title}`} disabled={saving} items={[{ icon: 'ti-trash', label: 'Remove', danger: true, onClick: () => setLines((current) => current.filter((line) => line.code !== code)) }]} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}

              {chosen.length > 0 ? (
                <div className="asset-form-grid" style={{ marginTop: 14 }}>
                  <label className="field-cell">
                    <div className={`float-field ${errors.discount ? 'has-error' : ''}`}>
                      <input type="number" className="float-control" placeholder=" " min="0" step={paiseToDecimal(1)} inputMode="decimal" value={discount} onChange={(event) => setDiscount(event.target.value)} />
                      <span className="float-label">Discount ({currencySymbol()})</span>
                    </div>
                    {errors.discount ? <span className="co-field-error">{errors.discount}</span> : null}
                  </label>
                  <label className="field-cell">
                    <div className="float-field">
                      <input type="text" className="float-control" placeholder=" " maxLength={NOTE_MAX} value={discountNote} disabled={!(discountPaise > 0)} onChange={(event) => setDiscountNote(event.target.value)} />
                      <span className="float-label">Why the discount</span>
                    </div>
                  </label>
                </div>
              ) : null}

              {chosen.length > 0 ? (
                <dl className={`mo-total ${quoting ? 'is-busy' : ''}`} aria-live="polite">
                  {quoteError ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {quoteError}</p> : null}
                  {quote ? (
                    <>
                      <div><dt>Price × quantity</dt><dd>{formatMoney(quote.subtotal, { currency: quote.currency })}</dd></div>
                      {Number(quote.discount) > 0 ? <div><dt>Discount</dt><dd>− {formatMoney(quote.discount, { currency: quote.currency })}</dd></div> : null}
                      {[...(quote.taxes || []), ...(quote.otherCharges || [])].map((line) => <div key={line.code}><dt>{line.code}</dt><dd>{formatMoney(line.amount, { currency: line.currency || quote.currency })}</dd></div>)}
                      <div className="is-total"><dt>Final amount</dt><dd>{formatMoney(quote.total, { currency: quote.currency })}</dd></div>
                    </>
                  ) : (!quoteError ? <p className="mo-hint">Working out the amount…</p> : null)}
                </dl>
              ) : null}
            </div>

            {/* ── 3. Order details ── */}
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-receipt" /> Order Details</div>
              <div className="asset-form-grid">
                <label className="field-cell">
                  <div className={`float-field float-always ${errors.orderDate ? 'has-error' : ''}`}>
                    <DateInput type="date" className="float-control" value={orderDate} max={today} onChange={(event) => setOrderDate(event.target.value)} />
                    <span className="float-label">Order Date <span className="req">*</span></span>
                  </div>
                  {errors.orderDate ? <span className="co-field-error">{errors.orderDate}</span> : null}
                </label>
                <div className="field-cell">
                  <div className="float-field float-always">
                    <input type="text" className="float-control" value={quote ? (ORDER_TYPE_LABELS[quote.orderType] || quote.orderType) : '—'} disabled readOnly />
                    <span className="float-label">Order Type</span>
                  </div>
                  <span className="field-hint">Set by what is on the order.</span>
                </div>
                {hasCourse ? (
                  <div className="field-cell full-span">
                    <div className={`float-field float-always ${errors.batchId ? 'has-error' : ''}`}>
                      <Select className="float-control" value={batchId} onChange={(event) => setBatchId(event.target.value)} aria-label="Batch">
                        <option value="">No batch for now</option>
                        {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name}</option>)}
                      </Select>
                      <span className="float-label">Batch</span>
                    </div>
                    {errors.batchId ? <span className="co-field-error">{errors.batchId}</span> : <span className="field-hint">The student is added to this batch with the order.</span>}
                  </div>
                ) : null}
              </div>

              {hasProduct ? (
                <>
                  <p className="mo-subtitle"><Icon className="ti ti-truck" /> Delivery address</p>
                  <div className="asset-form-grid">
                    <label className="field-cell">
                      <div className="float-field">
                        <input type="text" className="float-control" placeholder=" " maxLength={120} value={address.name} onChange={(event) => setAddress({ ...address, name: event.target.value })} />
                        <span className="float-label">Recipient Name</span>
                      </div>
                    </label>
                    <div className="field-cell co-phone">
                      <span className="co-phone-label" id="co-phone-addressMobile">Recipient Mobile</span>
                        <PhoneField ariaLabelledBy="co-phone-addressMobile" countryCode={address.countryCode} number={address.mobile} invalid={!!errors.addressMobile}
                          onChange={({ countryCode, number }) => { setAddress((current) => ({ ...current, countryCode: codeDigits(countryCode), mobile: number })); setErrors((current) => ({ ...current, addressMobile: '' })); }} />
                      {errors.addressMobile ? <span className="co-field-error">{errors.addressMobile}</span> : null}
                    </div>
                    <label className="field-cell full-span">
                      <div className={`float-field ${errors.address ? 'has-error' : ''}`}>
                        <input type="text" className="float-control" placeholder=" " maxLength={240} value={address.address} onChange={(event) => setAddress({ ...address, address: event.target.value })} />
                        <span className="float-label">Address <span className="req">*</span></span>
                      </div>
                      {errors.address ? <span className="co-field-error">{errors.address}</span> : null}
                    </label>
                    <label className="field-cell">
                      <div className="float-field">
                        <input type="text" className="float-control" placeholder=" " maxLength={120} value={address.locality} onChange={(event) => setAddress({ ...address, locality: event.target.value })} />
                        <span className="float-label">Locality</span>
                      </div>
                    </label>
                    <label className="field-cell">
                      <div className={`float-field ${errors.city ? 'has-error' : ''}`}>
                        <input type="text" className="float-control" placeholder=" " maxLength={80} value={address.city} onChange={(event) => setAddress({ ...address, city: event.target.value })} />
                        <span className="float-label">City <span className="req">*</span></span>
                      </div>
                      {errors.city ? <span className="co-field-error">{errors.city}</span> : null}
                    </label>
                    <label className="field-cell">
                      <div className="float-field">
                        <input type="text" className="float-control" placeholder=" " maxLength={80} value={address.state} onChange={(event) => setAddress({ ...address, state: event.target.value })} />
                        <span className="float-label">State</span>
                      </div>
                    </label>
                    <label className="field-cell">
                      <div className={`float-field ${errors.pincode ? 'has-error' : ''}`}>
                        <input type="text" className="float-control" placeholder=" " inputMode="numeric" maxLength={6} value={address.pincode} onChange={(event) => setAddress({ ...address, pincode: event.target.value.replace(/\D/g, '') })} />
                        <span className="float-label">Pincode <span className="req">*</span></span>
                      </div>
                      {errors.pincode ? <span className="co-field-error">{errors.pincode}</span> : null}
                    </label>
                  </div>
                  <p className="mo-hint"><Icon className="ti ti-info-alt" /> It shows up in Delivery Orders once the order is paid in full.</p>
                </>
              ) : null}
            </div>

            {/* ── 4. Payment ── */}
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-wallet" /> Payment</div>
              <div className="mo-pay-status" role="radiogroup" aria-label="Payment status">
                {PAYMENT_STATUSES.map((status) => (
                  <button key={status.value} type="button" role="radio" aria-checked={payStatus === status.value} className={payStatus === status.value ? 'active' : ''} onClick={() => { setPayStatus(status.value); setErrors((current) => ({ ...current, amountPaid: '', method: '' })); }} disabled={saving}>
                    <strong>{status.label}</strong><span>{status.hint}</span>
                  </button>
                ))}
              </div>
              <div className="asset-form-grid">
                <label className="field-cell">
                  <div className={`float-field float-always ${errors.amountPaid ? 'has-error' : ''}`}>
                    <input type="number" className="float-control" min="0" step={paiseToDecimal(1)} inputMode="decimal" disabled={payStatus !== 'partial'} value={payStatus === 'partial' ? amountPaid : (quote ? paiseToRupeesInput(paidNow) : '')} onChange={(event) => setAmountPaid(event.target.value)} />
                    <span className="float-label">Amount Paid Now ({currencySymbol()}){payStatus === 'partial' ? <span className="req"> *</span> : null}</span>
                  </div>
                  {errors.amountPaid ? <span className="co-field-error">{errors.amountPaid}</span> : null}
                </label>
                <div className="field-cell">
                  <div className="float-field float-always">
                    <input type="text" className="float-control" value={quote ? formatMoney(pending, { currency: quote.currency }) : '—'} disabled readOnly />
                    <span className="float-label">Amount Pending</span>
                  </div>
                </div>
                {payStatus !== 'pending' ? (
                  <>
                    <div className="field-cell">
                      <div className={`float-field float-always ${errors.method ? 'has-error' : ''}`}>
                        <Select className="float-control" value={method} onChange={(event) => { setMethod(event.target.value); setErrors((current) => ({ ...current, method: '' })); }} aria-label="Payment mode">
                          <option value="">Choose a mode</option>
                          {methods.map((entry) => <option key={entry.code} value={entry.code}>{entry.label}</option>)}
                        </Select>
                        <span className="float-label">Payment Mode <span className="req">*</span></span>
                      </div>
                      {errors.method ? <span className="co-field-error">{errors.method}</span> : null}
                    </div>
                    <label className="field-cell">
                      <div className={`float-field ${errors.reference ? 'has-error' : ''}`}>
                        <input type="text" className="float-control" placeholder=" " maxLength={REFERENCE_MAX} value={reference} onChange={(event) => setReference(event.target.value)} />
                        <span className="float-label">Reference / UTR / Receipt No.</span>
                      </div>
                      {errors.reference ? <span className="co-field-error">{errors.reference}</span> : null}
                    </label>
                  </>
                ) : null}
              </div>
            </div>

            {/* ── 5. Meta ── */}
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-info-alt" /> Created By</div>
              <div className="asset-form-grid">
                <div className="field-cell">
                  <div className="float-field float-always">
                    <input type="text" className="float-control" value={user?.name || 'You'} disabled readOnly />
                    <span className="float-label">Created By</span>
                  </div>
                </div>
                <div className="field-cell">
                  <div className="float-field float-always">
                    <input type="text" className="float-control" value="Manual" disabled readOnly />
                    <span className="float-label">Source</span>
                  </div>
                </div>
                <label className="field-cell full-span">
                  <div className="float-field">
                    <input type="text" className="float-control" placeholder=" " maxLength={NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} />
                    <span className="float-label">Notes / Remarks (e.g. Walk-in, paid cash)</span>
                  </div>
                </label>
              </div>
            </div>

            {shortages.length > 0 ? (
              <p className="mo-stock-warning" role="status">
                <Icon className="ti ti-alert" />
                <span><strong>More ordered than in stock.</strong> {shortageText(shortages)}. You will be asked to confirm before this is saved as a back-order.</span>
              </p>
            ) : null}
            {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
          </div>
          <div className="legacy-modal-footer">
            <span className="mo-footer-total">{quote ? <>Final amount <strong>{formatMoney(quote.total, { currency: quote.currency })}</strong></> : null}</span>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Creating…' : 'Create Order'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
