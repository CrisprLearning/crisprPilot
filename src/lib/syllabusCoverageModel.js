// Formatting and small rules for Syllabus Coverage (Academics). Time comes
// from the API as whole minutes and is shown in hours; days are plain
// calendar dates ('YYYY-MM-DD'). No React and no network here, so it is
// tested on its own (src/lib/__tests__/syllabusCoverageModel.test.mjs).
import { formatInstitute } from './instituteTime.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The most hours one unit may be planned for (the API's 60,000 minutes). */
export const MAX_PLANNED_HOURS = 1000;
/** The most hours one hand-marked entry may log for a day. */
export const MAX_ENTRY_HOURS = 24;
export const NOTE_MAX = 500;
export const TITLE_MAX = 240;
export const SUBJECT_MAX = 120;

// 450 -> '7.5', 480 -> '8', 50 -> '0.8'. One decimal at most.
export function hoursNumber(minutes) {
  return Math.round(((Number(minutes) || 0) / 60) * 10) / 10;
}

// 450 -> '7.5 h'
export function formatHours(minutes) {
  return `${hoursNumber(minutes)} h`;
}

// What a form field shows for stored minutes: '7.5', and '' for nothing.
export function minutesToHoursInput(minutes) {
  return minutes === null || minutes === undefined || minutes === '' ? '' : String(Math.round((Number(minutes) / 60) * 100) / 100);
}

// '7.5' -> 450. Null when the text is not a number of hours.
export function hoursInputToMinutes(text) {
  const raw = String(text ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  return Math.round(Number(raw) * 60);
}

// The message for a planned-hours or taught-hours field, or '' when it is fine.
export function hoursInputError(text, { max, required = false, label = 'Hours' } = {}) {
  const raw = String(text ?? '').trim();
  if (raw === '') return required ? `${label} is required.` : '';
  const minutes = hoursInputToMinutes(raw);
  if (minutes === null) return `${label} must be a number such as 2 or 1.5.`;
  if (max && minutes > max * 60) return `${label} can be at most ${max}.`;
  return '';
}

// '2026-12-05' -> '5 Dec 2026'; anything else -> '—'
export function formatDate(iso) {
  const parts = String(iso || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '—';
  return `${parts[2]} ${MONTHS[parts[1] - 1]} ${parts[0]}`;
}

// Epoch seconds -> '5 Dec 2026, 6:30 pm' on the institute's clock.
export function formatMoment(epochSeconds) {
  if (!epochSeconds) return '—';
  return formatInstitute(epochSeconds, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) || '—';
}

export const UNIT_STATUS = {
  done: { label: 'Done', tone: 'good', icon: 'ti-check' },
  in_progress: { label: 'In progress', tone: 'info', icon: 'ti-time' },
  behind: { label: 'Behind plan', tone: 'bad', icon: 'ti-alert' },
  not_started: { label: 'Not started', tone: 'muted', icon: 'ti-minus' },
};

// How a verdict is coloured: good (on track, completed), bad (late), warn
// (cannot be projected) or muted (no plan).
export function verdictTone(verdict) {
  switch (verdict?.code) {
    case 'on_track':
    case 'done':
      return 'good';
    case 'late':
      return 'bad';
    case 'no_plan':
      return 'muted';
    default:
      return 'warn';
  }
}

// Sort key for the overview's Verdict column: the latest first when descending.
export function verdictRank(verdict) {
  switch (verdict?.code) {
    case 'late': return 3000 + (verdict.days ?? 2000);
    case 'no_pace': return 2000;
    case 'no_hours': return 1500;
    case 'no_exam_date': return 1400;
    case 'on_track': return 1000 - Math.min(999, verdict.days ?? 0);
    case 'done': return 0;
    default: return -1; // no plan
  }
}

export const EXAM_DATE_SOURCE = {
  plan: 'set for this batch',
  journey: 'from the preparation journey',
  batch_end: 'the batch end date',
};

// "about 6.5 h a week" sentence parts for the pace card.
export function paceSentence(overall) {
  if (!overall) return '';
  const pace = formatHours(overall.weeklyMinutes);
  if (overall.requiredWeeklyMinutes === null || overall.requiredWeeklyMinutes === undefined) return `${pace} a week now.`;
  return `${pace} a week now, ${formatHours(overall.requiredWeeklyMinutes)} a week needed to finish by the exam.`;
}

// Rows of the overview as an Excel sheet.
export function overviewSheet(rows) {
  const head = ['Batch', 'Centre', 'Courses', 'Instructors', 'Covered %', 'Planned hours', 'Covered hours', 'Taught hours', 'Units', 'Units done', 'Units behind plan',
    'Pace (hours a week)', 'Needed (hours a week)', 'Projected finish', 'Exam date', 'Verdict', 'Days late (-) or buffer (+)', 'Most-behind subject', 'Its verdict'];
  const body = rows.map((row) => [
    row.name,
    row.locationName || (row.type === 'ONLINE' ? 'Online' : ''),
    (row.courses || []).map((c) => c.title).join(', '),
    (row.instructors || []).map((i) => i.name).join(', '),
    row.hasPlan ? row.percent : '',
    row.hasPlan ? hoursNumber(row.plannedMinutes) : '',
    row.hasPlan ? hoursNumber(row.coveredMinutes) : '',
    row.hasPlan ? hoursNumber(row.taughtMinutes) : '',
    row.hasPlan ? row.units : '',
    row.hasPlan ? row.unitsDone : '',
    row.hasPlan ? row.unitsBehind : '',
    row.hasPlan ? hoursNumber(row.weeklyMinutes) : '',
    row.requiredWeeklyMinutes === null || row.requiredWeeklyMinutes === undefined ? '' : hoursNumber(row.requiredWeeklyMinutes),
    row.projectedFinish || '',
    row.examDate || '',
    row.verdict?.label || '',
    row.verdict?.code === 'late' && row.verdict.days !== null ? -row.verdict.days : (row.verdict?.code === 'on_track' ? row.verdict.days : ''),
    row.mostBehind?.subject || '',
    row.mostBehind?.verdict?.label || '',
  ]);
  return { sheetName: 'Syllabus coverage', rows: [head, ...body], boldRows: [0] };
}

// One batch's tracker as an Excel sheet: a summary, then every unit.
export function trackerSheet(tracker) {
  const o = tracker.overall;
  const rows = [
    ['Batch', tracker.batch.name],
    ['Exam date', tracker.examDate || ''],
    ['Covered %', o.percent],
    ['Planned hours', hoursNumber(o.plannedMinutes)],
    ['Covered hours', hoursNumber(o.coveredMinutes)],
    ['Pace (hours a week)', hoursNumber(o.weeklyMinutes)],
    ['Needed (hours a week)', o.requiredWeeklyMinutes === null ? '' : hoursNumber(o.requiredWeeklyMinutes)],
    ['Projected finish', o.projectedFinish || ''],
    ['Verdict', o.verdict.label],
    [],
    ['Subject', 'Unit', 'Planned hours', 'Taught hours', 'Scheduled hours', 'Covered %', 'Status', 'Target date', 'Started on', 'Completed on'],
  ];
  const headRow = rows.length - 1;
  tracker.subjects.forEach((subject) => {
    subject.items.forEach((item) => {
      rows.push([subject.subject, item.title, hoursNumber(item.plannedMinutes), hoursNumber(item.taughtMinutes), hoursNumber(item.scheduledMinutes), item.percent,
        UNIT_STATUS[item.status]?.label || item.status, item.targetDate || '', item.startedOn || '', item.completedOn || '']);
    });
  });
  return { sheetName: 'Coverage', rows, boldRows: [headRow] };
}
