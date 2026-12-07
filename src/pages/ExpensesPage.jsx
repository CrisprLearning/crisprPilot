import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { linkedDateRange } from '../lib/linkedFilters';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { confirmDialog } from '../components/DialogHost';
import { ExpenseDrawer, ExpenseStatusPill, PayExpenseDrawer, fmtExpenseDay } from '../components/ExpensePanels';
import VendorsTab from '../components/expenses/VendorsTab';
import PettyCashTab from '../components/expenses/PettyCashTab';
import ProfitTab from '../components/expenses/ProfitTab';
import CategoriesTab from '../components/expenses/CategoriesTab';
import { RowMenu, StatCards, TabHeaderActions, actionLabel, exportStamp } from '../components/expenses/shared';
import { apiError } from '../lib/api';
import { exportMoneyNote, formatMoney, paiseToRupeesNumber } from '../lib/money';
import { deleteExpense, exportExpenses, expenseStatusMeta, getExpenseOptions, listExpenses } from '../lib/expensesApi';
import { downloadXlsx } from '../lib/xlsxExport';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import './OrdersPage.css';
import '../components/RefundPanels.css';
import './ExpensesPage.css';
import '../components/sectionTabs.css';

// Commerce → Expenses (crispr-api /api/admin/expenses, src/lib/expensesApi.js).
// One screen with five tabs: the expenses, the vendors and their bills, the
// petty cash of each centre, the profit view and the expense categories.
// Everyone who can open the screen reads the first three; adding and changing
// needs expenses.manage, petty cash entries expenses.pettyCash.manage, and the
// profit view expenses.profit.view.

const STATUS_OPTIONS = [
  { value: '', label: 'All Payment States' },
  { value: 'paid', label: 'Paid' },
  { value: 'open', label: 'Not fully paid' },
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'partial', label: 'Part paid' },
  { value: 'overdue', label: 'Overdue' },
];

const NO_FILTERS = { q: '', from: '', to: '', categoryIds: '', locationIds: '', vendorIds: '', batchIds: '', status: '' };

function getPageNumbers(current, total) {
  const max = 5;
  let start = Math.max(1, current - Math.floor(max / 2));
  const end = Math.min(total, start + max - 1);
  if (end - start + 1 < max) start = Math.max(1, end - max + 1);
  const pages = [];
  for (let p = start; p <= end; p += 1) pages.push(p);
  return pages;
}

