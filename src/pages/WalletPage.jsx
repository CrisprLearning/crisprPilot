import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon';
import Select from '../components/Select';
import HeaderActions from '../components/HeaderActions';
import { confirmDialog, promptDialog } from '../components/DialogHost';
import { useToast } from '../lib/toast';
import { usePermission } from '../lib/userStore';
import useSubmitOnce from '../lib/useSubmitOnce';
import { apiError, apiFieldErrors } from '../lib/api';
import { formatMoney, rupeesInputError, rupeesToPaise } from '../lib/money';
import { formatInstitute, instituteToday } from '../lib/instituteTime';
import { searchCandidates } from '../lib/peopleApi';
import { loadSettings, saveSettingsGroup } from '../lib/settingsApi';
import {
  NOTE_MAX, RECEIPT_MAX, TRANSACTION_TYPES,
  cardAction, getStudentWallet, issueCard, listStations, listTransactions, listWallets,
  normaliseUid, pinDeliveryText, rechargeWallet, resetCardPin, reverseTransaction,
} from '../lib/walletApi';
import '../components/sectionTabs.css';
import './WalletPage.css';

// Crispr Wallet: every student's wallet, their RFID card and PIN, counter
// recharges and the history of recharges and purchases. Sales themselves are
// made on the staff app at a vending station (Locations → Vending stations).
// Only admins see this for now; students and parents get a read-only view later.

const PAGE_SIZE = 20;
const FILTERS = [
  { key: 'all', label: 'All wallets' },
  { key: 'credit', label: 'On credit' },
  { key: 'no_card', label: 'No card' },
];

function when(epoch) {
  return epoch ? formatInstitute(epoch) : '—';
}

// "₹250.00", or "₹20.00 on credit" for a balance below zero.
function Balance({ value, large }) {
  const negative = value < 0;
  return (
    <span className={`wl-balance${negative ? ' is-credit' : ''}${large ? ' is-large' : ''}`}>
      {negative ? <>{formatMoney(-value)} <small>on credit</small></> : formatMoney(value)}
    </span>
  );
}

function CardStatus({ card }) {
  if (!card) return <span className="wl-tag wl-tone-muted">No card</span>;
  if (card.status === 'BLOCKED') return <span className="wl-tag wl-tone-bad"><Icon className="ti ti-na" /> Blocked</span>;
  if (card.status === 'RETURNED') return <span className="wl-tag wl-tone-muted">Returned</span>;
  if (card.pinLocked) return <span className="wl-tag wl-tone-warn"><Icon className="ti ti-lock" /> PIN locked</span>;
  return <span className="wl-tag wl-tone-good">Active</span>;
}

function txLabel(tx) {
  const type = TRANSACTION_TYPES.find((t) => t.value === tx.type)?.label || tx.type;
  if (tx.type === 'PURCHASE') return tx.stationName ? `${type} · ${tx.stationName}` : type;
  if (tx.type === 'RECHARGE') return tx.mode ? `${type} · ${tx.mode}` : type;
  return type;
}

function errorText(err, fallback) {
  return apiError(err, fallback).message;
}

