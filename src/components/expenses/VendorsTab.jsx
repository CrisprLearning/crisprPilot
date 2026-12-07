import React, { useEffect, useState } from 'react';
import Icon from '../Icon';
import FilterDropdown from '../FilterDropdown';
import { confirmDialog } from '../DialogHost';
import { ExpenseDrawer, ExpenseStatusPill, PayExpenseDrawer, VendorDrawer, fmtExpenseDay } from '../ExpensePanels';
import { LoadError, RowMenu, SkeletonRows, StatCards, TabHeaderActions, actionLabel, exportStamp } from './shared';
import { apiError } from '../../lib/api';
import { exportMoneyNote, formatMoney, paiseToRupeesNumber } from '../../lib/money';
import { formatPhone } from '../../lib/phone';
import { deleteVendor, expenseStatusMeta, getVendors, listExpenses } from '../../lib/expensesApi';
import { downloadXlsx } from '../../lib/xlsxExport';

// The vendor master with what is owed to each, and the bills still to pay
// (oldest due date first). A bill is an expense that is not fully paid.
const OPEN_BILLS_MAX = 200;

export default function VendorsTab({ options, canManage, showToast, onOptionsChanged, onShowBills, headerSlot }) {
  const [data, setData] = useState(null);
  const [bills, setBills] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [vendorFilter, setVendorFilter] = useState(0);
  const [editor, setEditor] = useState(null); // { vendor: row | null }
  const [billFor, setBillFor] = useState(null); // vendor row
  const [paying, setPaying] = useState(null);
  const [busyId, setBusyId] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError('');
    Promise.all([
      getVendors({ signal: controller.signal }),
      listExpenses({ status: 'open', sort: 'dueOn', direction: 'asc' }, { page: 1, perPage: OPEN_BILLS_MAX }, { signal: controller.signal }),
    ])
      .then(([vendors, open]) => { setData(vendors); setBills(open); })
      .catch((error) => { if (!controller.signal.aborted) setLoadError(apiError(error, 'Could not load the vendors.').message); });
    return () => controller.abort();
  }, [reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  async function remove(vendor) {
    const ok = await confirmDialog({ title: 'Delete this vendor?', message: `${vendor.name} is removed from the vendors. It has no expenses or bills.`, confirmLabel: 'Delete Vendor', danger: true });
    if (!ok) return;
    setBusyId(vendor.id);
    try {
      await deleteVendor(vendor.id);
      showToast('success', 'Vendor Deleted', vendor.name);
      onOptionsChanged();
    } catch (error) {
      showToast('error', 'Could Not Delete', apiError(error, 'Could not delete the vendor.').message);
    } finally {
      setBusyId(0);
      reload();
    }
  }

  function vendorSaved(vendor, created) {
    setEditor(null);
    showToast('success', created ? 'Vendor Added' : 'Vendor Saved', vendor?.name || '');
    onOptionsChanged();
    reload();
  }

  function billSaved(expense) {
    setBillFor(null);
    showToast('success', expense.status === 'paid' ? 'Expense Added' : 'Bill Added', `${expense.description} · ${formatMoney(expense.amount, { currency: expense.currency })}`);
    reload();
  }

  function paid(updated, amount) {
    setPaying(null);
    showToast('success', updated.status === 'paid' ? 'Bill Paid In Full' : 'Part Payment Recorded', updated.status === 'paid' ? `${formatMoney(amount)} paid. Nothing is owed on this bill.` : `${formatMoney(amount)} paid. ${formatMoney(updated.balance, { currency: updated.currency })} is still owed.`);
    reload();
  }

  function handleExport() {
    const money = paiseToRupeesNumber;
    const vendorRows = [
      ['Vendors: what is owed to each'],
      [`${exportMoneyNote()} ${exportStamp()}`],
      [],
      ['Vendor', 'GSTIN', 'Phone', 'Bank or UPI details', 'Status', 'Expenses and Bills', 'Billed', 'Paid', 'Outstanding', 'Open Bills', 'Overdue', 'Overdue Bills', 'Next Due On'],
      ...data.rows.map((v) => [v.name, v.gstin || '', formatPhone(v, 'phone'), v.paymentNote || '', v.active ? 'Active' : 'Switched off', v.bills, money(v.billed), money(v.paid), money(v.outstanding), v.openBills, money(v.overdue), v.overdueBills, v.nextDueOn || '']),
      [`Total (${data.rows.length})`, '', '', '', '', '', money(data.totals.billed), money(data.totals.paid), money(data.totals.outstanding), '', money(data.totals.overdue)],
    ];
    const billRows = [
      ['Bills still to pay, oldest due date first'],
      [`${exportMoneyNote()} ${exportStamp()}`],
      [],
      ['Due On', 'Vendor', 'Description', 'Bill No.', 'Bill Date', 'Category', 'Centre', 'Amount', 'Paid', 'Balance', 'Status'],
      ...bills.rows.map((b) => [b.dueOn || '', b.vendor?.name || '', b.description, b.billNumber || '', b.date, b.category?.name || '', b.center?.name || '', money(b.amount), money(b.amountPaid), money(b.balance), expenseStatusMeta(b).label]),
      [`Total (${bills.totals.count ?? bills.rows.length})`, '', '', '', '', '', '', money(bills.totals.amount), money(bills.totals.amountPaid), money(bills.totals.balance)],
    ];
    downloadXlsx(`vendor-bills-${options.today}.xlsx`, { sheets: [
      { sheetName: 'Vendors', rows: vendorRows, boldRows: [0, 3, vendorRows.length - 1] },
      { sheetName: 'Bills To Pay', rows: billRows, boldRows: [0, 3, billRows.length - 1] },
    ] });
    showToast('success', 'Excel File Ready', `${data.rows.length} vendors and ${bills.rows.length} bills exported.`);
  }

  if (loadError) return <LoadError title="Could Not Load Vendors" message={loadError} onRetry={reload} />;

  const totals = data?.totals || {};
  const vendors = data?.rows || [];
  const openBills = (bills?.rows || []).filter((bill) => !vendorFilter || bill.vendor?.id === vendorFilter);
  const filtered = vendors.find((vendor) => vendor.id === vendorFilter);

  return (
    <>
      <TabHeaderActions slot={headerSlot} actions={[
        canManage && { key: 'add', icon: 'ti-plus', label: actionLabel('Add Vendor', 'vendors-add'), onSelect: () => setEditor({ vendor: null }) },
        { key: 'xlsx', icon: 'ti-file-spreadsheet', label: actionLabel('Export to Excel (.xlsx)', 'vendors-export'), note: 'The vendors and the bills still to pay', disabled: !data || !bills, onSelect: handleExport },
      ]} />

      <p className="exp-lede">Who the institute buys from, and what it still owes them. A bill is an expense that is not fully paid; it is overdue once its due date has passed.</p>

      <StatCards loading={!data} items={[
        { icon: 'ti-truck', tone: 'indigo', label: 'Vendors', value: String(totals.vendors ?? 0) },
        { icon: 'ti-receipt', tone: 'teal', label: 'Billed', value: formatMoney(totals.billed ?? 0, { currency: totals.currency }) },
        { icon: 'ti-check', tone: 'green', label: 'Paid', value: formatMoney(totals.paid ?? 0, { currency: totals.currency }) },
        { icon: 'ti-time', tone: 'orange', label: 'Outstanding', value: formatMoney(totals.outstanding ?? 0, { currency: totals.currency }), testId: 'vendors-outstanding' },
        { icon: 'ti-alert', tone: 'red', label: 'Overdue', value: formatMoney(totals.overdue ?? 0, { currency: totals.currency }) },
      ]} />

      {!data || vendors.length > 0 ? (
        <div className="students-table-container">
          <table className={`students-table crp-table exp-table ${!data ? 'thead-loading' : ''}`} data-testid="vendors-table">
            <thead>
              <tr>
                <th>Vendor</th>
                <th>Bank or UPI Details</th>
                <th className="crp-num">Billed</th>
                <th className="crp-num">Paid</th>
                <th className="crp-num">Outstanding</th>
                <th>Next Due</th>
                <th className="actions-column">Actions</th>
              </tr>
            </thead>
            {!data ? <SkeletonRows columns={7} /> : (
              <tbody>
                {vendors.map((vendor) => (
                  <tr key={vendor.id} data-testid={`vendor-row-${vendor.id}`} className={vendor.overdue > 0 ? 'exp-row-overdue' : ''}>
                    <td>
                      <span className="profile-name">{vendor.name}</span>
                      {!vendor.active ? <span className="rf-pill is-revoked exp-tag">Switched off</span> : null}
                      <div className="profile-subtext">{[vendor.gstin ? `GSTIN ${vendor.gstin}` : '', formatPhone(vendor, 'phone')].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td className="exp-wrap">{vendor.paymentNote || <span className="rf-readonly">Not recorded</span>}</td>
                    <td className="crp-num">{formatMoney(vendor.billed, { currency: vendor.currency })}<div className="profile-subtext">{vendor.bills} {vendor.bills === 1 ? 'entry' : 'entries'}</div></td>
                    <td className="crp-num">{formatMoney(vendor.paid, { currency: vendor.currency })}</td>
                    <td className="crp-num">
                      {vendor.outstanding > 0 ? <b>{formatMoney(vendor.outstanding, { currency: vendor.currency })}</b> : formatMoney(0)}
                      {vendor.openBills > 0 ? <div className="profile-subtext">{vendor.openBills} open {vendor.openBills === 1 ? 'bill' : 'bills'}</div> : null}
                      {vendor.overdue > 0 ? <div className="profile-subtext exp-overdue"><Icon className="ti ti-alert" /> {formatMoney(vendor.overdue, { currency: vendor.currency })} overdue</div> : null}
                    </td>
                    <td className="exp-nowrap">{vendor.nextDueOn ? <span className={vendor.nextDueOn < data.today ? 'exp-overdue' : ''}>{fmtExpenseDay(vendor.nextDueOn)}</span> : <span className="rf-readonly">Nothing due</span>}</td>
                    <td className="actions-column">
                      <RowMenu label={`Actions for ${vendor.name}`} empty={<span className="rf-readonly">View only</span>} actions={[
                        canManage && vendor.active && { key: 'bill', icon: 'ti-plus', label: 'Add Bill', disabled: busyId === vendor.id, onSelect: () => setBillFor(vendor) },
                        vendor.bills > 0 && { key: 'bills', icon: 'ti-list', label: vendor.outstanding > 0 ? 'Open Bills' : 'Expenses', onSelect: () => onShowBills(vendor) },
                        canManage && { key: 'edit', icon: 'ti-pencil', label: 'Edit', ariaLabel: `Edit ${vendor.name}`, disabled: busyId === vendor.id, onSelect: () => setEditor({ vendor }) },
                        canManage && vendor.bills === 0 && { key: 'delete', icon: 'ti-trash', label: 'Delete', ariaLabel: `Delete ${vendor.name}`, danger: true, disabled: busyId === vendor.id, onSelect: () => remove(vendor) },
                      ]} />
                    </td>
                  </tr>
                ))}
                <tr className="crp-totals-row">
                  <td colSpan={2}>Total of {vendors.length} {vendors.length === 1 ? 'vendor' : 'vendors'}</td>
                  <td className="crp-num">{formatMoney(totals.billed ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{formatMoney(totals.paid ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{formatMoney(totals.outstanding ?? 0, { currency: totals.currency })}</td>
                  <td colSpan={2}>{totals.overdue > 0 ? <span className="exp-overdue">{formatMoney(totals.overdue, { currency: totals.currency })} overdue</span> : null}</td>
                </tr>
              </tbody>
            )}
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <Icon className="ti ti-truck" />
          <h4>No Vendors</h4>
          <p>No vendor has been added yet.{canManage ? ' Use Add Vendor to add the first one.' : ''}</p>
        </div>
      )}

      <div className="exp-section-head">
        <h4><Icon className="ti ti-time" /> Bills To Pay{filtered ? `: ${filtered.name}` : ''}</h4>
        <div className="exp-actions">
          <FilterDropdown
            label="All Vendors"
            value={vendorFilter ? String(vendorFilter) : ''}
            options={[{ value: '', label: 'All Vendors' }, ...vendors.filter((vendor) => vendor.openBills > 0).map((vendor) => ({ value: String(vendor.id), label: vendor.name }))]}
            onChange={(value) => setVendorFilter(Number(value) || 0)}
            align="right"
            ariaLabel="Show the bills of one vendor"
          />
        </div>
      </div>

      {bills && openBills.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-check" />
          <h4>Nothing To Pay</h4>
          <p>{filtered ? `Every bill of ${filtered.name} is paid.` : 'Every bill is paid.'}</p>
        </div>
      ) : (
        <div className="students-table-container">
          <table className={`students-table crp-table exp-table ${!bills ? 'thead-loading' : ''}`} data-testid="open-bills-table">
            <thead>
              <tr>
                <th>Due On</th>
                <th>Vendor</th>
                <th>Bill</th>
                <th className="crp-num">Amount</th>
                <th className="crp-num">Paid</th>
                <th className="crp-num">Balance</th>
                <th>Status</th>
                <th className="actions-column">Actions</th>
              </tr>
            </thead>
            {!bills ? <SkeletonRows columns={8} rows={4} /> : (
              <tbody>
                {openBills.map((bill) => (
                  <tr key={bill.id} data-testid={`bill-row-${bill.id}`} className={bill.overdue ? 'exp-row-overdue' : ''}>
                    <td className="exp-nowrap"><span className={bill.overdue ? 'exp-overdue' : ''}>{fmtExpenseDay(bill.dueOn) || 'Not set'}</span></td>
                    <td>{bill.vendor?.name || <span className="rf-readonly">No vendor</span>}</td>
                    <td>
                      <div className="profile-name">{bill.description}</div>
                      <div className="profile-subtext">{[bill.billNumber ? `Bill ${bill.billNumber}` : '', `dated ${fmtExpenseDay(bill.date)}`, bill.category?.name, bill.center?.name].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td className="crp-num">{formatMoney(bill.amount, { currency: bill.currency })}</td>
                    <td className="crp-num">{formatMoney(bill.amountPaid, { currency: bill.currency })}</td>
                    <td className="crp-num"><b className={bill.overdue ? 'exp-overdue' : ''}>{formatMoney(bill.balance, { currency: bill.currency })}</b></td>
                    <td><ExpenseStatusPill expense={bill} /></td>
                    <td className="actions-column">
                      <div className="rf-row-actions">
                        {canManage ? <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setPaying(bill)}><Icon className="ti ti-wallet" /> Mark Paid</button> : <span className="rf-readonly">View only</span>}
                      </div>
                    </td>
                  </tr>
                ))}
                <tr className="crp-totals-row">
                  <td colSpan={3}>Total of {openBills.length} {openBills.length === 1 ? 'bill' : 'bills'}</td>
                  <td className="crp-num">{formatMoney(openBills.reduce((sum, bill) => sum + bill.amount, 0))}</td>
                  <td className="crp-num">{formatMoney(openBills.reduce((sum, bill) => sum + bill.amountPaid, 0))}</td>
                  <td className="crp-num">{formatMoney(openBills.reduce((sum, bill) => sum + bill.balance, 0))}</td>
                  <td colSpan={2} />
                </tr>
              </tbody>
            )}
          </table>
          {bills && bills.total > bills.rows.length ? <p className="exp-table-note">The first {bills.rows.length} of {bills.total} bills are shown. Open the Expenses tab and filter by "Not fully paid" to see them all.</p> : null}
        </div>
      )}

      {editor ? <VendorDrawer key={editor.vendor?.id || 'new'} vendor={editor.vendor} onClose={() => setEditor(null)} onSaved={vendorSaved} /> : null}
      {billFor ? <ExpenseDrawer key={`bill-${billFor.id}`} expense={null} defaults={{ paid: false, vendorId: String(billFor.id) }} options={options} onClose={() => setBillFor(null)} onSaved={billSaved} showToast={showToast} /> : null}
      {paying ? <PayExpenseDrawer key={paying.id} expense={paying} options={options} onClose={() => setPaying(null)} onPaid={paid} /> : null}
    </>
  );
}