export default function ExpensesPage() {
  const { can } = usePermission();
  const canManage = can(PERMS.EXPENSES_MANAGE);
  const canPettyCash = can(PERMS.EXPENSES_PETTY_CASH_MANAGE);
  const canProfit = can(PERMS.EXPENSES_PROFIT_VIEW);

  const [tab, setTab] = useState('expenses');
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [optionsKey, setOptionsKey] = useState(0);
  // Set by another tab to open the expense list already narrowed (a vendor's bills).
  // A link (the Daily Digest's) can open the list on a day: ?from=…&to=…
  const [preset, setPreset] = useState(() => { const range = linkedDateRange(); return range ? { ...NO_FILTERS, ...range } : null; });
  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  // Where the open tab draws its actions: inside the page header.
  const [headerSlot, setHeaderSlot] = useState(null);

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), 6000);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError('');
    getExpenseOptions({ signal: controller.signal })
      .then(setOptions)
      .catch((error) => { if (!controller.signal.aborted) setOptionsError(apiError(error, 'Could not load the expense categories and centres.').message); });
    return () => controller.abort();
  }, [optionsKey]);

  const reloadOptions = useCallback(() => setOptionsKey((key) => key + 1), []);

  const tabs = [
    { value: 'expenses', label: 'Expenses', icon: 'ti-receipt' },
    { value: 'vendors', label: 'Vendors and Bills', icon: 'ti-truck' },
    { value: 'pettyCash', label: 'Petty Cash', icon: 'ti-wallet' },
    ...(canProfit ? [{ value: 'profit', label: 'Profit', icon: 'ti-bar-chart' }] : []),
    { value: 'categories', label: 'Categories', icon: 'ti-tag' },
  ];

  function showVendorBills(vendor) {
    setPreset({ ...NO_FILTERS, vendorIds: String(vendor.id), status: vendor.outstanding > 0 ? 'open' : '' });
    setTab('expenses');
  }

  return (
    <section className="orders-page refunds-page commerce-reports-page expenses-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-receipt" /></span>
          <div>
            <h2>Expenses</h2>
            <p>What the institute spends, what it owes its vendors, the petty cash of each centre, and the profit left after the costs.</p>
          </div>
        </div>
        <div className="exp-header-slot" ref={setHeaderSlot} />
      </div>

      <div className="section-tabs" role="tablist" aria-label="Expenses sections">
        {tabs.map((item) => (
          <button key={item.value} type="button" role="tab" aria-selected={tab === item.value} className={tab === item.value ? 'is-on' : ''} onClick={() => { setPreset(null); setTab(item.value); }} data-testid={`expenses-tab-${item.value}`}>
            <Icon className={`ti ${item.icon}`} /> {item.label}
          </button>
        ))}
      </div>

      {optionsError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load Expenses</h4>
          <p>{optionsError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reloadOptions}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {options && tab === 'expenses' ? <ExpensesTab key={preset ? JSON.stringify(preset) : 'all'} options={options} preset={preset} canManage={canManage} showToast={showToast} headerSlot={headerSlot} /> : null}
      {options && tab === 'vendors' ? <VendorsTab options={options} canManage={canManage} showToast={showToast} onOptionsChanged={reloadOptions} onShowBills={showVendorBills} headerSlot={headerSlot} /> : null}
      {options && tab === 'pettyCash' ? <PettyCashTab options={options} canManage={canPettyCash} showToast={showToast} headerSlot={headerSlot} /> : null}
      {options && tab === 'profit' && canProfit ? <ProfitTab options={options} showToast={showToast} headerSlot={headerSlot} /> : null}
      {options && tab === 'categories' ? <CategoriesTab options={options} canManage={canManage} showToast={showToast} onOptionsChanged={reloadOptions} headerSlot={headerSlot} /> : null}
    </section>
  );
}

// ── The expense list ─────────────────────────────────────────────────────────

