import React, { useCallback, useMemo, useState, useEffect, useRef } from 'react';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import { apiErrorMessage, newIdempotencyKey } from '../lib/api';
import { addCatalogItem, getNextCatalogCode, listAllCatalog, paiseToRupees, rupeesToPaise, updateCatalogItem } from '../lib/catalogApi';
import { currencySymbol, formatMoney, rupeesInputError } from '../lib/money';
import { instituteLocale } from '../lib/localisation';
import { activeOnly, useSettings } from '../lib/settingsStore';
import { chargeInputError, chargeInputToStored, chargeMode, chargeStoredToInput, chargeValueText, priceBreakdown } from '../lib/catalogCharges';
import { listAllBundles } from '../lib/courseApi';
import { listExamSeries } from '../lib/examApi';
import { listAllInventory } from '../lib/inventoryApi';
import Select from '../components/Select';

// The catalog types the API knows: `value` is the row's numeric `type`, `api`
// the name add/update take. A product (book, merchandise) is sold in the
// app's Explore > Books & Materials and delivered to the billing address.
// `inventory` is the type of the inventory items a product can map to.
const CATALOG_TYPES = [
  { value: '1', label: 'Course', api: 'COURSE', badge: 'cat-badge-admission', product: false },
  { value: '2', label: 'Test Series', api: 'TEST', badge: 'cat-badge-official', product: false },
  { value: '3', label: 'Book', api: 'BOOK', badge: 'cat-badge-offer', product: true, inventory: 'book' },
  { value: '4', label: 'Merchandise', api: 'MERCHANDISE', badge: 'cat-badge-merch', product: true, inventory: 'merchandise' },
];
// The display image, when uploaded: what the API accepts.
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const catalogType = (value) => CATALOG_TYPES.find((type) => type.value === String(value));

// Payment plans. An item with no plans is paid in full at checkout. With
// instalments on, the item is saved with two plans: "Full Payment" and
// "Installments" (a registration fee paid at checkout, then instalments due a
// number of days before or after the date of joining — the day of purchase —
// or the course's date of commencement). Amounts are saved in minor units.
const DUE_REFERENCES = [
  { value: 'DOJ', label: 'date of joining' },
  { value: 'DOC', label: 'date of commencement' },
];
const emptyInstalment = (number) => ({ label: `Installment ${number}`, amount: '', days: '', direction: 'after', reference: 'DOJ' });
const NO_PLANS = { plansEnabled: false, registrationFee: '', instalments: [emptyInstalment(1)] };

// The saved plans of an item → the form's fields.
function plansToForm(paymentPlan) {
  let plans = paymentPlan;
  if (typeof plans === 'string') {
    try { plans = JSON.parse(plans); } catch { plans = null; }
  }
  const plan = Array.isArray(plans) ? plans.find((p) => p?.type === 'INSTALLMENT') : null;
  const rows = Array.isArray(plan?.metadata?.installments) ? plan.metadata.installments : [];
  if (!rows.length) return { ...NO_PLANS, instalments: [emptyInstalment(1)] };
  const isNow = (row) => String(row.dueDate ?? '').trim() === '';
  const later = rows.filter((row) => !isNow(row)).map((row) => {
    const days = parseInt(row.dueDate, 10) || 0;
    return {
      label: row.label || '',
      amount: paiseToRupees(row.amount),
      days: String(Math.abs(days)),
      direction: days < 0 ? 'before' : 'after',
      reference: row.dueDateReference === 'DOC' ? 'DOC' : 'DOJ',
    };
  });
  return {
    plansEnabled: true,
    registrationFee: paiseToRupees(rows.filter(isNow).reduce((sum, row) => sum + (Number(row.amount) || 0), 0)),
    instalments: later.length ? later : [emptyInstalment(1)],
  };
}

// The form's fields → the plans to save, or { error } when they do not add up.
function plansFromForm(form, sellingPaise) {
  const registration = rupeesToPaise(form.registrationFee);
  if (!(registration > 0)) return { error: 'Enter the registration fee paid at checkout.' };
  const later = [];
  for (const [index, row] of (form.instalments || []).entries()) {
    const label = String(row.label || '').trim() || `Installment ${index + 1}`;
    const amount = rupeesToPaise(row.amount);
    const days = Number(row.days);
    if (!(amount > 0)) return { error: `Enter the amount of ${label}.` };
    if (row.days === '' || !Number.isInteger(days) || days < 0) return { error: `Enter after how many days ${label} is due.` };
    later.push({
      id: index + 2,
      label,
      amount,
      dueDate: `${row.direction === 'before' ? '-' : '+'}${days}`,
      dueDateReference: row.reference === 'DOC' ? 'DOC' : 'DOJ',
    });
  }
  if (!later.length) return { error: 'Add at least one instalment, or turn instalments off.' };
  const total = registration + later.reduce((sum, row) => sum + row.amount, 0);
  if (total !== sellingPaise) {
    return { error: `The registration fee and instalments add up to ${formatMoney(total)}, but the selling price is ${formatMoney(sellingPaise)}.` };
  }
  const fee = { id: 1, label: 'Registration Fee', amount: registration, dueDate: '', dueDateReference: '' };
  return {
    plans: [
      {
        label: 'Full Payment',
        type: 'FULL',
        priority: 1,
        metadata: {
          numberOfInstallments: 1,
          installments: [fee, { id: 2, label: 'Remaining Course Fee', amount: sellingPaise - registration, dueDate: '', dueDateReference: '' }],
        },
      },
      { label: 'Installments', type: 'INSTALLMENT', priority: 2, metadata: { numberOfInstallments: later.length, installments: [fee, ...later] } },
    ],
  };
}