// The shared side-drawer chrome (styles/drawer.css).
function Drawer({ icon, title, onClose, busy, wide, children, footer, onSubmit }) {
  const close = useCallback(() => { if (!busy) onClose(); }, [busy, onClose]);
  useEffect(() => {
    function onKey(event) { if (event.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);
  const Body = onSubmit ? 'form' : 'div';
  return (
    <div className="legacy-modal-backdrop is-drawer active" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className={`legacy-modal-dialog${wide ? ' wl-drawer-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={close} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <Body className="form-modal" {...(onSubmit ? { noValidate: true, onSubmit: (e) => { e.preventDefault(); onSubmit(); } } : {})}>
          <div className="legacy-modal-body">{children}</div>
          {footer !== undefined ? (
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={close} disabled={busy}>{onSubmit ? 'Cancel' : 'Close'}</button>
              {footer}
            </div>
          ) : null}
        </Body>
      </div>
    </div>
  );
}

function Field({ label, required, error, hint, full, children }) {
  return (
    <label className={`field-cell${full ? ' full-span' : ''}`}>
      <div className={`float-field float-always ${error ? 'has-error' : ''}`}>
        {children}
        <span className="float-label">{label}{required ? <span className="req"> *</span> : null}</span>
      </div>
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

// What happened to a PIN that was just set; on a test server, the PIN itself.
function PinNotice({ result }) {
  if (!result) return null;
  const good = result.pinDelivery === 'sms';
  return (
    <div className={`wl-pin-notice ${good ? 'is-good' : 'is-warn'}`} role="status">
      <Icon className={`ti ${good ? 'ti-check' : 'ti-info-circle'}`} />
      <div>
        <div>{pinDeliveryText(result)}</div>
        {result.devPin ? <div className="wl-dev-pin">Test PIN: <strong>{result.devPin}</strong></div> : null}
      </div>
    </div>
  );
}

// ── Issue card ──────────────────────────────────────────────────────────────
// Pick the student, then tap the card on a USB reader (it types the number
// and Enter into the focused field) or type the number printed on it.
function IssueCardDrawer({ student: fixedStudent, onClose, onIssued }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [student, setStudent] = useState(fixedStudent || null);
  const [uid, setUid] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const uidRef = useRef(null);
  const submitOnce = useSubmitOnce();

  useEffect(() => {
    if (student || query.trim().length < 2) { setResults([]); return undefined; }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const page = await searchCandidates({ searchKey: query.trim(), size: 8 });
        if (!cancelled) setResults(page.rows || page.items || page.data || []);
      } catch (err) {
        if (!cancelled) setError(errorText(err, 'Could not search students.'));
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, student]);

  useEffect(() => { if (student && !done) uidRef.current?.focus(); }, [student, done]);

  function submit() {
    const clean = normaliseUid(uid);
    if (!student) { setError('Choose the student first.'); return; }
    if (clean.length < 4) { setError('Tap the card on the reader, or type the number on it.'); return; }
    setError('');
    submitOnce(async (idempotencyKey) => {
      setBusy(true);
      try {
        const result = await issueCard({ candidateId: student.id, uid: clean }, { idempotencyKey });
        setDone(result);
        onIssued(student.id);
      } catch (err) {
        setError(errorText(err, 'Could not issue the card.'));
        throw err;
      } finally {
        setBusy(false);
      }
    });
  }

  if (done) {
    return (
      <Drawer icon="ti-id-badge" title="Card issued" onClose={onClose} footer={null}>
        <div className="wl-done">
          <Icon className="ti ti-check" />
          <h4>Card {done.card.uid} is now {student.name}&rsquo;s</h4>
          <p>Recharge the wallet at the counter before the first purchase.</p>
        </div>
        <PinNotice result={done} />
      </Drawer>
    );
  }

  return (
    <Drawer
      icon="ti-id-badge" title={fixedStudent ? 'Replace card' : 'Issue a card'} onClose={onClose} busy={busy} onSubmit={submit}
      footer={<button type="submit" className="legacy-btn legacy-btn-success" disabled={busy}><Icon className="ti ti-check" /> {busy ? 'Issuing…' : 'Issue Card'}</button>}
    >
      {fixedStudent ? <p className="wl-lead">The student&rsquo;s current card stops working and is marked returned. The balance stays in the wallet. A new PIN is sent to their registered mobile.</p>
        : <p className="wl-lead">The student gets a wallet, and a new 4-digit PIN is sent by SMS to their registered mobile.</p>}
      {error ? <div className="loc-form-error wl-error" role="alert"><Icon className="ti ti-alert" /><span>{error}</span></div> : null}

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-user" /> Student</div>
        {student ? (
          <div className="wl-picked">
            <div><strong>{student.name}</strong><small>ID {student.id}</small></div>
            {!fixedStudent ? <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" onClick={() => { setStudent(null); setUid(''); }}>Change</button> : null}
          </div>
        ) : (
          <>
            <div className="search-wrapper wl-search">
              <Icon className="ti ti-search" />
              <input type="text" className="search-input" placeholder="Search by name, mobile or ID…" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search students" />
            </div>
            <div className="wl-results">
              {searching ? <div className="wl-muted">Searching…</div> : null}
              {!searching && query.trim().length >= 2 && results.length === 0 ? <div className="wl-muted">No student matches.</div> : null}
              {results.map((row) => (
                <button key={row.id} type="button" className="wl-result" onClick={() => setStudent({ id: row.id, name: row.name })}>
                  <strong>{row.name}</strong>
                  <small>ID {row.id}{row.registeredMobile ? ` · ${row.registeredMobile}` : ''}</small>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {student ? (
        <div className="asset-form-section">
          <div className="asset-form-section-title"><Icon className="ti ti-credit-card" /> Card</div>
          <Field label="Card number" required full hint="Tap the card on the reader plugged into this computer, or type the number printed on it.">
            <input
              ref={uidRef} type="text" className="float-control wl-mono" placeholder="Tap the card now" maxLength={40} value={uid}
              onChange={(e) => setUid(e.target.value)} autoComplete="off"
            />
          </Field>
        </div>
      ) : null}
    </Drawer>
  );
}

// ── Recharge ────────────────────────────────────────────────────────────────
function RechargeDrawer({ student, balance, modes, onClose, onDone }) {
  const [form, setForm] = useState({ amount: '', mode: modes[0] || '', receiptNo: '', note: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitOnce = useSubmitOnce();
  const set = (field, value) => { setForm((f) => ({ ...f, [field]: value })); setErrors((e) => ({ ...e, [field]: undefined })); };
  const paise = rupeesToPaise(form.amount);

  function submit() {
    const found = {};
    const problem = rupeesInputError(form.amount, 'Amount');
    if (problem) found.amount = problem;
    else if (paise <= 0) found.amount = 'Amount must be more than zero.';
    if (!form.mode) found.mode = 'Choose how the money was paid.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setFormError('');
    submitOnce(async (idempotencyKey) => {
      setBusy(true);
      try {
        const result = await rechargeWallet({
          candidateId: student.id, amount: paise, mode: form.mode,
          receiptNo: form.receiptNo.trim() || undefined, note: form.note.trim() || undefined,
        }, { idempotencyKey });
        onDone(result);
      } catch (err) {
        const fields = apiFieldErrors(err);
        if (Object.keys(fields).length) setErrors(fields);
        setFormError(errorText(err, 'Could not record the recharge.'));
        throw err;
      } finally {
        setBusy(false);
      }
    });
  }

  return (
    <Drawer
      icon="ti-plus" title="Recharge wallet" onClose={onClose} busy={busy} onSubmit={submit}
      footer={<button type="submit" className="legacy-btn legacy-btn-success" disabled={busy}><Icon className="ti ti-check" /> {busy ? 'Saving…' : 'Record Recharge'}</button>}
    >
      <p className="wl-lead"><strong>{student.name}</strong> · balance now <Balance value={balance} /></p>
      {formError ? <div className="loc-form-error wl-error" role="alert"><Icon className="ti ti-alert" /><span>{formError}</span></div> : null}
      <div className="asset-form-section">
        <div className="asset-form-grid">
          <Field label="Amount paid (₹)" required error={errors.amount} hint={balance < 0 && paise > 0 ? `${formatMoney(-balance)} credit is paid back first; ${formatMoney(Math.max(0, paise + balance))} goes into the wallet.` : '₹1 = 1 wallet point.'}>
            <input type="text" inputMode="decimal" className="float-control" autoFocus maxLength={10} value={form.amount} onChange={(e) => set('amount', e.target.value)} />
          </Field>
          <Field label="Paid by" required error={errors.mode}>
            <Select className="float-control" value={form.mode} onChange={(e) => set('mode', e.target.value)}>
              {modes.map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
          </Field>
          <Field label="Receipt no." error={errors.receiptNo}>
            <input type="text" className="float-control" maxLength={RECEIPT_MAX} value={form.receiptNo} onChange={(e) => set('receiptNo', e.target.value)} />
          </Field>
          <Field label="Note" error={errors.note}>
            <input type="text" className="float-control" maxLength={NOTE_MAX} value={form.note} onChange={(e) => set('note', e.target.value)} />
          </Field>
        </div>
      </div>
    </Drawer>
  );
}

// ── Transactions table (wallet drawer and the Transactions tab) ─────────────
function TransactionRows({ rows, showStudent, canReverse, onReverse, busyId }) {
  return rows.map((tx) => {
    const reversed = tx.reversedById != null;
    return (
      <tr key={tx.id} className={reversed ? 'wl-row-reversed' : ''}>
        <td>
          <div className="wl-when">{when(tx.createdAt)}</div>
          <div className="wl-sub">#{tx.id}{tx.createdByName ? ` · ${tx.createdByName}` : ''}</div>
        </td>
        {showStudent ? <td><strong>{tx.studentName}</strong><div className="wl-sub">ID {tx.candidateId}</div></td> : null}
        <td>
          <div>{txLabel(tx)}</div>
          <div className="wl-sub">
            {[tx.locationName, tx.receiptNo ? `Receipt ${tx.receiptNo}` : null, tx.note, tx.reversalOfId ? `Undoes #${tx.reversalOfId}` : null].filter(Boolean).join(' · ')}
          </div>
          {reversed ? <span className="wl-tag wl-tone-muted">Reversed by #{tx.reversedById}</span> : null}
          {tx.creditGiven > 0 ? <span className="wl-tag wl-tone-warn">{formatMoney(tx.creditGiven)} on credit</span> : null}
        </td>
        <td className={`wl-amount ${tx.amount < 0 ? 'is-out' : 'is-in'}`}>{tx.amount < 0 ? '−' : '+'}{formatMoney(Math.abs(tx.amount))}</td>
        <td className="wl-num"><Balance value={tx.balanceAfter} /></td>
        {canReverse ? (
          <td className="wl-actions">
            {!reversed && (tx.type === 'PURCHASE' || tx.type === 'RECHARGE') ? (
              <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={busyId != null} onClick={() => onReverse(tx)}>
                <Icon className="ti ti-back-left" /> {busyId === tx.id ? 'Reversing…' : 'Reverse'}
              </button>
            ) : null}
          </td>
        ) : null}
      </tr>
    );
  });
}

// Asks for the reason, then reverses. Resolves true when it went through.
async function promptReverse(tx, toast) {
  const reason = await promptDialog({
    title: `Reverse #${tx.id}?`,
    message: `${txLabel(tx)} of ${formatMoney(Math.abs(tx.amount))} for ${tx.studentName}. ${tx.amount < 0 ? 'The money goes back into the wallet.' : 'The money is taken out of the wallet again.'}`,
    label: 'Reason', required: true, danger: true, confirmLabel: 'Reverse',
  });
  if (reason == null) return false;
  if (!String(reason).trim()) { toast('error', 'Not reversed', 'Give a reason for the reversal.'); return false; }
  try {
    await reverseTransaction(tx.id, String(reason).trim());
    toast('success', 'Reversed', `#${tx.id} was reversed.`);
    return true;
  } catch (err) {
    toast('error', 'Not reversed', errorText(err, 'Could not reverse it.'));
    return false;
  }
}

// ── One student's wallet ────────────────────────────────────────────────────
function WalletDrawer({ candidateId, modes, onClose, onChanged }) {
  const toast = useToast();
  const { can } = usePermission();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [pinResult, setPinResult] = useState(null);
  const [sub, setSub] = useState(null); // 'recharge' | 'replace'

  const load = useCallback(async () => {
    try {
      setData(await getStudentWallet(candidateId));
      setLoadError('');
    } catch (err) {
      setLoadError(errorText(err, 'Could not load the wallet.'));
    }
  }, [candidateId]);
  useEffect(() => { load(); }, [load]);

  const card = data?.cards?.find((c) => c.status !== 'RETURNED') || null;
  const oldCards = data?.cards?.filter((c) => c.status === 'RETURNED') || [];
  const balance = data?.wallet?.balance ?? 0;

  async function run(key, fn, success) {
    if (busy) return;
    setBusy(key);
    try {
      const result = await fn();
      if (success) toast('success', ...success);
      await load();
      onChanged();
      return result;
    } catch (err) {
      toast('error', 'Not done', errorText(err, 'Something went wrong.'));
      return null;
    } finally {
      setBusy('');
    }
  }

  async function resetPin() {
    const ok = await confirmDialog({
      title: 'Reset the PIN?',
      message: `A new 4-digit PIN is sent by SMS to ${data.student.name}'s registered mobile (${data.student.mobile || 'not set'}). The old PIN stops working, and a locked card is unlocked.`,
      confirmLabel: 'Reset PIN',
    });
    if (!ok) return;
    const result = await run('pin', () => resetCardPin(card.id), null);
    if (result) { setPinResult(result); toast('success', 'PIN reset', pinDeliveryText(result)); }
  }

  async function block(blocked) {
    const ok = await confirmDialog(blocked ? {
      title: 'Block this card?', danger: true, confirmLabel: 'Block Card',
      message: 'Use this when the card is lost. It cannot be used to buy anything until it is unblocked. The balance is kept.',
    } : { title: 'Unblock this card?', confirmLabel: 'Unblock', message: 'The card can be used again with its PIN.' });
    if (!ok) return;
    await run('block', () => cardAction(card.id, blocked ? 'block' : 'unblock'), [blocked ? 'Card blocked' : 'Card unblocked', blocked ? 'It cannot be used until unblocked.' : 'It can be used again.']);
  }

  async function returnCard() {
    const ok = await confirmDialog({
      title: 'Take the card back?', danger: true, confirmLabel: 'Card Returned',
      message: 'The card is unlinked from this wallet and can be issued to someone else. The balance stays in the wallet for the next card.',
    });
    if (!ok) return;
    await run('return', () => cardAction(card.id, 'return'), ['Card returned', 'The wallet has no card now.']);
  }

  async function reverse(tx) {
    setBusy(`rev-${tx.id}`);
    const ok = await promptReverse(tx, toast);
    setBusy('');
    if (ok) { await load(); onChanged(); }
  }

  return (
    <>
      <Drawer icon="ti-wallet" title={data ? data.student.name : 'Wallet'} onClose={onClose} wide>
        {loadError ? (
          <div className="empty-state" role="alert"><Icon className="ti ti-alert" /><p>{loadError}</p>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={load}>Try Again</button></div>
        ) : !data ? (
          <div className="wl-muted">Loading…</div>
        ) : (
          <div className="wl-wallet">
            <div className="wl-summary">
              <div>
                <div className="wl-label">Balance</div>
                <Balance value={balance} large />
                <div className="wl-sub">ID {data.student.id} · mobile {data.student.mobile || 'not set'}</div>
              </div>
              {can('wallet.recharge') && data.wallet ? (
                <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setSub('recharge')} disabled={!modes.length} title={modes.length ? undefined : 'No payment mode is switched on in Settings → Payments'}>
                  <Icon className="ti ti-plus" /> Recharge
                </button>
              ) : null}
            </div>
            {balance < 0 ? <div className="wl-banner"><Icon className="ti ti-info-circle" /> {formatMoney(-balance)} was given on credit. No more purchases until the next recharge, which pays it back first.</div> : null}

            <div className="wl-section-title">Card</div>
            {card ? (
              <div className="wl-card">
                <div className="wl-card-main">
                  <Icon className="ti ti-credit-card" />
                  <div>
                    <div className="wl-mono wl-uid">{card.uid}</div>
                    <div className="wl-sub">Issued {when(card.issuedAt)} · PIN set {when(card.pinSetAt)} · last used {when(card.lastUsedAt)}</div>
                  </div>
                  <CardStatus card={card} />
                </div>
                {can('wallet.cards.manage') ? (
                  <div className="wl-card-actions">
                    <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={!!busy} onClick={resetPin}><Icon className="ti ti-key" /> {busy === 'pin' ? 'Resetting…' : 'Reset PIN'}</button>
                    <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={!!busy} onClick={() => block(card.status !== 'BLOCKED')}>
                      <Icon className={`ti ${card.status === 'BLOCKED' ? 'ti-unlock' : 'ti-na'}`} /> {card.status === 'BLOCKED' ? 'Unblock' : 'Block (lost)'}
                    </button>
                    <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={!!busy} onClick={() => setSub('replace')}><Icon className="ti ti-exchange-vertical" /> Replace card</button>
                    <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={!!busy} onClick={returnCard}><Icon className="ti ti-share-alt" /> Card returned</button>
                  </div>
                ) : null}
                <PinNotice result={pinResult} />
              </div>
            ) : (
              <div className="wl-card wl-card-empty">
                <span>No card linked.</span>
                {can('wallet.cards.manage') ? <button type="button" className="legacy-btn legacy-btn-primary legacy-btn-small" onClick={() => setSub('replace')}><Icon className="ti ti-plus" /> Issue card</button> : null}
              </div>
            )}
            {oldCards.length ? <div className="wl-sub">Earlier cards: {oldCards.map((c) => c.uid).join(', ')}</div> : null}

            <div className="wl-section-title">History <small>(newest first{data.transactions.length >= 200 ? ', latest 200' : ''})</small></div>
            {data.transactions.length === 0 ? <div className="wl-muted">No recharges or purchases yet.</div> : (
              <div className="students-table-container">
                <table className="students-table wl-table">
                  <thead><tr><th>When</th><th>What</th><th className="wl-num">Amount</th><th className="wl-num">Balance</th>{can('wallet.reverse') ? <th /> : null}</tr></thead>
                  <tbody>
                    <TransactionRows rows={data.transactions} canReverse={can('wallet.reverse')} onReverse={reverse} busyId={busy.startsWith('rev-') ? Number(busy.slice(4)) : null} />
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Drawer>
      {sub === 'recharge' && data ? (
        <RechargeDrawer
          student={data.student} balance={balance} modes={modes} onClose={() => setSub(null)}
          onDone={(result) => { setSub(null); toast('success', 'Recharged', `New balance ${formatMoney(result.wallet.balance)}.`); load(); onChanged(); }}
        />
      ) : null}
      {sub === 'replace' && data ? (
        <IssueCardDrawer student={data.student} onClose={() => { setSub(null); load(); }} onIssued={() => onChanged()} />
      ) : null}
    </>
  );
}

// ── Wallet settings (super admins: the `wallet` group of Settings) ──────────
function WalletSettingsDrawer({ onClose }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const toRupees = (p) => String((Number(p) || 0) / 100);

  useEffect(() => {
    loadSettings().then((all) => {
      const w = all.groups?.wallet || {};
      setForm({
        minRecharge: toRupees(w.minRecharge), maxRecharge: toRupees(w.maxRecharge), maxSale: toRupees(w.maxSale),
        pinMaxFailures: String(w.pinMaxFailures ?? 5), pinSmsTemplateId: w.pinSmsTemplateId || '',
      });
    }).catch((err) => setLoadError(errorText(err, 'Could not load the settings.')));
  }, []);

  const set = (field, value) => { setForm((f) => ({ ...f, [field]: value })); setErrors((e) => ({ ...e, [field]: undefined })); };

  async function submit() {
    const found = {};
    ['minRecharge', 'maxRecharge', 'maxSale'].forEach((k) => { const p = rupeesInputError(form[k], 'Amount'); if (p) found[k] = p; });
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await saveSettingsGroup('wallet', {
        minRecharge: rupeesToPaise(form.minRecharge), maxRecharge: rupeesToPaise(form.maxRecharge), maxSale: rupeesToPaise(form.maxSale),
        pinMaxFailures: Number(form.pinMaxFailures), pinSmsTemplateId: form.pinSmsTemplateId.trim(),
      });
      toast('success', 'Saved', 'Wallet settings saved.');
      onClose();
    } catch (err) {
      const fields = apiFieldErrors(err);
      setErrors(fields);
      toast('error', 'Not saved', errorText(err, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      icon="ti-settings" title="Wallet settings" onClose={onClose} busy={busy} onSubmit={form ? submit : () => {}}
      footer={form ? <button type="submit" className="legacy-btn legacy-btn-success" disabled={busy}><Icon className="ti ti-check" /> {busy ? 'Saving…' : 'Save'}</button> : null}
    >
      {loadError ? <div className="loc-form-error wl-error" role="alert"><Icon className="ti ti-alert" /><span>{loadError}</span></div> : null}
      {!form ? (!loadError ? <div className="wl-muted">Loading…</div> : null) : (
        <>
          <div className="asset-form-section">
            <div className="asset-form-section-title"><Icon className="ti ti-money" /> Limits</div>
            <div className="asset-form-grid">
              <Field label="Smallest recharge (₹)" error={errors.minRecharge}><input type="text" inputMode="decimal" className="float-control" value={form.minRecharge} onChange={(e) => set('minRecharge', e.target.value)} /></Field>
              <Field label="Largest recharge (₹)" error={errors.maxRecharge}><input type="text" inputMode="decimal" className="float-control" value={form.maxRecharge} onChange={(e) => set('maxRecharge', e.target.value)} /></Field>
              <Field label="Largest single sale (₹)" error={errors.maxSale}><input type="text" inputMode="decimal" className="float-control" value={form.maxSale} onChange={(e) => set('maxSale', e.target.value)} /></Field>
              <Field label="Wrong PINs before the card locks" error={errors.pinMaxFailures}>
                <Select className="float-control" value={form.pinMaxFailures} onChange={(e) => set('pinMaxFailures', e.target.value)}>
                  {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={String(n)}>{n}</option>)}
                </Select>
              </Field>
            </div>
          </div>
          <div className="asset-form-section">
            <div className="asset-form-section-title"><Icon className="ti ti-email" /> PIN SMS</div>
            <Field label="MSG91 template ID" error={errors.pinSmsTemplateId} full hint="A DLT-registered Flow template with the variables ##pin## and ##card## (last 4 of the card). Until it is set, PINs are not sent.">
              <input type="text" className="float-control wl-mono" maxLength={64} value={form.pinSmsTemplateId} onChange={(e) => set('pinSmsTemplateId', e.target.value)} />
            </Field>
          </div>
        </>
      )}
    </Drawer>
  );
}

// ── Transactions tab ────────────────────────────────────────────────────────
function TransactionsTab({ refreshKey, onChanged }) {
  const toast = useToast();
  const { can } = usePermission();
  const [stations, setStations] = useState([]);
  const [filters, setFilters] = useState({ type: '', stationId: '', from: '', to: instituteToday() });
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  useEffect(() => { listStations().then(setStations).catch(() => {}); }, []);

  const load = useCallback(async () => {
    try {
      setResult(await listTransactions(filters, { page, size: 50 }));
      setError('');
    } catch (err) {
      setError(errorText(err, 'Could not load transactions.'));
    }
  }, [filters, page]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const set = (key, value) => { setFilters((f) => ({ ...f, [key]: value })); setPage(1); };
  const pages = result ? Math.max(1, Math.ceil(result.total / 50)) : 1;

  async function reverse(tx) {
    setBusyId(tx.id);
    const ok = await promptReverse(tx, toast);
    setBusyId(null);
    if (ok) { load(); onChanged(); }
  }

  return (
    <>
      <div className="filter-bar wl-filters">
        <Select value={filters.type} onChange={(e) => set('type', e.target.value)} aria-label="Type">
          <option value="">Every type</option>
          {TRANSACTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </Select>
        <Select value={filters.stationId} onChange={(e) => set('stationId', e.target.value)} aria-label="Station">
          <option value="">Every station</option>
          {stations.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.locationName}</option>)}
        </Select>
        <label className="wl-date">From <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set('from', e.target.value)} /></label>
        <label className="wl-date">To <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set('to', e.target.value)} /></label>
      </div>
      {result ? (
        <div className="wl-sums">
          <span>Recharges <strong>{formatMoney(result.sums.recharges)}</strong></span>
          <span>Purchases <strong>{formatMoney(result.sums.purchases)}</strong></span>
          <span>Given on credit <strong>{formatMoney(result.sums.credit)}</strong></span>
          <span className="wl-muted">Reversed ones are left out of the sums.</span>
        </div>
      ) : null}
      <div className="students-table-container">
        <table className="students-table wl-table">
          <thead><tr><th>When</th><th>Student</th><th>What</th><th className="wl-num">Amount</th><th className="wl-num">Balance after</th>{can('wallet.reverse') ? <th /> : null}</tr></thead>
          <tbody>
            {error ? (
              <tr><td colSpan={6}><div className="empty-state" role="alert"><Icon className="ti ti-alert" /><p>{error}</p><button type="button" className="legacy-btn legacy-btn-default" onClick={load}>Try Again</button></div></td></tr>
            ) : !result ? (
              <tr><td colSpan={6}><div className="wl-muted">Loading…</div></td></tr>
            ) : result.rows.length === 0 ? (
              <tr><td colSpan={6}><div className="empty-state"><Icon className="ti ti-receipt" /><p>No transactions match.</p></div></td></tr>
            ) : (
              <TransactionRows rows={result.rows} showStudent canReverse={can('wallet.reverse')} onReverse={reverse} busyId={busyId} />
            )}
          </tbody>
        </table>
      </div>
      {result && pages > 1 ? (
        <div className="pagination-container">
          <div className="pagination-info">Page {page} of {pages} · {result.total} transactions</div>
          <div className="wl-pager">
            <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function WalletPage() {
  const { can, isSuperAdmin } = usePermission();
  const [tab, setTab] = useState('wallets');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null); // candidateId
  const [drawer, setDrawer] = useState(null); // 'issue' | 'settings'
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => { setDebounced(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    try {
      setData(await listWallets({ searchKey: debounced, filter, page, size: PAGE_SIZE }));
      setError('');
    } catch (err) {
      setError(errorText(err, 'Could not load the wallets.'));
    }
  }, [debounced, filter, page]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const changed = useCallback(() => setRefreshKey((k) => k + 1), []);
  const totals = data?.totals;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const stat = (value) => (totals ? value : '—');
  const modes = useMemo(() => data?.modes || [], [data]);

  return (
    <section className="wallet-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-wallet" /></span>
          <div>
            <h2>Crispr Wallet</h2>
            <p>Student RFID cards, counter recharges and cashless purchases at the vending stations.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            can('wallet.cards.manage') && { key: 'issue', icon: 'ti-plus', label: 'Issue Card', onSelect: () => setDrawer('issue') },
            isSuperAdmin && { key: 'settings', icon: 'ti-settings', label: 'Wallet settings', note: 'Limits, PIN lockout and the PIN SMS template', onSelect: () => setDrawer('settings') },
          ]}
        />
      </div>

      <div className="wl-stats" aria-live="polite">
        <div className="wl-stat"><Icon className="ti ti-id-badge" /><div><p className="wl-stat-value">{stat(totals?.wallets)}</p><p className="wl-stat-label">Wallets</p></div></div>
        <div className="wl-stat"><Icon className="ti ti-wallet" /><div><p className="wl-stat-value">{stat(formatMoney(totals?.balance))}</p><p className="wl-stat-label">Held in wallets</p></div></div>
        <div className="wl-stat warn"><Icon className="ti ti-alert" /><div><p className="wl-stat-value">{stat(formatMoney(totals?.outstandingCredit))}</p><p className="wl-stat-label">Out on credit</p></div></div>
        <div className="wl-stat good"><Icon className="ti ti-shopping-cart" /><div><p className="wl-stat-value">{stat(formatMoney(totals?.todaySales))}</p><p className="wl-stat-label">Sales today</p></div></div>
      </div>

      <div className="section-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'wallets'} className={tab === 'wallets' ? 'is-on' : ''} onClick={() => setTab('wallets')}><Icon className="ti ti-id-badge" /> Wallets</button>
        <button type="button" role="tab" aria-selected={tab === 'transactions'} className={tab === 'transactions' ? 'is-on' : ''} onClick={() => setTab('transactions')}><Icon className="ti ti-receipt" /> Transactions</button>
      </div>

      {tab === 'transactions' ? <TransactionsTab refreshKey={refreshKey} onChanged={changed} /> : (
        <>
          <div className="filter-bar">
            <div className="search-wrapper">
              <Icon className="ti ti-search" />
              <input type="text" className="search-input" placeholder="Search by name, mobile, ID or card number…" value={search} maxLength={80} onChange={(e) => setSearch(e.target.value)} aria-label="Search wallets" />
            </div>
            <div className="wl-seg" role="tablist" aria-label="Filter wallets">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} className={filter === f.key ? 'is-on' : ''} onClick={() => { setFilter(f.key); setPage(1); }}>{f.label}</button>
              ))}
            </div>
          </div>

          <div className="students-table-container">
            <table className="students-table wl-table">
              <thead><tr><th>Student</th><th>Card</th><th className="wl-num">Balance</th><th>Last used</th></tr></thead>
              <tbody>
                {error ? (
                  <tr><td colSpan={4}><div className="empty-state" role="alert"><Icon className="ti ti-alert" /><p>{error}</p><button type="button" className="legacy-btn legacy-btn-default" onClick={load}>Try Again</button></div></td></tr>
                ) : !data ? (
                  [...Array(5)].map((_, i) => <tr key={i}>{[...Array(4)].map((__, j) => <td key={j}><div className="skeleton-line skeleton-short" /></td>)}</tr>)
                ) : data.rows.length === 0 ? (
                  <tr><td colSpan={4}><div className="empty-state"><Icon className="ti ti-wallet" />
                    <p>{debounced || filter !== 'all' ? 'No wallet matches.' : 'No wallets yet. Issue a card to a student to start.'}</p></div></td></tr>
                ) : data.rows.map((row) => (
                  <tr key={row.id} className="wl-click" tabIndex={0} onClick={() => setOpen(row.candidateId)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(row.candidateId); }}>
                    <td><strong>{row.studentName}</strong><div className="wl-sub">ID {row.candidateId}{row.mobile ? ` · ${row.mobile}` : ''}</div></td>
                    <td>{row.card ? <><div className="wl-mono">{row.card.uid}</div><CardStatus card={row.card} /></> : <CardStatus card={null} />}</td>
                    <td className="wl-num"><Balance value={row.balance} /></td>
                    <td>{when(row.lastUsedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data && pages > 1 ? (
            <div className="pagination-container">
              <div className="pagination-info">Page {page} of {pages} · {data.total} wallets</div>
              <div className="wl-pager">
                <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            </div>
          ) : null}
        </>
      )}

      {open ? <WalletDrawer key={open} candidateId={open} modes={modes} onClose={() => setOpen(null)} onChanged={changed} /> : null}
      {drawer === 'issue' ? <IssueCardDrawer onClose={() => setDrawer(null)} onIssued={changed} /> : null}
      {drawer === 'settings' ? <WalletSettingsDrawer onClose={() => setDrawer(null)} /> : null}
    </section>
  );
}