function ExpensesTab({ options, preset, canManage, showToast, headerSlot }) {
  const [filters, setFilters] = useState(preset || NO_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [result, setResult] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [editor, setEditor] = useState(null); // { expense: row | null, defaults }
  const [paying, setPaying] = useState(null);
  const [busyId, setBusyId] = useState(0);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) => (current.q === searchInput.trim() ? current : { ...current, q: searchInput.trim() }));
      setCurrentPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // A vendor or category that was deleted since it was chosen is no longer a filter.
  useEffect(() => {
    const known = (list, id) => id === '' || list.some((item) => String(item.id) === id);
    setFilters((current) => {
      const next = { ...current };
      if (!known(options.categories, current.categoryIds)) next.categoryIds = '';
      if (!known(options.vendors, current.vendorIds)) next.vendorIds = '';
      return next.categoryIds === current.categoryIds && next.vendorIds === current.vendorIds ? current : next;
    });
  }, [options.categories, options.vendors]);

  const datesValid = !filters.from || !filters.to || filters.from <= filters.to;

  useEffect(() => {
    if (!datesValid) return undefined;
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    listExpenses(filters, { page: currentPage, perPage: pageSize }, { signal: controller.signal })
      .then((data) => {
        setResult(data);
        if (data.rows.length === 0 && data.total > 0 && currentPage > data.lastPage) setCurrentPage(data.lastPage);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoadError(apiError(error, 'Could not load the expenses.').message);
      })
      .finally(() => { if (!controller.signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, [filters, currentPage, pageSize, reloadKey, datesValid]);

  const reload = () => setReloadKey((key) => key + 1);

  function setFilter(name, value) {
    setFilters((current) => ({ ...current, [name]: value }));
    setCurrentPage(1);
  }

  function clearFilters() {
    setSearchInput('');
    setFilters(NO_FILTERS);
    setCurrentPage(1);
  }

  const dropdown = (all, list, label = (item) => item.name) => [{ value: '', label: all }, ...list.map((item) => ({ value: String(item.id), label: label(item) }))];
  const categoryOptions = useMemo(() => dropdown('All Categories', options.categories), [options.categories]);
  const centerOptions = useMemo(() => dropdown('All Centres', options.centers), [options.centers]);
  const vendorOptions = useMemo(() => dropdown('All Vendors', options.vendors), [options.vendors]);
  const batchOptions = useMemo(() => dropdown('All Batches', options.batches.filter((batch) => !filters.locationIds || String(batch.locationId) === filters.locationIds)), [options.batches, filters.locationIds]);

  async function remove(expense) {
    const ok = await confirmDialog({
      title: 'Delete this expense?',
      message: `${expense.description} (${formatMoney(expense.amount, { currency: expense.currency })}, ${fmtExpenseDay(expense.date)}) is removed from the expenses${expense.amountPaid > 0 && expense.status !== 'paid' ? ', with the payments made on it' : ''}. It no longer counts in the profit view.`,
      confirmLabel: 'Delete Expense',
      danger: true,
    });
    if (!ok) return;
    setBusyId(expense.id);
    try {
      await deleteExpense(expense.id);
      showToast('success', 'Expense Deleted', `${expense.description} · ${formatMoney(expense.amount, { currency: expense.currency })}`);
    } catch (error) {
      showToast('error', 'Could Not Delete', apiError(error, 'Could not delete the expense.').message);
    } finally {
      setBusyId(0);
      reload();
    }
  }

  function saved(expense, created) {
    setEditor(null);
    showToast('success', created ? (expense.status === 'paid' ? 'Expense Added' : 'Bill Added') : 'Expense Saved', `${expense.description} · ${formatMoney(expense.amount, { currency: expense.currency })}`);
    reload();
  }

  function paid(updated, amount) {
    setPaying(null);
    showToast('success', updated.status === 'paid' ? 'Bill Paid In Full' : 'Part Payment Recorded', updated.status === 'paid' ? `${formatMoney(amount)} paid. Nothing is owed on this bill.` : `${formatMoney(amount)} paid. ${formatMoney(updated.balance, { currency: updated.currency })} is still owed.`);
    reload();
  }

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const { rows, totals } = await exportExpenses(filters);
      if (rows.length === 0) { showToast('info', 'Nothing To Export', 'No expense matches the filters.'); return; }
      const name = (list, id) => list.find((item) => String(item.id) === id)?.name;
      const narrowed = [
        filters.from || filters.to ? `Period: ${filters.from ? fmtExpenseDay(filters.from) : 'the start'} to ${filters.to ? fmtExpenseDay(filters.to) : 'today'}` : 'Period: all dates',
        filters.categoryIds ? `Category: ${name(options.categories, filters.categoryIds)}` : '',
        filters.locationIds ? `Centre: ${name(options.centers, filters.locationIds)}` : '',
        filters.vendorIds ? `Vendor: ${name(options.vendors, filters.vendorIds)}` : '',
        filters.batchIds ? `Batch: ${name(options.batches, filters.batchIds)}` : '',
        filters.status ? `Payment state: ${STATUS_OPTIONS.find((s) => s.value === filters.status)?.label}` : '',
        filters.q ? `Search: ${filters.q}` : '',
      ].filter(Boolean);
      const money = paiseToRupeesNumber;
      const head = ['Date', 'Category', 'Centre', 'Batch', 'Vendor', 'Description', 'Bill No.', 'Amount', 'GST', 'Net of GST', 'Paid', 'Balance', 'Status', 'Due On', 'Paid On', 'Payment Mode', 'Reference', 'Paid From'];
      const sheet = [
        ['Expenses'],
        [narrowed.join(' | ')],
        [`${exportMoneyNote()} ${exportStamp()}`],
        [],
        head,
        ...rows.map((row) => [
          row.date, row.category?.name || '', row.center?.name || '', row.batch?.name || '', row.vendor?.name || '', row.description, row.billNumber || '',
          money(row.amount), money(row.gstAmount), money(row.netAmount), money(row.amountPaid), money(row.balance),
          expenseStatusMeta(row).label, row.dueOn || '', row.paidOn || '', row.paymentModeLabel || '', row.paymentReference || '', row.source === 'petty_cash' ? 'Petty cash' : '',
        ]),
        [`Total (${rows.length})`, '', '', '', '', '', '', money(totals.amount), money(totals.gstAmount), money((totals.amount || 0) - (totals.gstAmount || 0)), money(totals.amountPaid), money(totals.balance)],
      ];
      downloadXlsx(`expenses-${options.today}.xlsx`, { sheetName: 'Expenses', rows: sheet, boldRows: [0, 4, sheet.length - 1] });
      showToast('success', 'Excel File Ready', `${rows.length} expenses exported.`);
    } catch (error) {
      showToast('error', 'Could Not Export', apiError(error, 'Could not export the expenses.').message);
    } finally {
      setExporting(false);
    }
  }

  const rows = result?.rows || [];
  const total = result?.total || 0;
  const totals = result?.totals || {};
  const totalPages = Math.max(1, result?.lastPage || 1);
  const start = total === 0 ? 0 : (currentPage - 1) * pageSize;
  const firstLoad = isLoading && !result;
  const hasFilters = Object.keys(NO_FILTERS).some((key) => filters[key] !== '') || searchInput !== '';

  return (
    <>
      <TabHeaderActions slot={headerSlot} actions={[
        canManage && { key: 'add', icon: 'ti-plus', label: actionLabel('Add Expense', 'expenses-add'), onSelect: () => setEditor({ expense: null, defaults: {} }) },
        canManage && { key: 'bill', icon: 'ti-time', label: actionLabel('Add Vendor Bill', 'expenses-add-bill'), note: 'A bill to pay later', onSelect: () => setEditor({ expense: null, defaults: { paid: false } }) },
        { key: 'xlsx', icon: 'ti-file-spreadsheet', label: actionLabel(exporting ? 'Exporting…' : 'Export to Excel (.xlsx)', 'expenses-export'), note: `${total} matching ${total === 1 ? 'expense' : 'expenses'}, filters applied`, disabled: exporting || total === 0, onSelect: handleExport },
      ]} />

      <p className="exp-lede">Every expense and vendor bill. Amounts include GST. A spend from petty cash is listed here too.</p>

      <StatCards items={[
        { icon: 'ti-receipt', tone: 'indigo', label: `Expenses (${totals.count ?? 0})`, value: formatMoney(totals.amount ?? 0, { currency: totals.currency }) },
        { icon: 'ti-layers', tone: 'teal', label: 'Of Which GST', value: formatMoney(totals.gstAmount ?? 0, { currency: totals.currency }) },
        { icon: 'ti-check', tone: 'green', label: 'Paid', value: formatMoney(totals.amountPaid ?? 0, { currency: totals.currency }) },
        { icon: 'ti-time', tone: 'orange', label: 'Still To Pay', value: formatMoney(totals.balance ?? 0, { currency: totals.currency }) },
        { icon: 'ti-alert', tone: 'red', label: 'Overdue', value: formatMoney(totals.overdue ?? 0, { currency: totals.currency }) },
      ]} loading={firstLoad} />

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input type="text" className="search-input" placeholder="Search by description, bill number, or reference..." value={searchInput} maxLength={80} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <FilterDropdown label="All Categories" value={filters.categoryIds} options={categoryOptions} maxHeight="280px" onChange={(value) => setFilter('categoryIds', value)} />
        <FilterDropdown label="All Centres" value={filters.locationIds} options={centerOptions} maxHeight="280px" onChange={(value) => { setFilters((current) => ({ ...current, locationIds: value, batchIds: '' })); setCurrentPage(1); }} />
        <FilterDropdown label="All Vendors" value={filters.vendorIds} options={vendorOptions} maxHeight="280px" onChange={(value) => setFilter('vendorIds', value)} />
        <FilterDropdown label="All Batches" value={filters.batchIds} options={batchOptions} maxHeight="280px" onChange={(value) => setFilter('batchIds', value)} />
        <FilterDropdown label="All Payment States" value={filters.status} options={STATUS_OPTIONS} onChange={(value) => setFilter('status', value)} />
        <label className="co-date-filter">From
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} aria-label="Expenses from" />
        </label>
        <label className="co-date-filter">To
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} aria-label="Expenses until" />
        </label>
        {hasFilters ? <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {!datesValid ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-calendar" />
          <h4>Check The Dates</h4>
          <p>The From date is after the To date.</p>
        </div>
      ) : null}

      {datesValid && !isLoading && loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load Expenses</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {datesValid && !loadError && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table crp-table exp-table exp-expenses-table ${firstLoad ? 'thead-loading' : ''} ${isLoading && result ? 'co-table-refreshing' : ''}`} data-testid="expenses-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Expense</th>
                <th>Category</th>
                <th>Centre</th>
                <th className="crp-num">Amount</th>
                <th className="crp-num">Paid</th>
                <th className="crp-num">Balance</th>
                <th>Status</th>
                <th className="actions-column">Actions</th>
              </tr>
            </thead>
            {firstLoad ? (
              <tbody>
                {Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skel-${i}`}>{Array.from({ length: 9 }).map((__, c) => <td key={c}><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>)}</tr>
                ))}
              </tbody>
            ) : (
              <tbody>
                {rows.map((expense) => {
                  const busy = busyId === expense.id;
                  const fromPettyCash = expense.source === 'petty_cash';
                  return (
                    <tr key={expense.id} data-testid={`expense-row-${expense.id}`} className={expense.overdue ? 'exp-row-overdue' : ''}>
                      <td className="exp-nowrap">{fmtExpenseDay(expense.date)}</td>
                      <td>
                        <div className="profile-name">{expense.description}</div>
                        <div className="profile-subtext">
                          {[expense.vendor?.name, expense.billNumber ? `Bill ${expense.billNumber}` : ''].filter(Boolean).join(' · ')}
                          {fromPettyCash ? <span className="rf-mine exp-tag">Petty cash</span> : null}
                          {expense.billUrl ? <a className="exp-clip" href={expense.billUrl} target="_blank" rel="noreferrer" title={expense.billName || 'Open the bill'}><Icon className="ti ti-clip" /> Bill</a> : null}
                        </div>
                      </td>
                      <td>{expense.category?.name}</td>
                      <td>
                        <div className="exp-truncate" title={expense.center?.name}>{expense.center?.name}</div>
                        {expense.batch ? <div className="profile-subtext exp-truncate" title={expense.batch.name}>{expense.batch.name}</div> : null}
                      </td>
                      <td className="crp-num">
                        <span className="order-amount">{formatMoney(expense.amount, { currency: expense.currency })}</span>
                        {expense.gstAmount > 0 ? <div className="profile-subtext">GST {formatMoney(expense.gstAmount, { currency: expense.currency })}</div> : null}
                      </td>
                      <td className="crp-num">{formatMoney(expense.amountPaid, { currency: expense.currency })}</td>
                      <td className="crp-num">{expense.balance > 0 ? <b className={expense.overdue ? 'exp-overdue' : ''}>{formatMoney(expense.balance, { currency: expense.currency })}</b> : formatMoney(0)}</td>
                      <td>
                        <ExpenseStatusPill expense={expense} />
                        <div className="profile-subtext">
                          {expense.status === 'paid'
                            ? [expense.paymentModeLabel, expense.paidOn ? fmtExpenseDay(expense.paidOn) : ''].filter(Boolean).map((part, index) => <React.Fragment key={part}>{index > 0 ? ' · ' : ''}<span className="exp-nowrap">{part}</span></React.Fragment>)
                            : (expense.dueOn ? <span className="exp-nowrap">Due {fmtExpenseDay(expense.dueOn)}</span> : '')}
                        </div>
                      </td>
                      <td className="actions-column">
                        <RowMenu label={`Actions for ${expense.description}`} empty={<span className="rf-readonly">View only</span>} actions={canManage ? [
                          expense.balance > 0 && !fromPettyCash && { key: 'pay', icon: 'ti-wallet', label: 'Mark Paid', disabled: busy, onSelect: () => setPaying(expense) },
                          { key: 'edit', icon: fromPettyCash ? 'ti-eye' : 'ti-pencil', label: fromPettyCash ? 'Open' : 'Edit', ariaLabel: `${fromPettyCash ? 'Open' : 'Edit'} ${expense.description}`, disabled: busy, onSelect: () => setEditor({ expense }) },
                          !fromPettyCash && { key: 'delete', icon: 'ti-trash', label: 'Delete', ariaLabel: `Delete ${expense.description}`, danger: true, disabled: busy, onSelect: () => remove(expense) },
                        ] : []} />
                      </td>
                    </tr>
                  );
                })}
                <tr className="crp-totals-row" data-testid="expenses-totals-row">
                  <td colSpan={4}>Total of {totals.count ?? total} {(totals.count ?? total) === 1 ? 'expense' : 'expenses'}{total > rows.length ? ' (all pages)' : ''}</td>
                  <td className="crp-num">{formatMoney(totals.amount ?? 0, { currency: totals.currency })}{totals.gstAmount > 0 ? <div className="profile-subtext">GST {formatMoney(totals.gstAmount, { currency: totals.currency })}</div> : null}</td>
                  <td className="crp-num">{formatMoney(totals.amountPaid ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{formatMoney(totals.balance ?? 0, { currency: totals.currency })}</td>
                  <td colSpan={2}>{totals.overdue > 0 ? <span className="exp-overdue">{formatMoney(totals.overdue, { currency: totals.currency })} overdue</span> : null}</td>
                </tr>
              </tbody>
            )}
          </table>

          {!firstLoad && total > 0 && (
            <div className="pagination-container">
              <div className="pagination-info">
                <span>Showing {start + 1} to {Math.min(start + rows.length, total)} of {total} entries</span>
                <Select className="page-size-select" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }} aria-label="Rows per page">
                  {[10, 20, 50, 100].map((s) => <option key={s} value={s}>Show {s}</option>)}
                </Select>
              </div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((c) => Math.max(1, c - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                {getPageNumbers(currentPage, totalPages).map((n) => <button key={n} type="button" className={`pagination-btn ${currentPage === n ? 'active' : ''}`} onClick={() => setCurrentPage(n)}>{n}</button>)}
                <button type="button" className="pagination-btn" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((c) => Math.min(totalPages, c + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {datesValid && !isLoading && !loadError && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-receipt" />
          <h4>No Expenses</h4>
          {hasFilters
            ? <p>No expense matches the filters. <button type="button" onClick={clearFilters}>Clear the filters</button> to see them all.</p>
            : <p>No expense has been recorded yet.{canManage ? ' Use Add Expense to record the first one.' : ''}</p>}
        </div>
      ) : null}

      {editor ? (
        <ExpenseDrawer
          key={editor.expense ? `edit-${editor.expense.id}` : `new-${editor.defaults?.paid === false ? 'bill' : 'expense'}`}
          expense={editor.expense}
          defaults={editor.defaults}
          options={options}
          onClose={() => setEditor(null)}
          onSaved={saved}
          onChanged={reload}
          showToast={showToast}
        />
      ) : null}
      {paying ? <PayExpenseDrawer key={paying.id} expense={paying} options={options} onClose={() => setPaying(null)} onPaid={paid} /> : null}
    </>
  );
}
