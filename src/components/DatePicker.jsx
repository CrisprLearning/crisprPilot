import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { instituteToday } from '../lib/instituteTime';
import './DatePicker.css';

// The console's date, month, time and date-and-time pickers, and its date
// range picker. One look everywhere: a field with a calendar (or clock) mark
// that opens a panel placed against the window, so a drawer, a dialog or a
// filter popup never cuts it off.
//
//   <DateInput type="date" value="2026-12-23" min max onChange={(event) => …event.target.value} />
//
// DateInput is a drop-in for <input type="date | month | time | datetime-local">:
// the same value formats ('YYYY-MM-DD', 'YYYY-MM', 'HH:MM', 'YYYY-MM-DDTHH:MM'),
// the same min / max / step / disabled / required, and onChange is called with
// an event-like `{ target: { value, name, id } }`. Its class names stay on the
// field, so each form's own styling of the field still applies.
//
//   <DateRangePicker from to onChange={({ from, to }) => …} presets maxDays />
//
// DateRangePicker is one button for a From / To pair: quick choices on the
// left, a calendar on the right where the first click is From and the second To.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON = MONTHS.map((name) => name.slice(0, 3));
const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;
const MONTH_RE = /^(\d{4})-(\d{2})/;
const TIME_RE = /^(\d{2}):(\d{2})/;

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`; // m is 0-based
const monthKey = (y, m) => `${y}-${pad(m + 1)}`;

/** The calendar day `by` days from 'YYYY-MM-DD'. */
export function shiftDay(key, by) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
}

/** "23 Dec 2026" from 'YYYY-MM-DD'; '' for none. */
export function formatDay(key) {
  const match = DAY_RE.exec(key || '');
  return match ? `${Number(match[3])} ${MON[Number(match[2]) - 1]} ${match[1]}` : '';
}
function formatMonth(key) {
  const match = MONTH_RE.exec(key || '');
  return match ? `${MON[Number(match[2]) - 1]} ${match[1]}` : '';
}
/** "9:30 AM" from 'HH:MM'; '' for none. */
export function formatTime(value) {
  const match = TIME_RE.exec(value || '');
  if (!match) return '';
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}
function formatValue(type, value) {
  if (!value) return '';
  if (type === 'month') return formatMonth(value);
  if (type === 'time') return formatTime(value);
  if (type === 'datetime-local') {
    const [day, time] = String(value).split('T');
    return [formatDay(day), formatTime(time)].filter(Boolean).join(', ');
  }
  return formatDay(value);
}

const PLACEHOLDER = { date: 'Select date', month: 'Select month', time: 'Select time', 'datetime-local': 'Select date and time' };
const PANEL_SIZE = { date: [292, 372], month: [292, 300], time: [252, 372], 'datetime-local': [552, 400] };

// ─── The panel: placed against the window, following its field ───

function usePanel(open, anchorRef, panelRef, onClose) {
  const [rect, setRect] = useState(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Follow the field while open: scrolling, resizing and a drawer still sliding in all move it.
  useEffect(() => {
    if (!open) { setRect(null); return undefined; }
    let frame = 0;
    let last = '';
    const tick = () => {
      const r = anchorRef.current?.getBoundingClientRect();
      if (r) {
        const key = `${r.left}|${r.top}|${r.width}|${r.height}`;
        if (key !== last) { last = key; setRect(r); }
      }
      frame = window.requestAnimationFrame(tick);
    };
    tick();
    return () => window.cancelAnimationFrame(frame);
  }, [open, anchorRef]);

  // Close on a press outside; keep the panel's own presses away from the page's
  // "click outside" handlers, which would take the panel for outside.
  useEffect(() => {
    if (!open) return undefined;
    function onDown(event) {
      if (anchorRef.current?.contains(event.target) || panelRef.current?.contains(event.target)) return;
      closeRef.current();
    }
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [open, anchorRef, panelRef]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return undefined;
    const stop = (event) => event.stopPropagation();
    panel.addEventListener('mousedown', stop);
    return () => panel.removeEventListener('mousedown', stop);
  }, [open, rect, panelRef]);

  return rect;
}

function placePanel(rect, [width, height]) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const below = vh - rect.bottom - 12;
  const above = rect.top - 12;
  const up = below < height && above > below;
  const left = Math.max(8, Math.min(rect.left, vw - Math.min(width, vw - 16) - 8));
  return up
    ? { left, bottom: vh - rect.top + 6, maxHeight: Math.max(200, above) }
    : { left, top: rect.bottom + 6, maxHeight: Math.max(200, below) };
}

// ─── The calendar: days of a month, months of a year, or a page of years ───

function Calendar({ view, onView, today, min, max, selected, from, to, cursor, onPick, onHover, monthOnly }) {
  const { y, m, mode } = view;
  const minDay = (min || '').slice(0, 10);
  const maxDay = (max || '').slice(0, 10);

  if (mode === 'years') {
    const start = y - (((y % 12) + 12) % 12);
    return (
      <div className="dp-cal">
        <div className="dp-cal-head">
          <button type="button" className="dp-nav" onClick={() => onView({ ...view, y: y - 12 })} aria-label="Earlier years"><Icon className="ti ti-angle-left" /></button>
          <span className="dp-title is-static">{start} – {start + 11}</span>
          <button type="button" className="dp-nav" onClick={() => onView({ ...view, y: y + 12 })} aria-label="Later years"><Icon className="ti ti-angle-right" /></button>
        </div>
        <div className="dp-grid dp-grid-wide">
          {Array.from({ length: 12 }, (_, index) => start + index).map((year) => {
            const off = (minDay && String(year) < minDay.slice(0, 4)) || (maxDay && String(year) > maxDay.slice(0, 4));
            return <button key={year} type="button" disabled={!!off} className={`dp-cell${year === y ? ' is-on' : ''}${String(year) === today.slice(0, 4) ? ' is-today' : ''}`} onClick={() => onView({ ...view, y: year, mode: 'months' })}>{year}</button>;
          })}
        </div>
      </div>
    );
  }

  if (mode === 'months') {
    return (
      <div className="dp-cal">
        <div className="dp-cal-head">
          <button type="button" className="dp-nav" onClick={() => onView({ ...view, y: y - 1 })} aria-label="Previous year"><Icon className="ti ti-angle-left" /></button>
          <button type="button" className="dp-title" onClick={() => onView({ ...view, mode: 'years' })} aria-label="Choose a year">{y} <Icon className="ti ti-angle-down" /></button>
          <button type="button" className="dp-nav" onClick={() => onView({ ...view, y: y + 1 })} aria-label="Next year"><Icon className="ti ti-angle-right" /></button>
        </div>
        <div className="dp-grid dp-grid-wide">
          {MON.map((name, index) => {
            const key = monthKey(y, index);
            const off = (minDay && key < minDay.slice(0, 7)) || (maxDay && key > maxDay.slice(0, 7));
            const on = monthOnly ? selected === key : (selected || '').slice(0, 7) === key;
            return (
              <button key={name} type="button" disabled={!!off} className={`dp-cell${on ? ' is-on' : ''}${key === today.slice(0, 7) ? ' is-today' : ''}${cursor === key ? ' is-cursor' : ''}`}
                onClick={() => (monthOnly ? onPick(key) : onView({ y, m: index, mode: 'days' }))}>{name}</button>
            );
          })}
        </div>
      </div>
    );
  }

  const lead = new Date(Date.UTC(y, m, 1)).getUTCDay();
  const first = shiftDay(dayKey(y, m, 1), -lead);
  const days = Array.from({ length: 42 }, (_, index) => shiftDay(first, index));
  const thisMonth = monthKey(y, m);
  const step = (by) => { const next = new Date(Date.UTC(y, m + by, 1)); onView({ y: next.getUTCFullYear(), m: next.getUTCMonth(), mode: 'days' }); };
  return (
    <div className="dp-cal">
      <div className="dp-cal-head">
        <button type="button" className="dp-nav" onClick={() => step(-1)} aria-label="Previous month"><Icon className="ti ti-angle-left" /></button>
        <button type="button" className="dp-title" onClick={() => onView({ ...view, mode: 'months' })} aria-label="Choose a month and year">{MONTHS[m]} {y} <Icon className="ti ti-angle-down" /></button>
        <button type="button" className="dp-nav" onClick={() => step(1)} aria-label="Next month"><Icon className="ti ti-angle-right" /></button>
      </div>
      <div className="dp-grid dp-dow" aria-hidden="true">{DOW.map((name) => <span key={name}>{name}</span>)}</div>
      <div className="dp-grid" onMouseLeave={onHover ? () => onHover('') : undefined}>
        {days.map((key) => {
          const off = (minDay && key < minDay) || (maxDay && key > maxDay);
          const inRange = from && to && key > from && key < to;
          const classes = ['dp-cell', 'dp-day'];
          if (key.slice(0, 7) !== thisMonth) classes.push('is-out');
          if (key === today) classes.push('is-today');
          if (key === selected || key === from || key === to) classes.push('is-on');
          if (inRange) classes.push('in-range');
          if (from && to && from !== to && key === from) classes.push('is-start');
          if (from && to && from !== to && key === to) classes.push('is-end');
          if (key === cursor) classes.push('is-cursor');
          return (
            <button key={key} type="button" disabled={!!off} className={classes.join(' ')} aria-label={formatDay(key)} aria-pressed={key === selected}
              onClick={() => onPick(key)} onMouseEnter={onHover ? () => onHover(key) : undefined}>{Number(key.slice(8))}</button>
          );
        })}
      </div>
    </div>
  );
}

// ─── The time of day: typed, or picked from the hours and minutes ───

function TimePanel({ value, onChange, step }) {
  const match = TIME_RE.exec(value || '');
  const hour24 = match ? Number(match[1]) : null;
  const minute = match ? Number(match[2]) : null;
  const [draftPm, setDraftPm] = useState(false);
  const pm = hour24 === null ? draftPm : hour24 >= 12;
  const hour12 = hour24 === null ? null : hour24 % 12 || 12;

  const every = step && step % 60 === 0 && step / 60 > 1 && 60 % (step / 60) === 0 && step / 60 <= 30 ? step / 60 : 5;
  const minutes = Array.from({ length: 60 / every }, (_, index) => index * every);

  const emit = (h12, min, isPm) => onChange(`${pad((h12 % 12) + (isPm ? 12 : 0))}:${pad(min)}`);
  const setHour = (h12) => emit(h12, minute ?? 0, pm);
  const setMinute = (min) => emit(hour12 ?? 9, min, pm);
  const setPm = (isPm) => { setDraftPm(isPm); if (hour12 !== null) emit(hour12, minute ?? 0, isPm); };
  const digits = (text) => text.replace(/\D/g, '').slice(-2);

  return (
    <div className="dp-time">
      <div className="dp-time-read">
        <input type="text" inputMode="numeric" aria-label="Hour" placeholder="--" value={hour12 === null ? '' : pad(hour12)}
          onFocus={(event) => event.target.select()}
          onChange={(event) => { let n = Number(digits(event.target.value)); if (n > 12) n %= 10; if (n >= 1) setHour(n); }} />
        <span aria-hidden="true">:</span>
        <input type="text" inputMode="numeric" aria-label="Minute" placeholder="--" value={minute === null ? '' : pad(minute)}
          onFocus={(event) => event.target.select()}
          onChange={(event) => { let n = Number(digits(event.target.value)); if (n > 59) n %= 10; setMinute(n); }} />
        <div className="dp-ampm" role="group" aria-label="AM or PM">
          <button type="button" className={!pm ? 'is-on' : ''} aria-pressed={!pm} onClick={() => setPm(false)}>AM</button>
          <button type="button" className={pm ? 'is-on' : ''} aria-pressed={pm} onClick={() => setPm(true)}>PM</button>
        </div>
      </div>
      <div className="dp-time-label">Hour</div>
      <div className="dp-grid dp-grid-time">
        {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => <button key={h} type="button" className={`dp-cell${hour12 === h ? ' is-on' : ''}`} onClick={() => setHour(h)}>{h}</button>)}
      </div>
      <div className="dp-time-label">Minute</div>
      <div className="dp-grid dp-grid-time">
        {minutes.map((min) => <button key={min} type="button" className={`dp-cell${minute === min ? ' is-on' : ''}`} onClick={() => setMinute(min)}>{pad(min)}</button>)}
      </div>
    </div>
  );
}

// Where the calendar opens: on the value, else on today, kept inside min / max.
function startView(type, value, min, max, today) {
  let key = DAY_RE.test(value || '') || (type === 'month' && MONTH_RE.test(value || '')) ? value : today;
  if (!value) {
    if (max && key.slice(0, max.length) > max) key = max;
    if (min && key.slice(0, min.length) < min) key = min;
  }
  return { y: Number(key.slice(0, 4)), m: Number(key.slice(5, 7)) - 1, mode: type === 'month' ? 'months' : 'days' };
}

function nowTime() {
  const now = new Date(); // the wall clock of this computer, as a native time field's "now" is
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export default function DateInput({
  type = 'date', value, defaultValue, onChange, min, max, step,
  disabled = false, required = false, readOnly = false,
  className = '', style, id, name, title, placeholder, autoFocus,
  // A native field's own "open the picker" helpers are not needed here.
  onClick: _onClick, onKeyDown: _onKeyDown,
  onFocus, onBlur,
  ...rest
}) {
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue ?? '');
  const current = String((controlled ? value : inner) ?? '');
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(null);
  const [cursor, setCursor] = useState('');
  const inputRef = useRef(null);
  const panelRef = useRef(null);
  const rect = usePanel(open, inputRef, panelRef, () => setOpen(false));

  const today = instituteToday();
  const hasDay = type === 'date' || type === 'datetime-local';
  const hasTime = type === 'time' || type === 'datetime-local';
  const day = hasDay ? current.slice(0, 10) : '';
  const time = type === 'time' ? current.slice(0, 5) : type === 'datetime-local' ? (current.split('T')[1] || '').slice(0, 5) : '';
  const locked = disabled || readOnly;

  function emit(next) {
    if (!controlled) setInner(next);
    if (next !== current) {
      const target = { value: next, name, id, type };
      onChange?.({ target, currentTarget: target });
    }
  }
  function close(focus) {
    setOpen(false);
    if (focus) inputRef.current?.focus();
  }
  function openPanel() {
    if (locked) return;
    setView(startView(type, type === 'month' ? current : day, min, max, today));
    setCursor(type === 'month' ? current : day);
    setOpen(true);
  }

  function pickDay(key) {
    if (type === 'date') { emit(key); close(true); return; }
    emit(`${key}T${time || '09:00'}`);
  }
  const pickMonth = (key) => { emit(key); close(true); };
  const pickTime = (next) => emit(type === 'time' ? next : `${day || today}T${next}`);
  function pickNow() {
    if (type === 'date') emit(today);
    else if (type === 'month') emit(today.slice(0, 7));
    else if (type === 'time') emit(nowTime());
    else emit(`${today}T${nowTime()}`);
    if (!hasTime) close(true);
    else setView(startView(type, today, min, max, today));
  }
  const allowed = (key) => !(min && key < min.slice(0, key.length)) && !(max && key > max.slice(0, key.length));

  function onKeyDown(event) {
    if (event.key === 'Tab') { setOpen(false); return; }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (locked) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); openPanel(); }
      else if ((event.key === 'Backspace' || event.key === 'Delete') && !required && current) { event.preventDefault(); emit(''); }
      else if (event.key.length === 1) event.preventDefault(); // the value is picked, not typed
      return;
    }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.nativeEvent.stopPropagation(); close(true); return; }
    event.preventDefault();
    if (type === 'time') { if (event.key === 'Enter') close(true); return; }
    // The arrows walk the calendar from the field, so the focus never leaves it.
    if (view.mode === 'days') {
      const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
      if (by) {
        const next = shiftDay(DAY_RE.test(cursor) ? cursor : dayKey(view.y, view.m, 1), by);
        if (allowed(next)) { setCursor(next); setView({ y: Number(next.slice(0, 4)), m: Number(next.slice(5, 7)) - 1, mode: 'days' }); }
      } else if (event.key === 'Enter' && DAY_RE.test(cursor)) pickDay(cursor);
    } else if (view.mode === 'months' && type === 'month') {
      const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[event.key];
      if (by) {
        const base = MONTH_RE.test(cursor) ? cursor : monthKey(view.y, 0);
        const moved = new Date(Date.UTC(Number(base.slice(0, 4)), Number(base.slice(5, 7)) - 1 + by, 1));
        const next = monthKey(moved.getUTCFullYear(), moved.getUTCMonth());
        if (allowed(next)) { setCursor(next); setView({ ...view, y: moved.getUTCFullYear() }); }
      } else if (event.key === 'Enter' && MONTH_RE.test(cursor)) pickMonth(cursor);
    }
  }

  let panel = null;
  if (open && rect && view) {
    panel = createPortal(
      <div ref={panelRef} className={`dp-pop dp-pop-${type}`} style={placePanel(rect, PANEL_SIZE[type])} role="dialog" aria-label={rest['aria-label'] || PLACEHOLDER[type]}>
        <div className="dp-body">
          {type !== 'time' ? (
            <Calendar view={view} onView={setView} today={today} min={min} max={max} monthOnly={type === 'month'}
              selected={type === 'month' ? current : day} cursor={cursor} onPick={type === 'month' ? pickMonth : pickDay} />
          ) : null}
          {hasTime ? <TimePanel value={time} onChange={pickTime} step={Number(step) || 0} /> : null}
        </div>
        <div className="dp-foot">
          <button type="button" className="dp-link" disabled={!hasTime && !allowed(type === 'month' ? today.slice(0, 7) : today)} onClick={pickNow}>{type === 'date' ? 'Today' : type === 'month' ? 'This month' : 'Now'}</button>
          {!required && current ? <button type="button" className="dp-link is-quiet" onClick={() => { emit(''); close(true); }}>Clear</button> : null}
          {hasTime ? <button type="button" className="dp-done" onClick={() => close(true)}>Done</button> : null}
        </div>
      </div>,
      document.body,
    );
  }

  const plain = !className && !style;
  return (
    <>
      <input
        {...rest}
        ref={inputRef}
        type="text"
        inputMode="none"
        autoComplete="off"
        spellCheck={false}
        id={id}
        name={name}
        title={title}
        autoFocus={autoFocus}
        disabled={disabled}
        required={required}
        aria-readonly={readOnly || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-value={current}
        size={{ date: 12, month: 9, time: 8, 'datetime-local': 21 }[type]}
        className={`dp-input dp-input-${hasDay || type === 'month' ? 'day' : 'time'}${plain ? ' dp-input-plain' : ''}${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
        style={style}
        placeholder={placeholder || PLACEHOLDER[type]}
        value={formatValue(type, current)}
        onChange={() => {}}
        onPaste={(event) => event.preventDefault()}
        onClick={() => (open ? setOpen(false) : openPanel())}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
      />
      {panel}
    </>
  );
}