// Auto-enrol: with it on, the buyer is enrolled as soon as the payment succeeds,
// for a period kept in the item's otherDetails as "premiumValidTill"
// (DD-MM-YYYY) or "premiumValidForDays". The date field works in YYYY-MM-DD.
const toDateInput = (ddmmyyyy) => {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(ddmmyyyy || '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};
const fromDateInput = (yyyymmdd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(yyyymmdd || '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

// A catalog row as the API sends it → the shape this page renders. Prices
// arrive in minor units of the row's `currency` and are shown in major units. `typeValue` is '' for a type this
// page does not know; such a row keeps its type when edited.
function toItem(row) {
  const known = catalogType(row.type);
  const type = known ? known.label : (row.typeText || '—');
  return {
    id: row.id,
    code: row.code || '',
    title: row.title || '',
    brief: row.brief || '',
    type,
    typeValue: known ? known.value : '',
    status: Number(row.status) === 1 ? 1 : 0,
    // Minor units, for showing and comparing; and the text the edit form starts from.
    currency: row.currency || '',
    originalPaise: Number(row.originalPrice) || 0,
    sellingPaise: Number(row.sellingPrice) || 0,
    originalPrice: paiseToRupees(row.originalPrice),
    sellingPrice: paiseToRupees(row.sellingPrice),
    pageUrl: row.coursePage || '',
    displayImage: row.displayImage || '',
    // What the item really is: a course bundle, an exam series, or an
    // inventory item (and its variant). '' when it maps to nothing.
    courseBundleId: Number(row.fk_id_course_bundle) ? String(row.fk_id_course_bundle) : '',
    examSeriesId: Number(row.fk_id_exam_series) ? String(row.fk_id_exam_series) : '',
    inventoryItemId: Number(row.fk_id_inventory_item) ? String(row.fk_id_inventory_item) : '',
    inventoryVariantId: Number(row.fk_id_inventory_variant) ? String(row.fk_id_inventory_variant) : '',
    inventoryItemName: row.inventoryItemName || '',
    inventoryVariantName: row.inventoryVariantName || '',
    inventoryStock: row.inventoryStock ?? null,
    ...plansToForm(row.paymentPlan),
    // The taxes and extras the item carries (its own snapshot of each charge),
    // with the value as the text of its form field: a percentage or an amount.
    charges: (Array.isArray(row.taxDetails) ? row.taxDetails : []).map((charge) => ({
      code: String(charge.code), label: charge.label || String(charge.code), type: charge.type === 'TAX' ? 'TAX' : 'EXTRA',
      mode: chargeMode(charge.mode), value: Number(charge.value), valueText: chargeStoredToInput(charge.mode, Number(charge.value)), carried: true,
    })),
    autoEnroll: Number(row.autoEnroll) === 1,
    // Kept whole: saving the validity must not drop the other details.
    otherDetails: row.otherDetails && typeof row.otherDetails === 'object' && !Array.isArray(row.otherDetails) ? row.otherDetails : {},
    validTill: toDateInput(row.otherDetails?.premiumValidTill),
    validForDays: String(row.otherDetails?.premiumValidForDays || ''),
  };
}

export default function CatalogPage() {
  const [items, setItems] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Modals state
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [statusToggleModalOpen, setStatusToggleModalOpen] = useState(false);
  const [selectedItemForToggle, setSelectedItemForToggle] = useState({});
  const [isEditing, setIsEditing] = useState(false);
  const [newCatalog, setNewCatalog] = useState({});
  const [saving, setSaving] = useState(false);

  const [toasts, setToasts] = useState([]);

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 12;
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [activeKebabId, setActiveKebabId] = useState(null);
  const kebabRef = useRef(null);
  const [failedImages, setFailedImages] = useState({});

  const showToast = useCallback((type, title, message) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4000);
  }, []);

  const loadCatalog = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const rows = await listAllCatalog();
      setItems(rows.map(toItem));
      setFailedImages({});
    } catch (err) {
      const message = apiErrorMessage(err, 'Failed to load the catalog.');
      setItems([]);
      setLoadError(message);
      showToast('error', 'Load Error', message);
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);

  useEffect(() => {
    const handleClick = (event) => {
      if (kebabRef.current && !kebabRef.current.contains(event.target)) {
        setActiveKebabId(null);
      }
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  const filtered = useMemo(() => items.filter((item) => {
    if (filterType && item.typeValue !== filterType) return false;
    if (filterStatus !== '' && String(item.status) !== filterStatus) return false;
    if (!searchQuery.trim()) return true;
    const query = searchQuery.trim().toLowerCase();
    return [item.title, item.code, item.brief].some((value) => String(value).toLowerCase().includes(query));
  }), [items, searchQuery, filterType, filterStatus]);

  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  const paginatedCatalog = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const summary = {
    total: items.length,
    coursesExams: items.filter((item) => catalogType(item.typeValue)?.product === false).length,
    products: items.filter((item) => catalogType(item.typeValue)?.product === true).length,
    active: items.filter((item) => item.status === 1).length,
  };

  const getPagesArray = () => {
     let arr = [];
     for(let i=1; i<=totalPages; i++) arr.push(i);
     return arr;
  };

  const getPageRange = () => {
      if (filtered.length === 0) return '0';
      const start = (currentPage - 1) * pageSize + 1;
      const end = Math.min(currentPage * pageSize, filtered.length);
      return `${start}-${end}`;
  };

  // A discount percentage is a ratio shown as a whole number, not money.
  const discountPercentage = (original, selling) => (!original || !selling || original <= selling ? 0 : Math.round(((original - selling) / original) * 100));
  const getDiscountPercentage = (item) => discountPercentage(item.originalPaise, item.sellingPaise);

  // The prices typed in the form, in minor units (null while one is not an amount).
  const formOriginalPaise = rupeesToPaise(newCatalog.originalPrice);
  const formSellingPaise = rupeesToPaise(newCatalog.sellingPrice);
  const calculateDiscountPercentageForNew = () => discountPercentage(formOriginalPaise, formSellingPaise);

  // The type chosen in the form: '' only while editing an item of a type this
  // page does not know.
  const formTypeValue = catalogType(newCatalog.type)?.value ?? (isEditing ? '' : CATALOG_TYPES[0].value);
  const formIsProduct = Boolean(catalogType(formTypeValue)?.product);

  // Taxes & extras of the form. What can be added comes from Settings →
  // Catalog (the ACTIVE charge types); a charge the item already carries stays
  // listed even when its type is no longer offered, until it is removed.
  const settings = useSettings();
  const offeredCharges = activeOnly(settings?.catalog?.chargeTypes);
  const formCharges = newCatalog.charges || [];
  const addableCharges = offeredCharges.filter((type) => !formCharges.some((charge) => charge.code === type.code));
  const isOffered = (charge) => offeredCharges.some((type) => type.code === charge.code);
  const addCharge = (code) => {
      const type = offeredCharges.find((entry) => entry.code === code);
      if (!type) return;
      setNewCatalog((form) => ((form.charges || []).some((charge) => charge.code === code) ? form : {
          ...form,
          charges: [...(form.charges || []), {
              code: type.code, label: type.label, type: type.type, mode: chargeMode(type.mode),
              value: Number(type.defaultValue) || 0, valueText: chargeStoredToInput(type.mode, Number(type.defaultValue) || 0), carried: false,
          }],
      }));
  };
  const setChargeValue = (code, valueText) => setNewCatalog((form) => ({
      ...form,
      charges: (form.charges || []).map((charge) => (charge.code === code ? { ...charge, valueText } : charge)),
  }));
  const removeCharge = (code) => setNewCatalog((form) => ({ ...form, charges: (form.charges || []).filter((charge) => charge.code !== code) }));
  // The charges as they would be stored (value from what is typed; null while it cannot be read).
  const typedCharges = formCharges.map((charge) => ({ ...charge, value: chargeInputError(charge.mode, charge.valueText) ? null : chargeInputToStored(charge.mode, charge.valueText) }));
  // One unit at the selling price, with the API's rounding (lib/catalogCharges.js); null while a price or value is not readable.
  const formBreakdown = formSellingPaise !== null && formSellingPaise > 0 ? priceBreakdown(formSellingPaise, typedCharges) : null;

  // Payment plan fields of the form.
  const formInstalments = newCatalog.instalments || [];
  const setInstalment = (index, changes) => setNewCatalog((form) => ({
      ...form,
      instalments: (form.instalments || []).map((row, i) => (i === index ? { ...row, ...changes } : row)),
  }));
  // In paise.
  const plansTotal = (rupeesToPaise(newCatalog.registrationFee) || 0) + formInstalments.reduce((sum, row) => sum + (rupeesToPaise(row.amount) || 0), 0);
  const plansMatch = plansTotal === formSellingPaise;

  const getBadgeClass = (item) => catalogType(item.typeValue)?.badge || 'cat-badge-admission';

  const toggleCatalogStatus = (item) => {
      setSelectedItemForToggle(item);
      setStatusToggleModalOpen(true);
  };

  const confirmToggleStatus = async () => {
      if (saving) return;
      const next = selectedItemForToggle.status === 1 ? 0 : 1;
      setSaving(true);
      try {
          await updateCatalogItem(selectedItemForToggle.id, { status: next });
          setStatusToggleModalOpen(false);
          showToast('success', 'Status Updated', `Catalog item ${next === 1 ? 'enabled' : 'disabled'}.`);
          await loadCatalog();
      } catch (err) {
          showToast('error', 'Update Failed', apiErrorMessage(err, 'Could not update the catalog item.'));
      } finally {
          setSaving(false);
      }
  };

  // What an item can map to, loaded the first time the form opens: the course
  // bundles, the test series and the inventory items.
  const [mapOptions, setMapOptions] = useState(null); // { bundles, series, inventory, error }
  const mapOptionsRequested = useRef(false);
  const loadMapOptions = useCallback(async () => {
      if (mapOptionsRequested.current) return;
      mapOptionsRequested.current = true;
      const [bundles, series, inventory] = await Promise.allSettled([
          listAllBundles(),
          listExamSeries({ page: 1, size: 100 }).then((result) => result.rows),
          listAllInventory(),
      ]);
      const failed = [bundles, series, inventory].some((result) => result.status === 'rejected');
      setMapOptions({
          bundles: bundles.status === 'fulfilled' ? bundles.value : [],
          series: series.status === 'fulfilled' ? series.value : [],
          inventory: inventory.status === 'fulfilled' ? inventory.value : [],
          error: failed ? 'Some of the lists could not be loaded. Close the form and open it again to retry.' : '',
      });
      if (failed) mapOptionsRequested.current = false;
  }, []);

  // A new item is offered the next code of its type's sequence (CR0001,
  // M001, CB001). It follows the type until the admin types a code.
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const codeRequest = useRef(0);
  const offerCode = useCallback(async (typeValue) => {
      const api = catalogType(typeValue)?.api;
      if (!api) return;
      const request = codeRequest.current + 1;
      codeRequest.current = request;
      try {
          const code = await getNextCatalogCode(api);
          // Only when nothing newer was asked for and the admin has not typed one meanwhile.
          if (request === codeRequest.current) setNewCatalog((form) => (form.codeTouched ? form : { ...form, code }));
      } catch {
          // The code can still be typed by hand.
      }
  }, []);

  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview); }, [imagePreview]);

  const chooseImage = (file) => {
      if (!file) return;
      if (!IMAGE_TYPES.includes(file.type)) {
          showToast('error', 'Display Image', 'Choose a JPG, PNG or WebP image.');
          return;
      }
      if (file.size > IMAGE_MAX_BYTES) {
          showToast('error', 'Display Image', 'The image must be 5 MB or smaller.');
          return;
      }
      setImageFile(file);
      setImagePreview(URL.createObjectURL(file));
  };
  const clearImage = () => {
      setImageFile(null);
      setImagePreview('');
  };

  const editCatalog = (item) => {
      setIsEditing(true);
      clearImage();
      setNewCatalog({ ...item, type: item.typeValue, typeLabel: item.type, hadPlans: item.plansEnabled, hadAutoEnroll: item.autoEnroll, codeTouched: true });
      setCatalogModalOpen(true);
      loadMapOptions();
  };

  const addNewCatalog = () => {
      setIsEditing(false);
      clearImage();
      setNewCatalog({
          title: '', code: '', brief: '', type: '1', status: 1,
          originalPrice: '', sellingPrice: '', pageUrl: '', displayImage: '',
          courseBundleId: '', examSeriesId: '', inventoryItemId: '', inventoryVariantId: '',
          ...NO_PLANS, instalments: [emptyInstalment(1)],
          autoEnroll: false, otherDetails: {}, validTill: '', validForDays: '', charges: [],
          codeTouched: false,
      });
      setCatalogModalOpen(true);
      loadMapOptions();
      offerCode('1');
  };

  // Changing the type of a new item offers that type's next code; what the
  // item maps to belongs to the type, so it starts again.
  const changeType = (value) => {
      setNewCatalog((form) => ({ ...form, type: value, courseBundleId: '', examSeriesId: '', inventoryItemId: '', inventoryVariantId: '' }));
      if (!isEditing && !newCatalog.codeTouched) offerCode(value);
  };

  const closeCatalogModal = () => {
      if (saving) return;
      setCatalogModalOpen(false);
  };

  // The checks the API makes (CatalogService): code, type, both prices, title
  // and brief are required; prices are above zero and selling ≤ original.
  // One save at a time, guarded by a ref (two clicks in one tick both read `saving` before it
  // changes), and one Idempotency-Key per open Add form so the item is created once.
  const savingRef = useRef(false);
  const addKeyRef = useRef(null);
  const saveCatalog = async () => {
      if (savingRef.current) return;
      savingRef.current = true;
      try {
          await saveCatalogOnce();
      } finally {
          savingRef.current = false;
      }
  };
  const saveCatalogOnce = async () => {
      const title = String(newCatalog.title || '').trim();
      const code = String(newCatalog.code || '').trim();
      const brief = String(newCatalog.brief || '').trim();
      // Typed in major units of the institute's currency, sent in minor units.
      const original = rupeesToPaise(newCatalog.originalPrice);
      const selling = rupeesToPaise(newCatalog.sellingPrice);
      const missing = [
          !title && 'Title', !code && 'Code', !brief && 'Brief Description',
          newCatalog.originalPrice === '' && 'Original Price', newCatalog.sellingPrice === '' && 'Selling Price',
      ].filter(Boolean);
      if (missing.length) {
          showToast('error', 'Validation Error', `Please fill: ${missing.join(', ')}.`);
          return;
      }
      if (original === null || selling === null) {
          showToast('error', 'Validation Error', rupeesInputError(original === null ? newCatalog.originalPrice : newCatalog.sellingPrice, original === null ? 'Original price' : 'Selling price'));
          return;
      }
      if (!(original > 0) || !(selling > 0)) {
          showToast('error', 'Validation Error', 'Prices must be greater than zero.');
          return;
      }
      if (selling > original) {
          showToast('error', 'Validation Error', 'Selling price cannot be greater than original price.');
          return;
      }

      // An item of a type this page does not know is saved without `type`
      // (update changes only what is sent).
      const chosenType = catalogType(newCatalog.type) || (isEditing ? null : CATALOG_TYPES[0]);

      // What it maps to. An inventory item with variants needs the one it sells.
      let mapping = {};
      if (chosenType?.product) {
          const stocked = (mapOptions?.inventory || []).find((entry) => String(entry.id) === String(newCatalog.inventoryItemId));
          if (stocked && stocked.variants.length > 0 && !newCatalog.inventoryVariantId) {
              showToast('error', 'What It Sells', `Choose which ${stocked.variantLabel ? stocked.variantLabel.toLowerCase() : 'variant'} of ${stocked.name} this item sells.`);
              return;
          }
          mapping = { inventoryItemId: Number(newCatalog.inventoryItemId) || 0, inventoryVariantId: Number(newCatalog.inventoryVariantId) || 0 };
      } else if (chosenType?.value === '1') {
          mapping = { courseBundleId: Number(newCatalog.courseBundleId) || 0 };
      } else if (chosenType?.value === '2') {
          mapping = { examSeriesId: Number(newCatalog.examSeriesId) || 0 };
      }

      // Taxes & extras: each value typed as a percentage or an amount, stored as
      // whole hundredths of a percent or whole minor units. An empty list removes them.
      const taxDetails = [];
      for (const charge of newCatalog.charges || []) {
          const problem = chargeInputError(charge.mode, charge.valueText, charge.label);
          if (problem) {
              showToast('error', 'Taxes & Extras', problem);
              return;
          }
          taxDetails.push({ code: charge.code, type: charge.type, mode: charge.mode, value: chargeInputToStored(charge.mode, charge.valueText) });
      }

      // Payment plans are for courses. Turned off on an item that
      // had them, an empty list removes them.
      let paymentPlan;
      if ((chosenType?.value === '1' || (!chosenType?.product && newCatalog.hadPlans)) && newCatalog.plansEnabled) {
          const built = plansFromForm(newCatalog, selling);
          if (built.error) {
              showToast('error', 'Payment Plans', built.error);
              return;
          }
          paymentPlan = built.plans;
      } else if (isEditing && newCatalog.hadPlans) {
          paymentPlan = [];
      }

      // Auto-enrol needs to know how long the access lasts. The validity is
      // saved inside the item's other details, which are sent back whole.
      let enrolment = {};
      if (newCatalog.autoEnroll && !chosenType?.product) {
          const validTill = fromDateInput(newCatalog.validTill);
          const validForDays = Number(newCatalog.validForDays);
          if (!validTill && !(Number.isInteger(validForDays) && validForDays > 0)) {
              showToast('error', 'Enrolment', 'Enter the date access ends, or for how many days it lasts.');
              return;
          }
          enrolment = {
              autoEnroll: 1,
              otherDetails: { ...(newCatalog.otherDetails || {}), premiumValidTill: validTill, premiumValidForDays: validTill ? '' : String(validForDays) },
          };
      } else if (!isEditing || newCatalog.hadAutoEnroll) {
          enrolment = { autoEnroll: 0 };
      }

      const payload = {
          title,
          code,
          brief,
          ...(chosenType ? { type: chosenType.api } : {}),
          originalPrice: original,
          sellingPrice: selling,
          coursePage: String(newCatalog.pageUrl || '').trim(),
          displayImage: String(newCatalog.displayImage || '').trim(),
          ...mapping,
          // A new item with none sends nothing; an edit always sends the list, so a removed charge is removed.
          ...(isEditing || taxDetails.length ? { taxDetails } : {}),
          ...(paymentPlan ? { paymentPlan } : {}),
          ...enrolment,
      };

      setSaving(true);
      try {
          if (isEditing) {
              await updateCatalogItem(newCatalog.id, { ...payload, status: Number(newCatalog.status) === 1 ? 1 : 0 }, imageFile);
              showToast('success', 'Updated', 'Catalog item updated successfully.');
          } else {
              if (!addKeyRef.current) addKeyRef.current = newIdempotencyKey();
              await addCatalogItem(payload, imageFile, { idempotencyKey: addKeyRef.current });
              addKeyRef.current = null;
              showToast('success', 'Created', 'New catalog item created.');
          }
          setCatalogModalOpen(false);
          await loadCatalog();
      } catch (err) {
          // The key is kept only when there was no answer (connection lost, server fault): a retry is then the same request.
          const status = err?.response?.status ?? 0;
          if (status !== 0 && status < 500) addKeyRef.current = null;
          showToast('error', isEditing ? 'Update Failed' : 'Create Failed', apiErrorMessage(err, 'Could not save the catalog item.'));
      } finally {
          setSaving(false);
      }
  };

  return (
    <div className="data-table-page">
      <style>{`
      .cat-catalog-grid { display: flex; flex-wrap: wrap; justify-content: flex-start; align-items: flex-start; background-color: #f9f9f9; margin: 0 0 10px 0; gap: 20px; padding: 20px; }
      .cat-catalog-card { width: 100%; max-width: 300px; min-width: 240px; background-color: rgb(255, 255, 255); border-radius: 10px; overflow: hidden; text-align: center; flex: 1 0 0%; box-shadow: rgba(0, 0, 0, 0.1) 0px 4px 8px; transition: transform 0.3s; cursor: pointer; position: relative; display: flex; flex-direction: column; justify-content: flex-start; height: 410px; }
      .cat-catalog-card:hover { transform: scale(1.05); }
      .cat-catalog-image-container { position: relative; }
      .cat-catalog-image { width: 100%; height: 160px; object-fit: cover; }
      .cat-catalog-image-fallback { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; box-sizing: border-box; color: #90a4ae; font-size: 40px; background-color: #e9edf0; background-image: repeating-linear-gradient(45deg, rgba(148, 163, 184, 0.28) 0, rgba(148, 163, 184, 0.28) 10px, transparent 10px, transparent 20px); }
      .cat-catalog-image-fallback span { font-size: 12px; font-weight: 500; color: #78909c; }
      /* An inactive item: a badge, a greyed picture and muted text (still readable: #475569 on #f1f5f9 is over 6:1). */
      .cat-catalog-inactive-badge { position: absolute; top: 10px; right: 46px; z-index: 10; display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 5px; background: #334155; color: #fff; font-size: 12px; font-weight: 700; letter-spacing: 0.3px; text-transform: uppercase; }
      .cat-catalog-card.is-inactive { background-color: #f1f5f9; box-shadow: none; outline: 1px dashed #94a3b8; outline-offset: -1px; }
      .cat-catalog-card.is-inactive .cat-catalog-image { filter: grayscale(1); opacity: 0.55; }
      .cat-catalog-card.is-inactive .cat-catalog-title, .cat-catalog-card.is-inactive .cat-catalog-description, .cat-catalog-card.is-inactive .cat-catalog-meta, .cat-catalog-card.is-inactive .cat-catalog-price-selling, .cat-catalog-card.is-inactive .cat-catalog-price-original { color: #475569; }
      .cat-catalog-card.is-inactive .cat-catalog-badge, .cat-catalog-card.is-inactive .cat-catalog-discount-badge { filter: grayscale(1); }
      .cat-catalog-badge { position: absolute; top: 10px; left: 10px; padding: 5px 10px; font-size: 12px; font-weight: bold; border-radius: 5px; box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1); z-index: 10; }
      .cat-catalog-card.kebab-open:hover { transform: none; }
      .cat-kebab-container { position: absolute; top: 10px; right: 10px; z-index: 20; }
      .cat-kebab-button { width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border: none; border-radius: 8px; background: rgba(255, 255, 255, 0.92); color: #475569; font-size: 18px; cursor: pointer; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15); opacity: 0; visibility: hidden; transition: opacity 0.2s, visibility 0.2s, background 0.2s; }
      .cat-catalog-card:hover .cat-kebab-button, .cat-catalog-card.kebab-open .cat-kebab-button { opacity: 1; visibility: visible; }
      .cat-kebab-button:hover { background: #ffffff; color: #1e293b; }
      .cat-kebab-dropdown { position: absolute; top: calc(100% + 6px); right: 0; min-width: 190px; display: none; overflow: hidden; border: 1px solid #d9e2e7; border-radius: 8px; background: white; box-shadow: 0 12px 30px rgba(15, 23, 42, 0.18); }
      .cat-kebab-dropdown.active { display: block; }
      .cat-kebab-item { display: flex; width: 100%; align-items: center; gap: 10px; padding: 11px 14px; border: 0; background: transparent; color: #334155; cursor: pointer; font: inherit; font-size: 14px; text-align: left; }
      .cat-kebab-item:hover { background: #f8fafc; }
      .cat-kebab-item:disabled { color: #b0bec5; cursor: not-allowed; }
      .cat-kebab-item.danger-action { color: #b91c1c; }
      .cat-kebab-item.enable-action { color: #0f766e; }
      .cat-kebab-item i { font-size: 16px; width: 18px; text-align: center; }
      .cat-badge-admission { background-color: #e8f5e9; color: #2e7d32; }
      .cat-badge-official { background-color: #fff3e0; color: #e65100; }
      .cat-badge-offer { background-color: #fce4ec; color: #c2185b; }
      .cat-badge-merch { background-color: #ede7f6; color: #5e35b1; }
      .cat-product-note { margin: 0 0 14px; padding: 10px 12px; border-radius: 8px; background: #e7f5f7; color: #00505f; font-size: 13px; line-height: 1.5; }
      .cat-catalog-content { padding: 15px; flex-grow: 1; display: flex; flex-direction: column; justify-content: space-between; }
      .cat-catalog-title { font-size: 16px; font-weight: bold; color: #333; margin: 0 0 8px 0; line-height: 1.3em; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; text-align: left; }
      .cat-catalog-description { font-size: 14px; color: #666; margin: 0 0 12px 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; text-align: left; line-height: 1.4; }
      .cat-catalog-price-section { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; justify-content: flex-start; flex-wrap: wrap; }
      .cat-catalog-stock { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 12px; font-weight: 600; color: #15803d; }
      .cat-catalog-stock.is-out { color: #b91c1c; }
      .cat-catalog-stock.is-unmapped { color: #b45309; font-weight: 500; }
      .cat-map-note { margin: 0 0 12px; font-size: 13px; color: #59757b; display: flex; align-items: center; gap: 6px; }
      .cat-map-note:empty { display: none; }
      .cat-map-note.is-error { color: #b91c1c; }
      .cat-image-upload { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
      .cat-image-pick { cursor: pointer; margin: 0; }
      .cat-image-file { font-size: 13px; color: #33545b; display: inline-flex; align-items: center; gap: 8px; overflow-wrap: anywhere; }
      .cat-catalog-price-original { font-size: 14px; color: #999; text-decoration: line-through; }
      .cat-catalog-price-selling { font-size: 20px; font-weight: bold; color: #2e7d32; }
      .cat-catalog-discount-badge { background: #ff5722; color: white; padding: 3px 8px; border-radius: 4px; font-size: 11px; font-weight: bold; }
      .cat-catalog-admin-actions { display: flex; gap: 8px; padding: 10px 15px; background: #f5f5f5; border-top: 1px solid #e0e0e0; justify-content: center; }
      .cat-catalog-actions { display: flex; gap: 8px; }
      .cat-catalog-actions .cat-btn { padding: 6px 12px; font-size: 14px; border-radius: 5px; border: none; cursor: pointer; transition: all 0.2s; }
      .cat-btn-view { background: #006073; color: white; }
      .cat-btn-view:hover { background: #00505f; }
      .cat-btn-view:disabled { background: #b0bec5; cursor: not-allowed; }
      .cat-btn-edit { background: #2196F3; color: white; }
      .cat-btn-edit:hover { background: #1976D2; }
      .cat-btn-active { background: #9E9E9E; color: white; }
      .cat-btn-active:hover { background: #757575; }
      .cat-btn-inactive { background: #f44336; color: white; }
      .cat-btn-inactive:hover { background: #d32f2f; }
      .cat-catalog-meta { font-size: 11px; color: #999; text-align: left; margin-bottom: 8px; }
      .cat-empty-state { text-align: center; padding: 80px 20px; color: #666; }
      .cat-empty-state i { font-size: 64px; color: #ddd; margin-bottom: 20px; }
      .cat-empty-state h4 { color: #999; margin-bottom: 15px; font-size: 24px; }
      .cat-empty-state p { color: #bbb; font-size: 16px; line-height: 1.6; }
      .cat-modal-body { max-height: 70vh; overflow-y: auto; }
      .cat-skeleton-card { width: 100%; max-width: 300px; min-width: 240px; height: 410px; background: white; border-radius: 10px; overflow: hidden; box-shadow: 0 4px 8px rgba(0, 0, 0, 0.05); position: relative; flex: 1 0 0%; }
      .cat-skeleton-thumbnail { width: 100%; height: 160px; background: #f0f2f5; position: relative; overflow: hidden; }
      .cat-skeleton-shimmer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: linear-gradient(90deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.4) 50%, rgba(255, 255, 255, 0) 100%); animation: cat-shimmer 1.5s infinite; transform: translateX(-100%); }
      @keyframes cat-shimmer { 100% { transform: translateX(100%); } }
      .cat-skeleton-content { padding: 15px; display: flex; flex-direction: column; gap: 12px; flex-grow: 1; }
      .cat-skeleton-line { height: 14px; background: #f0f2f5; border-radius: 4px; position: relative; overflow: hidden; }
      .cat-skeleton-line.cat-title { height: 20px; width: 90%; margin-bottom: 5px; }
      .cat-skeleton-line.cat-short { width: 60%; }
      .cat-skeleton-line.cat-medium { width: 80%; }
      .cat-skeleton-line.cat-price { height: 24px; width: 40%; margin-top: 10px; }
      .cat-form-control { width: 100%; padding: 8px 12px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; box-sizing: border-box; }
      .cat-text-muted { color: #888; font-size: 12px; display: block; margin-top: 4px; }
      .cat-alert { padding: 15px; border-radius: 8px; }
      .cat-alert-warning { background: #fff3cd; border: 1px solid #ffeeba; }
      .cat-plan-ok { background: #d4edda; border: 1px solid #c3e6cb; }
      .cat-charge-add { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; }
      .cat-charge-add .ui-select { min-width: 260px; }
      .cat-charge-row { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(120px, 0.9fr) minmax(110px, 0.8fr) 36px; gap: 10px; align-items: center; margin: 12px 0; }
      .cat-charge-name { min-width: 0; font-size: 14px; font-weight: 600; color: #1e293b; }
      .cat-charge-name small { display: block; margin-top: 2px; font-size: 12px; font-weight: 400; color: #59757b; }
      .cat-charge-tag { display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #e7f5f7; color: #00505f; vertical-align: middle; }
      .cat-charge-tag.is-gone { background: #fff3cd; color: #856404; }
      .cat-charge-amount { text-align: right; font-size: 14px; font-weight: 600; color: #1e293b; font-variant-numeric: tabular-nums; }
      .cat-charge-error { grid-column: 1 / -1; margin: -6px 0 0; font-size: 12px; color: #b91c1c; }
      .cat-breakdown { margin-top: 14px; padding: 12px 14px; border: 1px solid #d5e3e6; border-radius: 8px; background: #f7fbfc; font-size: 14px; color: #1e293b; }
      .cat-breakdown-row { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; font-variant-numeric: tabular-nums; }
      .cat-breakdown-row.is-total { margin-top: 6px; padding-top: 8px; border-top: 1px solid #d5e3e6; font-weight: 700; }
      .cat-breakdown-note { margin: 8px 0 0; font-size: 12px; line-height: 1.5; color: #59757b; }
      @media (max-width: 720px) { .cat-charge-row { grid-template-columns: 1fr 1fr; } }
      .cat-plan-toggle { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; color: #1e293b; cursor: pointer; margin-bottom: 4px; }
      .cat-plan-toggle input { width: 16px; height: 16px; }
      .cat-plan-row { display: grid; grid-template-columns: 1.4fr 1fr 0.9fr 0.9fr 1.5fr 36px; gap: 10px; align-items: start; margin: 12px 0; }
      .cat-plan-remove { width: 36px; height: 40px; border: 1px solid #f1c7c7; border-radius: 6px; background: #fff5f5; color: #b91c1c; cursor: pointer; }
      .cat-plan-remove:disabled { opacity: 0.4; cursor: not-allowed; }
      @media (max-width: 720px) { .cat-plan-row { grid-template-columns: 1fr 1fr; } }
      `}</style>
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((c) => c.filter((t) => t.id !== id))} />

      {/* Page Header Section */}
      <div className="page-header-section">
         <div className="page-header-title-group">
            <span className="page-header-icon-box"><Icon className="fa fa-th-large" /></span>
            <div>
               <h2>Catalog Management</h2>
               <p>Manage catalog entries, pricing, status, and landing page metadata.</p>
            </div>
         </div>
         <button type="button" className="page-action-button" onClick={addNewCatalog}>
            <Icon className="ti ti-plus" /> Add New Catalog Item
         </button>
      </div>

      <div className="cat-stats-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '16px', marginBottom: '24px' }}>
         <div className="cat-stat-card" style={{ background: 'white', padding: '18px 20px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '16px', border: '1px solid #e6edf0' }}>
            <div className="cat-stat-icon cat-blue" style={{ width: '46px', height: '46px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, color: '#4f46e5', background: '#e7e9fd' }}>
               <Icon className="ti ti-layers" />
            </div>
            <div className="cat-stat-info" style={{ flex: 1 }}>
               <h3 style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', margin: 0, lineHeight: 1 }}>{summary.total}</h3>
               <p style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, margin: '4px 0 0' }}>Total Catalog Items</p>
            </div>
         </div>
         <div className="cat-stat-card" style={{ background: 'white', padding: '18px 20px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '16px', border: '1px solid #e6edf0' }}>
            <div className="cat-stat-icon cat-teal" style={{ width: '46px', height: '46px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, color: '#006073', background: '#e7f5f7' }}>
               <Icon className="ti ti-book" />
            </div>
            <div className="cat-stat-info" style={{ flex: 1 }}>
               <h3 style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', margin: 0, lineHeight: 1 }}>{summary.coursesExams}</h3>
               <p style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, margin: '4px 0 0' }}>Courses &amp; Exams</p>
            </div>
         </div>
         <div className="cat-stat-card" style={{ background: 'white', padding: '18px 20px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '16px', border: '1px solid #e6edf0' }}>
            <div className="cat-stat-icon cat-orange" style={{ width: '46px', height: '46px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, color: '#856404', background: '#fff3cd' }}>
               <Icon className="ti ti-package" />
            </div>
            <div className="cat-stat-info" style={{ flex: 1 }}>
               <h3 style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', margin: 0, lineHeight: 1 }}>{summary.products}</h3>
               <p style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, margin: '4px 0 0' }}>Books &amp; Materials</p>
            </div>
         </div>
         <div className="cat-stat-card" style={{ background: 'white', padding: '18px 20px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '16px', border: '1px solid #e6edf0' }}>
            <div className="cat-stat-icon cat-green" style={{ width: '46px', height: '46px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, color: '#155724', background: '#d4edda' }}>
               <Icon className="ti ti-check" />
            </div>
            <div className="cat-stat-info" style={{ flex: 1 }}>
               <h3 style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', margin: 0, lineHeight: 1 }}>{summary.active}</h3>
               <p style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, margin: '4px 0 0' }}>Active Items</p>
            </div>
         </div>
      </div>

      <div className="filter-bar">
         <div className="search-wrapper">
            <Icon className={`ti ${searchQuery ? 'ti-close' : 'ti-search'} search-icon`} onClick={() => setSearchQuery('')} aria-hidden="true" />
            <input type="text" className="search-input" placeholder="Search catalog items by title, code, or description..." value={searchQuery} onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }} />
         </div>

         <FilterDropdown
            label="All Types"
            ariaLabel="Filter by type"
            value={filterType}
            options={[
              { value: '', label: 'All Types' },
              ...CATALOG_TYPES.map((type) => ({ value: type.value, label: type.label })),
            ]}
            onChange={(value) => { setFilterType(value); setCurrentPage(1); }}
         />

         <FilterDropdown
            label="All Status"
            ariaLabel="Filter by status"
            value={filterStatus}
            options={[
              { value: '', label: 'All Status' },
              { value: '1', label: 'Active' },
              { value: '0', label: 'Inactive' },
            ]}
            onChange={(value) => { setFilterStatus(value); setCurrentPage(1); }}
         />
      </div>

      {isLoading ? (
          <div className="cat-catalog-grid">
             {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="cat-skeleton-card">
                   <div className="cat-skeleton-thumbnail"><div className="cat-skeleton-shimmer"></div></div>
                   <div className="cat-skeleton-content">
                      <div className="cat-skeleton-line cat-title"><div className="cat-skeleton-shimmer"></div></div>
                      <div className="cat-skeleton-line cat-medium"><div className="cat-skeleton-shimmer"></div></div>
                      <div className="cat-skeleton-line cat-short"><div className="cat-skeleton-shimmer"></div></div>
                      <div className="cat-skeleton-line cat-price"><div className="cat-skeleton-shimmer"></div></div>
                   </div>
                </div>
             ))}
          </div>
      ) : loadError ? (
          <div className="cat-empty-state">
             <Icon className="ti ti-alert" />
             <h4>Could not load the catalog</h4>
             <p>{loadError}</p>
             <button type="button" className="page-action-button" style={{ marginTop: '16px' }} onClick={loadCatalog}>
                <Icon className="ti ti-reload" /> Retry
             </button>
          </div>
      ) : filtered.length > 0 ? (
          <>
             <div className="cat-catalog-grid" ref={kebabRef}>
                {paginatedCatalog.map(item => (
                   <div key={item.id} className={`cat-catalog-card ${item.status === 1 ? '' : 'is-inactive'} ${activeKebabId === item.id ? 'kebab-open' : ''}`}>
                      <div className="cat-catalog-image-container">
                         <a href={item.pageUrl || undefined} target="_blank" rel="noreferrer">
                            {item.displayImage && !failedImages[item.id] ? (
                               <img
                                  src={item.displayImage}
                                  alt={item.title}
                                  className="cat-catalog-image"
                                  onError={() => setFailedImages((prev) => ({ ...prev, [item.id]: true }))}
                               />
                            ) : (
                               <div className="cat-catalog-image cat-catalog-image-fallback" aria-label="Invalid or no image">
                                  <Icon className="ti ti-photo" />
                                  <span>Invalid or no image</span>
                               </div>
                            )}
                         </a>
                         <span className={`cat-catalog-badge ${getBadgeClass(item)}`}>{item.type}</span>
                         {item.status === 1 ? null : <span className="cat-catalog-inactive-badge" title="Not offered for sale until it is enabled again"><Icon className="ti ti-power-off" /> Inactive</span>}

                         <div className="cat-kebab-container">
                            <button
                               type="button"
                               className="cat-kebab-button"
                               title="Actions"
                               onClick={(e) => { e.stopPropagation(); setActiveKebabId(activeKebabId === item.id ? null : item.id); }}
                            >
                               <Icon className="ti ti-more-alt" />
                            </button>
                            <div className={`cat-kebab-dropdown ${activeKebabId === item.id ? 'active' : ''}`}>
                               <button
                                  type="button"
                                  className="cat-kebab-item"
                                  disabled={!item.pageUrl}
                                  onClick={(e) => { e.stopPropagation(); setActiveKebabId(null); window.open(item.pageUrl, '_blank', 'noopener,noreferrer'); }}
                               >
                                  <Icon className="ti ti-eye" />
                                  <span>View Listing Page</span>
                               </button>
                               <button
                                  type="button"
                                  className="cat-kebab-item"
                                  onClick={(e) => { e.stopPropagation(); setActiveKebabId(null); editCatalog(item); }}
                               >
                                  <Icon className="ti ti-pencil" />
                                  <span>Edit</span>
                               </button>
                               <button
                                  type="button"
                                  className={`cat-kebab-item ${item.status === 1 ? 'danger-action' : 'enable-action'}`}
                                  onClick={(e) => { e.stopPropagation(); setActiveKebabId(null); toggleCatalogStatus(item); }}
                               >
                                  <Icon className={`ti ${item.status === 1 ? 'ti-power-off' : 'ti-reload'}`} />
                                  <span>{item.status === 1 ? 'Disable' : 'Enable'}</span>
                               </button>
                            </div>
                         </div>
                      </div>

                      <div className="cat-catalog-content">
                         <div>
                            <h3 className="cat-catalog-title">{item.title}</h3>
                            <p className="cat-catalog-description">{item.brief}</p>
                            <div className="cat-catalog-meta">{item.code} • {item.type}</div>
                            {item.inventoryItemName ? (
                               <div className={`cat-catalog-stock ${Number(item.inventoryStock) > 0 ? '' : 'is-out'}`} title="What it ships from inventory">
                                  <Icon className="ti ti-archive" /> {item.inventoryItemName}{item.inventoryVariantName ? ` (${item.inventoryVariantName})` : ''} · {Number(item.inventoryStock) > 0 ? `${Number(item.inventoryStock).toLocaleString(instituteLocale())} in stock` : 'Out of stock'}
                               </div>
                            ) : null}
                            {catalogType(item.typeValue)?.product && !item.inventoryItemName ? (
                               <div className="cat-catalog-stock is-unmapped" title="Edit the item and choose what it ships from inventory"><Icon className="ti ti-alert" /> Not mapped to inventory</div>
                            ) : null}
                         </div>
                         <div className="cat-catalog-price-section">
                            {item.originalPaise > item.sellingPaise && (
                               <span className="cat-catalog-price-original">{formatMoney(item.originalPaise, { currency: item.currency })}</span>
                            )}
                            <span className="cat-catalog-price-selling">{formatMoney(item.sellingPaise, { currency: item.currency })}</span>
                            {item.originalPaise > item.sellingPaise && (
                               <span className="cat-catalog-discount-badge">{getDiscountPercentage(item)}% OFF</span>
                            )}
                         </div>
                      </div>
                   </div>
                ))}
             </div>

             <div className="pagination-container">
                <div className="pagination-info">
                   <span>Showing {getPageRange()} of {filtered.length} items</span>
                </div>
                <div className="pagination-controls">
                   <button className="pagination-btn" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1}>
                      <Icon className="ti ti-angle-left" /> Previous
                   </button>
                   {getPagesArray().map(page => (
                      <button key={page} className={`pagination-btn ${page === currentPage ? 'active' : ''}`} onClick={() => setCurrentPage(page)}>{page}</button>
                   ))}
                   <button className="pagination-btn" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage >= totalPages}>
                      Next <Icon className="ti ti-angle-right" />
                   </button>
                </div>
             </div>
          </>
      ) : (
          <div className="cat-empty-state">
             <Icon className="ti ti-shopping-cart" />
             <h4>No Catalog Items Found</h4>
             {searchQuery || filterType || filterStatus !== '' ? (
                 <p>No catalog items match your current search criteria or filters. <a href="#!" onClick={() => { setSearchQuery(''); setFilterType(''); setFilterStatus(''); }}>Clear all filters</a> to see all items.</p>
             ) : (
                 <p>No catalog items have been created yet. <a href="#!" onClick={addNewCatalog}>Create your first catalog item</a> to get started.</p>
             )}
          </div>
      )}

      {/* New / Edit Catalog Item modal — standard legacy-modal design (matches Create New Batch). */}
      <div className={`legacy-modal-backdrop is-drawer ${catalogModalOpen ? 'active' : ''}`} onClick={closeCatalogModal}>
         <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="legacy-modal-header">
               <h3>{isEditing ? 'Edit Catalog Item' : 'New Catalog Item'}</h3>
               <button type="button" className="legacy-modal-close" onClick={closeCatalogModal}>
                  <Icon className="ti ti-close" />
               </button>
            </div>
            <form className="catalog-modal-form form-modal" onSubmit={(event) => { event.preventDefault(); saveCatalog(); }}>
               <div className="legacy-modal-body">
                  <div className="asset-form-section">
                     <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Basic Information</div>
                     {formIsProduct && (
                     <p className="cat-product-note">
                        <Icon className="ti ti-package" /> Shown in the app under Explore &gt; Books &amp; Materials with this title, description and image, and delivered to the buyer's billing address.
                     </p>
                     )}
                     <div className="asset-form-grid basic-grid">
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="text" className="float-control" placeholder=" " value={newCatalog.title || ''} onChange={e => setNewCatalog({ ...newCatalog, title: e.target.value })} />
                              <span className="float-label">Title <span className="req">*</span></span>
                           </div>
                           <span className="field-hint">{formIsProduct ? 'Product name shown in the app.' : 'Main title of the catalog item.'}</span>
                        </label>
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="text" className="float-control" placeholder=" " value={newCatalog.code || ''} onChange={e => setNewCatalog({ ...newCatalog, code: e.target.value, codeTouched: true })} />
                              <span className="float-label">Title Code <span className="req">*</span></span>
                           </div>
                           <span className="field-hint">{isEditing ? 'Unique identifier.' : 'Filled with the next code for the type (CR0001, M001, CB001); you can change it.'}</span>
                        </label>
                        <label className="field-cell full-span">
                           <div className="float-field float-textarea">
                              <textarea className="float-control" placeholder=" " value={newCatalog.brief || ''} onChange={e => setNewCatalog({ ...newCatalog, brief: e.target.value })} />
                              <span className="float-label">Brief Description <span className="req">*</span></span>
                           </div>
                        </label>
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="text" className="float-control" placeholder=" " maxLength={120} value={newCatalog.pageUrl || ''} onChange={e => setNewCatalog({ ...newCatalog, pageUrl: e.target.value })} />
                              <span className="float-label">Page URL</span>
                           </div>
                           <span className="field-hint">The website page that features this item. No two items share one.</span>
                        </label>
                        <label className="field-cell">
                           <div className="float-field float-always">
                              <Select className="float-control" value={formTypeValue} onChange={e => changeType(e.target.value)}>
                                 {formTypeValue === '' && <option value="">{newCatalog.typeLabel || '—'}</option>}
                                 {CATALOG_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                              </Select>
                              <span className="float-label">Type <span className="req">*</span></span>
                           </div>
                        </label>
                        {isEditing && (
                        <label className="field-cell">
                           <div className="float-field float-always">
                              <Select className="float-control" value={newCatalog.status} onChange={e => setNewCatalog({ ...newCatalog, status: Number(e.target.value) })}>
                                 <option value="1">Active</option>
                                 <option value="0">Inactive</option>
                              </Select>
                              <span className="float-label">Status</span>
                           </div>
                        </label>
                        )}
                     </div>
                  </div>

                  <div className="asset-form-section">
                     <div className="asset-form-section-title"><Icon className="ti ti-link" /> What It Sells</div>
                     <p className="cat-map-note">
                        {formTypeValue === '1' ? 'The course the buyer gets access to.' : null}
                        {formTypeValue === '2' ? 'The test series the buyer gets access to.' : null}
                        {formIsProduct ? 'The inventory item that is shipped. Its stock goes down when the delivery order is dispatched.' : null}
                     </p>
                     {!mapOptions ? <p className="cat-map-note"><Icon className="ti ti-reload" /> Loading the lists…</p> : null}
                     {mapOptions?.error ? <p className="cat-map-note is-error"><Icon className="ti ti-alert" /> {mapOptions.error}</p> : null}
                     {mapOptions && formTypeValue === '1' ? (
                     <div className="asset-form-grid basic-grid">
                        <label className="field-cell full-span">
                           <div className="float-field float-always">
                              <Select className="float-control" value={newCatalog.courseBundleId || ''} onChange={e => setNewCatalog({ ...newCatalog, courseBundleId: e.target.value })}>
                                 <option value="">Not mapped to a course</option>
                                 {newCatalog.courseBundleId && !mapOptions.bundles.some((bundle) => String(bundle.id) === String(newCatalog.courseBundleId)) ? <option value={newCatalog.courseBundleId}>Course #{newCatalog.courseBundleId}</option> : null}
                                 {mapOptions.bundles.map((bundle) => <option key={bundle.id} value={bundle.id}>{bundle.title || `Course #${bundle.id}`}{bundle.status && bundle.status !== 'Active' ? ` (${bundle.status})` : ''}</option>)}
                              </Select>
                              <span className="float-label">Course</span>
                           </div>
                        </label>
                     </div>
                     ) : null}
                     {mapOptions && formTypeValue === '2' ? (
                     <div className="asset-form-grid basic-grid">
                        <label className="field-cell full-span">
                           <div className="float-field float-always">
                              <Select className="float-control" value={newCatalog.examSeriesId || ''} onChange={e => setNewCatalog({ ...newCatalog, examSeriesId: e.target.value })}>
                                 <option value="">Not mapped to a test series</option>
                                 {newCatalog.examSeriesId && !mapOptions.series.some((series) => String(series.id) === String(newCatalog.examSeriesId)) ? <option value={newCatalog.examSeriesId}>Series #{newCatalog.examSeriesId}</option> : null}
                                 {mapOptions.series.map((series) => (
                                    <option key={series.id} value={series.id}>
                                       {series.name || series.displayKey || `Series #${series.id}`} · {series.examCount} {Number(series.examCount) === 1 ? 'exam' : 'exams'}{series.products?.length ? ` · sold as ${series.products.map((product) => product.code).join(', ')}` : ''}
                                    </option>
                                 ))}
                              </Select>
                              <span className="float-label">Test Series</span>
                           </div>
                        </label>
                     </div>
                     ) : null}
                     {mapOptions && formIsProduct ? (() => {
                        const stockType = catalogType(formTypeValue)?.inventory;
                        const choices = mapOptions.inventory.filter((entry) => entry.type === stockType);
                        const stocked = choices.find((entry) => String(entry.id) === String(newCatalog.inventoryItemId));
                        return (
                        <div className="asset-form-grid basic-grid">
                           <label className="field-cell">
                              <div className="float-field float-always">
                                 <Select className="float-control" value={newCatalog.inventoryItemId || ''} onChange={e => setNewCatalog({ ...newCatalog, inventoryItemId: e.target.value, inventoryVariantId: '' })}>
                                    <option value="">Not mapped to inventory</option>
                                    {choices.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {Number(entry.stock).toLocaleString(instituteLocale())} in stock{entry.status === 'inactive' ? ' (inactive)' : ''}</option>)}
                                 </Select>
                                 <span className="float-label">Inventory Item</span>
                              </div>
                              <span className="field-hint">{choices.length === 0 ? 'Nothing of this type is in Inventory yet. Add it there first.' : 'Add or count items in Commerce → Inventory.'}</span>
                           </label>
                           {stocked && stocked.variants.length > 0 ? (
                           <label className="field-cell">
                              <div className="float-field float-always">
                                 <Select className="float-control" value={newCatalog.inventoryVariantId || ''} onChange={e => setNewCatalog({ ...newCatalog, inventoryVariantId: e.target.value })}>
                                    <option value="">Choose…</option>
                                    {stocked.variants.map((variant) => <option key={variant.id} value={variant.id}>{variant.name} · {Number(variant.stock).toLocaleString(instituteLocale())} in stock</option>)}
                                 </Select>
                                 <span className="float-label">{stocked.variantLabel || 'Variant'} <span className="req">*</span></span>
                              </div>
                              <span className="field-hint">One catalog item sells one variant.</span>
                           </label>
                           ) : null}
                        </div>
                        );
                     })() : null}
                  </div>

                  <div className="asset-form-section">
                     <div className="asset-form-section-title"><Icon className="ti ti-photo" /> Display Image</div>
                     <div style={{ display: 'flex', gap: '20px', alignItems: 'flex-start' }}>
                        <div style={{ width: '150px', height: '100px', background: '#f5f5f5', border: '1px dashed #ccc', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                           {imagePreview || newCatalog.displayImage ? <img src={imagePreview || newCatalog.displayImage} alt="Preview" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /> : <Icon className="ti ti-image" style={{ fontSize: '32px', color: '#ccc' }} />}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                           <div className="cat-image-upload">
                              <label className="legacy-btn legacy-btn-default cat-image-pick">
                                 <Icon className="ti ti-cloud-upload" /> {imageFile ? 'Choose Another Image' : 'Upload Image'}
                                 <input type="file" accept={IMAGE_TYPES.join(',')} style={{ display: 'none' }} onChange={(event) => { chooseImage(event.target.files?.[0]); event.target.value = ''; }} />
                              </label>
                              {imageFile ? (
                                 <span className="cat-image-file">{imageFile.name} <button type="button" className="opc-link" onClick={clearImage}>Remove</button></span>
                              ) : <span className="field-hint">JPG, PNG or WebP, up to 5 MB. Stored on Bunny when you save.</span>}
                           </div>
                           <label className="field-cell" style={{ marginTop: 10 }}>
                              <div className="float-field">
                                 <input type="text" className="float-control" placeholder=" " value={newCatalog.displayImage || ''} disabled={Boolean(imageFile)} onChange={e => setNewCatalog({ ...newCatalog, displayImage: e.target.value })} />
                                 <span className="float-label">{imageFile ? 'Image URL (replaced by the upload)' : 'Or paste a direct image URL'}</span>
                              </div>
                           </label>
                        </div>
                     </div>
                  </div>

                  <div className="asset-form-section">
                     <div className="asset-form-section-title"><Icon className="ti ti-tag" /> Pricing Information</div>
                     <div className="asset-form-grid config-grid">
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="number" className="float-control" placeholder=" " min="0" step="any" value={newCatalog.originalPrice ?? ''} onChange={e => setNewCatalog({ ...newCatalog, originalPrice: e.target.value })} />
                              <span className="float-label">Original Price ({currencySymbol()}) <span className="req">*</span></span>
                           </div>
                        </label>
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="number" className="float-control" placeholder=" " min="0" step="any" value={newCatalog.sellingPrice ?? ''} onChange={e => setNewCatalog({ ...newCatalog, sellingPrice: e.target.value })} />
                              <span className="float-label">Selling Price ({currencySymbol()}) <span className="req">*</span></span>
                           </div>
                        </label>
                        <label className="field-cell">
                           <div className="float-field float-always">
                              <input type="text" className="float-control" value={`${calculateDiscountPercentageForNew()}%`} disabled />
                              <span className="float-label">Discount Percentage</span>
                           </div>
                        </label>
                     </div>
                     <div className="cat-alert cat-alert-warning" style={{ marginTop: '15px' }}>
                        <strong style={{ color: '#856404' }}>💡 Pricing Preview:</strong><br />
                        {formOriginalPaise !== null && formSellingPaise !== null ? (
                           <span style={{ color: '#856404' }}>
                              Original: <span style={{ textDecoration: 'line-through' }}>{formatMoney(formOriginalPaise)}</span>
                              → Selling: <strong>{formatMoney(formSellingPaise)}</strong>
                              {formOriginalPaise > formSellingPaise && ` (Save ${formatMoney(formOriginalPaise - formSellingPaise)})`}
                           </span>
                        ) : (
                           <span style={{ color: '#856404' }}>Enter prices to see preview</span>
                        )}
                     </div>
                  </div>

                  <div className="asset-form-section" data-testid="catalog-charges">
                     <div className="asset-form-section-title"><Icon className="ti ti-receipt" /> Taxes &amp; Extras</div>
                     <p className="cat-map-note">Added on top of the selling price. The charge types offered here are set in Settings → Catalog.</p>
                     <div className="cat-charge-add">
                        <Select value="" onChange={e => addCharge(e.target.value)} disabled={addableCharges.length === 0} aria-label="Add a tax or extra">
                           <option value="">{addableCharges.length ? 'Add a tax or extra…' : (offeredCharges.length ? 'Every charge type is already added' : 'No charge types are set up in Settings')}</option>
                           {addableCharges.map((type) => (
                              <option key={type.code} value={type.code}>{type.label} ({type.type === 'TAX' ? 'Tax' : 'Extra'}, {chargeValueText(type.mode, type.defaultValue)})</option>
                           ))}
                        </Select>
                     </div>
                     {formCharges.map((charge) => {
                        const percent = charge.mode === 'PERCENTAGE';
                        const problem = chargeInputError(charge.mode, charge.valueText, charge.label);
                        const line = formBreakdown?.charges.find((entry) => entry.code === charge.code);
                        return (
                           <div className="cat-charge-row" key={charge.code} data-charge={charge.code}>
                              <div className="cat-charge-name">
                                 {charge.label}
                                 <span className="cat-charge-tag">{charge.type === 'TAX' ? 'Tax' : 'Extra'}</span>
                                 {!isOffered(charge) && settings ? <span className="cat-charge-tag is-gone" title="This charge type was removed or switched off in Settings. The item keeps it until you remove it here.">No longer offered</span> : null}
                                 <small>{charge.code} · {percent ? 'a percentage of the price' : 'a flat amount per order line'}</small>
                              </div>
                              <label className="field-cell">
                                 <div className="float-field">
                                    <input type="text" inputMode="decimal" className="float-control" placeholder=" " value={charge.valueText} onChange={e => setChargeValue(charge.code, e.target.value)} aria-label={`${charge.label} ${percent ? 'percentage' : 'amount'}`} />
                                    <span className="float-label">{percent ? 'Rate (%)' : `Amount (${currencySymbol()})`}</span>
                                 </div>
                              </label>
                              <div className="cat-charge-amount">{line ? formatMoney(line.amount) : '—'}</div>
                              <button type="button" className="cat-plan-remove" onClick={() => removeCharge(charge.code)} title={`Remove ${charge.label}`} aria-label={`Remove ${charge.label}`}>
                                 <Icon className="ti ti-trash" />
                              </button>
                              {problem ? <p className="cat-charge-error">{problem}</p> : null}
                           </div>
                        );
                     })}
                     <div className="cat-breakdown" data-testid="catalog-price-breakdown">
                        {formBreakdown ? (
                           <>
                              <div className="cat-breakdown-row"><span>Selling price</span><span>{formatMoney(formBreakdown.sellingPrice)}</span></div>
                              {formBreakdown.charges.map((line) => (
                                 <div className="cat-breakdown-row" key={line.code}><span>{line.label} ({chargeValueText(line.mode, line.value)})</span><span>+ {formatMoney(line.amount)}</span></div>
                              ))}
                              <div className="cat-breakdown-row is-total"><span>Customer pays</span><span>{formatMoney(formBreakdown.total)}</span></div>
                           </>
                        ) : (
                           <span>Enter the selling price{formCharges.length ? ' and a value for every charge' : ''} to see what a customer pays.</span>
                        )}
                        <p className="cat-breakdown-note">
                           Prices are tax-exclusive: the selling price does not include these charges, they are added on top of it.
                           This is one unit bought on its own. A percentage is charged on the price after any voucher or discount, rounded to the nearest paisa;
                           a flat amount is added once per order line, whatever the quantity.
                        </p>
                     </div>
                  </div>

                  {!formIsProduct && (
                  <div className="asset-form-section">
                     <div className="asset-form-section-title"><Icon className="ti ti-user" /> Enrolment</div>
                     <label className="cat-plan-toggle">
                        <input type="checkbox" checked={Boolean(newCatalog.autoEnroll)} onChange={e => setNewCatalog({ ...newCatalog, autoEnroll: e.target.checked })} />
                        <span>Enrol automatically after payment</span>
                     </label>
                     <span className="field-hint">
                        {newCatalog.autoEnroll
                           ? 'The buyer gets access as soon as the payment succeeds, until the date below or for the number of days given.'
                           : formIsProduct
                              ? 'Off: the payment is recorded and the item is delivered. Leave it off for books and merchandise.'
                              : 'Off: the payment is recorded, and the team enrols the buyer by hand.'}
                     </span>
                     {newCatalog.autoEnroll && (
                     <div className="asset-form-grid config-grid" style={{ marginTop: '14px' }}>
                        <label className="field-cell">
                           <div className="float-field float-always">
                              <input type="date" className="float-control" value={newCatalog.validTill || ''} onChange={e => setNewCatalog({ ...newCatalog, validTill: e.target.value })} />
                              <span className="float-label">Access ends on</span>
                           </div>
                           <span className="field-hint">The same date for every buyer.</span>
                        </label>
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="number" className="float-control" placeholder=" " min="1" step="1" value={newCatalog.validForDays ?? ''} disabled={Boolean(newCatalog.validTill)} onChange={e => setNewCatalog({ ...newCatalog, validForDays: e.target.value })} />
                              <span className="float-label">Or access lasts (days)</span>
                           </div>
                           <span className="field-hint">Counted from the day of payment. Used when no end date is set.</span>
                        </label>
                     </div>
                     )}
                  </div>
                  )}

                  {/* Payment plans are for courses. An item of another type that already has them keeps the section, so they can be seen and removed. */}
                  {(formTypeValue === '1' || (!formIsProduct && newCatalog.hadPlans)) && (
                  <div className="asset-form-section">
                     <div className="asset-form-section-title"><Icon className="ti ti-wallet" /> Payment Plans</div>
                     <label className="cat-plan-toggle">
                        <input type="checkbox" checked={Boolean(newCatalog.plansEnabled)} onChange={e => setNewCatalog({ ...newCatalog, plansEnabled: e.target.checked })} />
                        <span>Allow payment in instalments</span>
                     </label>
                     <span className="field-hint">
                        {newCatalog.plansEnabled
                           ? 'The buyer chooses Full Payment or Installments in the cart. The registration fee is paid at checkout; the instalments below are paid later.'
                           : 'Off: the buyer pays the full selling price at checkout.'}
                     </span>

                     {newCatalog.plansEnabled && (
                     <>
                        <div className="asset-form-grid config-grid" style={{ marginTop: '14px' }}>
                           <label className="field-cell">
                              <div className="float-field">
                                 <input type="number" className="float-control" placeholder=" " min="0" step="any" value={newCatalog.registrationFee ?? ''} onChange={e => setNewCatalog({ ...newCatalog, registrationFee: e.target.value })} />
                                 <span className="float-label">Registration Fee ({currencySymbol()}) <span className="req">*</span></span>
                              </div>
                              <span className="field-hint">Paid at checkout.</span>
                           </label>
                        </div>

                        {formInstalments.map((row, index) => (
                        <div className="cat-plan-row" key={index}>
                           <label className="field-cell">
                              <div className="float-field">
                                 <input type="text" className="float-control" placeholder=" " maxLength={60} value={row.label} onChange={e => setInstalment(index, { label: e.target.value })} />
                                 <span className="float-label">Label</span>
                              </div>
                           </label>
                           <label className="field-cell">
                              <div className="float-field">
                                 <input type="number" className="float-control" placeholder=" " min="0" step="any" value={row.amount} onChange={e => setInstalment(index, { amount: e.target.value })} />
                                 <span className="float-label">Amount ({currencySymbol()}) <span className="req">*</span></span>
                              </div>
                           </label>
                           <label className="field-cell">
                              <div className="float-field">
                                 <input type="number" className="float-control" placeholder=" " min="0" step="1" value={row.days} onChange={e => setInstalment(index, { days: e.target.value })} />
                                 <span className="float-label">Due in (days) <span className="req">*</span></span>
                              </div>
                           </label>
                           <label className="field-cell">
                              <div className="float-field float-always">
                                 <Select className="float-control" value={row.direction} onChange={e => setInstalment(index, { direction: e.target.value })}>
                                    <option value="after">after</option>
                                    <option value="before">before</option>
                                 </Select>
                                 <span className="float-label">When</span>
                              </div>
                           </label>
                           <label className="field-cell">
                              <div className="float-field float-always">
                                 <Select className="float-control" value={row.reference} onChange={e => setInstalment(index, { reference: e.target.value })}>
                                    {DUE_REFERENCES.map((ref) => <option key={ref.value} value={ref.value}>{ref.label}</option>)}
                                 </Select>
                                 <span className="float-label">Counted from</span>
                              </div>
                           </label>
                           <button
                              type="button"
                              className="cat-plan-remove"
                              title="Remove instalment"
                              aria-label={`Remove ${row.label || `instalment ${index + 1}`}`}
                              disabled={formInstalments.length === 1}
                              onClick={() => setNewCatalog({ ...newCatalog, instalments: formInstalments.filter((_, i) => i !== index) })}
                           >
                              <Icon className="ti ti-trash" />
                           </button>
                        </div>
                        ))}

                        <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setNewCatalog({ ...newCatalog, instalments: [...formInstalments, emptyInstalment(formInstalments.length + 1)] })}>
                           <Icon className="ti ti-plus" /> Add instalment
                        </button>

                        <div className={`cat-alert ${plansMatch ? 'cat-plan-ok' : 'cat-alert-warning'}`} style={{ marginTop: '15px' }}>
                           <span style={{ color: plansMatch ? '#155724' : '#856404' }}>
                              Registration fee + instalments: <strong>{formatMoney(plansTotal)}</strong>
                              {plansMatch ? ' — matches the selling price.' : ` — must equal the selling price (${formatMoney(formSellingPaise ?? 0)}).`}
                           </span>
                           {formInstalments.some((row) => row.reference === 'DOC') && (
                              <span style={{ display: 'block', marginTop: '6px', color: '#856404' }}>
                                 An instalment counted from the date of commencement needs the course's commencement date in its details.
                              </span>
                           )}
                        </div>
                     </>
                     )}
                  </div>
                  )}
               </div>
               <div className="legacy-modal-footer">
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={closeCatalogModal} disabled={saving}>Cancel</button>
                  <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
                     {saving ? 'Saving…' : isEditing ? 'Update Catalog Item' : 'Create Catalog Item'}
                  </button>
               </div>
            </form>
         </div>
      </div>

      {/* Status Toggle confirmation — standard legacy-confirm design. */}
      <div className={`legacy-modal-backdrop ${statusToggleModalOpen ? 'active' : ''}`} onClick={() => setStatusToggleModalOpen(false)}>
         <div className="legacy-modal-dialog legacy-confirm" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className={`legacy-modal-header ${selectedItemForToggle.status === 1 ? 'legacy-danger-header' : ''}`}>
               <h3>{selectedItemForToggle.status === 1 ? 'Disable Catalog Item' : 'Enable Catalog Item'}</h3>
               <button type="button" className="legacy-modal-close" onClick={() => setStatusToggleModalOpen(false)}>
                  <Icon className="ti ti-close" />
               </button>
            </div>
            <div className="legacy-modal-body">
               <p>
                  {selectedItemForToggle.status === 1
                     ? `Do you want to disable "${selectedItemForToggle.title || 'this catalog item'}"? It will become unavailable for users to purchase.`
                     : `Do you want to enable "${selectedItemForToggle.title || 'this catalog item'}" again? Users will be able to purchase it.`}
               </p>
            </div>
            <div className="legacy-modal-footer">
               <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setStatusToggleModalOpen(false)}>Cancel</button>
               <button type="button" className={`legacy-btn ${selectedItemForToggle.status === 1 ? 'legacy-btn-danger' : 'legacy-btn-success'}`} onClick={confirmToggleStatus} disabled={saving}>
                  <Icon className={`ti ${selectedItemForToggle.status === 1 ? 'ti-power-off' : 'ti-reload'}`} />
                  {selectedItemForToggle.status === 1 ? 'Disable Item' : 'Enable Item'}
               </button>
            </div>
         </div>
      </div>
    </div>
  );
}
