import { escapeHtml } from './html';
import { exportMoneyNote, formatMoney, paiseToDecimal } from './money';
import { formatInstitute } from './instituteTime';

// A table as a CSV download or a printable page (Save as PDF from the print
// dialog). Both take the same `columns` ([{ label, numeric, money }]) and `rows`
// (arrays of cells, one per column).
//
// A column marked `money: true` holds amounts in MINOR units (paise for INR)
// of the column's `currency` (the institute's when it has none). The printed
// page shows them as "₹1,25,000.50"; the CSV writes a plain major-unit number
// with the currency's decimals (1250.50, not paise) so a spreadsheet stays
// readable, and says so in a line above the table.
const isAmount = (column, cell) => Boolean(column?.money) && typeof cell === 'number';

function csvCell(value) {
  let text = String(value ?? '');
  // A cell starting with = + - @ would run as a formula in a spreadsheet.
  // (A plain number such as "-120.50" is not one.)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function fileSlug(text) {
  return String(text || 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'report';
}

// `meta`: [[label, value]] lines written above the table.
export function downloadCsv(filename, { meta = [], columns, rows }) {
  const hasMoney = columns.some((column) => column.money);
  const lines = [
    ...meta.map(([label, value]) => [label, value].map(csvCell).join(',')),
    ...(hasMoney ? [csvCell(exportMoneyNote(columns.find((column) => column.money)?.currency))] : []),
    ...(meta.length || hasMoney ? [''] : []),
    columns.map((column) => csvCell(column.label)).join(','),
    ...rows.map((row) => row.map((cell, index) => csvCell(isAmount(columns[index], cell) ? paiseToDecimal(cell, { currency: columns[index].currency }) : cell)).join(',')),
  ];
  // BOM so Excel opens UTF-8 correctly.
  const url = URL.createObjectURL(new Blob(['﻿', lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

// Opens the report in a new window and its print dialog. Resolves false when
// the browser blocked the window.
// `documentTitle` names the window, which is the file name the print dialog
// offers for Save as PDF; it defaults to the title.
export function printReport({ title, documentTitle, meta = [], highlights = [], columns, rows }) {
  const esc = escapeHtml;
  const cellClass = (index) => (columns[index].numeric ? 'num' : '');
  const head = columns.map((column, index) => `<th class="${cellClass(index)}">${esc(column.label)}</th>`).join('');
  const body = rows.map((row) => `<tr>${row.map((cell, index) => `<td class="${cellClass(index)}">${esc(isAmount(columns[index], cell) ? formatMoney(cell, { currency: columns[index].currency }) : (cell ?? ''))}</td>`).join('')}</tr>`).join('');

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(documentTitle || title)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #16353c; margin: 28px; }
  h2 { margin: 0 0 2px; }
  .brand { color: #59757b; font-size: 12px; margin: 0 0 14px; }
  .meta { font-size: 13px; margin: 0 0 4px; }
  .meta strong { display: inline-block; min-width: 110px; }
  .highlights { display: flex; flex-wrap: wrap; gap: 12px; margin: 16px 0; }
  .highlight { border: 1px solid #d7e5e8; border-radius: 8px; padding: 10px 16px; }
  .highlight small { display: block; color: #59757b; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
  .highlight strong { font-size: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-top: 6px; }
  th, td { border: 1px solid #d7e5e8; padding: 6px 8px; text-align: left; }
  thead th { background: #006073; color: #fff; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  .footer { margin-top: 18px; font-size: 11px; color: #59757b; }
  @media print { body { margin: 10mm; } thead { display: table-header-group; } }
</style></head><body>
  <h2>${esc(title)}</h2>
  <p class="brand">Crispr Pilot · Educational Platform · www.crisprlearning.com</p>
  ${meta.map(([label, value]) => `<p class="meta"><strong>${esc(label)}:</strong> ${esc(value)}</p>`).join('')}
  ${highlights.length ? `<div class="highlights">${highlights.map((item) => `<div class="highlight"><small>${esc(item.label)}</small><strong>${esc(item.value)}</strong></div>`).join('')}</div>` : ''}
  <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
  <p class="footer">Generated on ${esc(formatInstitute(Date.now()))}. Computer-generated report, no signature required.</p>
  <script>window.onload = function () { window.print(); };</script>
</body></html>`;

  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