// ─── A From / To pair behind one button ───

/** The usual quick choices of a filter that looks back: today, the last days, this month and the last. */
export function pastPresets(today = instituteToday()) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = shiftDay(monthStart, -1);
  return [
    { id: 'today', label: 'Today', from: today, to: today },
    { id: 'yesterday', label: 'Yesterday', from: shiftDay(today, -1), to: shiftDay(today, -1) },
    { id: 'last7', label: 'Last 7 days', from: shiftDay(today, -6), to: today },
    { id: 'last30', label: 'Last 30 days', from: shiftDay(today, -29), to: today },
    { id: 'month', label: 'This month', from: monthStart, to: today },
    { id: 'lastMonth', label: 'Last month', from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
  ];
}

function rangeLabel(from, to, presets, placeholder) {
  const preset = presets.find((item) => item.from === from && item.to === to);
  if (preset && from) return preset.label;
  if (from && to) return from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}`;
  if (from) return `From ${formatDay(from)}`;
  if (to) return `Until ${formatDay(to)}`;
  return placeholder;
}

export function DateRangePicker({
  from = '', to = '', onChange, presets, min, max, maxDays,
  placeholder = 'Any date', clearable = true, block = false, disabled = false,
  className = '', 'aria-label': ariaLabel, ...rest
}) {
  const today = instituteToday();
  const choices = presets || pastPresets(today);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ from: '', to: '' });
  const [hover, setHover] = useState('');
  const [view, setView] = useState(null);
  const btnRef = useRef(null);
  const panelRef = useRef(null);

  // Closing with only a From picked keeps it as an open-ended range.
  function close(focus) {
    if (open && draft.from && !draft.to && (draft.from !== from || to)) onChange?.({ from: draft.from, to: '' });
    setOpen(false);
    setHover('');
    if (focus) btnRef.current?.focus();
  }
  const rect = usePanel(open, btnRef, panelRef, () => close(false));

  function toggle() {
    if (open) { close(false); return; }
    setDraft({ from, to });
    setView(startView('date', from || to, min, max, today));
    setOpen(true);
  }
  function apply(next) {
    setDraft(next);
    onChange?.(next);
    setOpen(false);
    setHover('');
    btnRef.current?.focus();
  }
  function pickDay(key) {
    if (!draft.from || draft.to || key < draft.from) { setDraft({ from: key, to: '' }); return; }
    apply({ from: draft.from, to: key });
  }

  // While the end is being picked, the days past the longest range are off.
  const picking = !!draft.from && !draft.to;
  const lastDay = picking && maxDays ? shiftDay(draft.from, maxDays) : '';
  const calMax = lastDay && (!max || lastDay < max) ? lastDay : max;
  const shownTo = draft.to || (picking && hover && hover >= draft.from ? hover : '');
  const label = rangeLabel(from, to, choices, placeholder);
  const filled = !!(from || to);

  let panel = null;
  if (open && rect && view) {
    panel = createPortal(
      <div ref={panelRef} className="dp-pop dp-pop-range" style={placePanel(rect, [468, 384])} role="dialog" aria-label={ariaLabel || 'Date range'}>
        <div className="dp-body">
          <div className="dp-presets" role="listbox" aria-label="Quick choices">
            {choices.map((item) => {
              const on = item.from === from && item.to === to;
              return (
                <button key={item.id} type="button" role="option" aria-selected={on} className={`dp-preset${on ? ' is-on' : ''}`} onClick={() => apply({ from: item.from, to: item.to })}>
                  {item.label}{on ? <Icon className="ti ti-check" /> : null}
                </button>
              );
            })}
          </div>
          <Calendar view={view} onView={setView} today={today} min={min} max={calMax} from={draft.from} to={shownTo} onPick={pickDay} onHover={setHover} />
        </div>
        <div className="dp-foot">
          <span className="dp-foot-note">
            {picking ? `${formatDay(draft.from)} – pick the last day` : draft.from ? rangeLabel(draft.from, draft.to, [], '') : 'Pick the first day'}
            {maxDays ? ` (up to ${maxDays} days)` : ''}
          </span>
          {clearable && filled ? <button type="button" className="dp-link is-quiet" onClick={() => apply({ from: '', to: '' })}>Clear</button> : null}
          {picking ? <button type="button" className="dp-done" onClick={() => close(true)}>Done</button> : null}
        </div>
      </div>,
      document.body,
    );
  }

  return (
    <>
      <button {...rest} ref={btnRef} type="button" disabled={disabled}
        className={`dp-range-btn${filled ? ' active' : ''}${open ? ' open' : ''}${block ? ' is-block' : ''}${className ? ` ${className}` : ''}`}
        onClick={toggle}
        onKeyDown={(event) => { if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.nativeEvent.stopPropagation(); close(true); } }}
        aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open}>
        <span className="dp-range-label"><Icon className="ti ti-calendar" /> <span>{label}</span></span>
        <Icon className={`ti ti-angle-${open ? 'up' : 'down'}`} />
      </button>
      {panel}
    </>
  );
}
