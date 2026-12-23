import React from 'react';
import { Document, Page, View, Text, Image, Svg, Circle, Path, Line, Rect, StyleSheet } from '@react-pdf/renderer';
// Also registers the report font (Source Sans) with react-pdf.
import { BADGE_MARK, BADGE_TINT, C, Donut, TwinRing } from '../student360Report/Student360ReportDocument';
import { BADGES, badgeInfo, dayText, duration, initials, plural } from '../engagement/EngagementKit';
import { attTone, formatDate, hours, num1, scoreTone } from '../../pages/BatchPerformanceWidgets';
import {
  badgeHolders, boardEntries, byRank, chapterList, chapterName, chapterSubject, consistentStudents, flagsFor, isUnscored,
  mostDecorated, needsAttention, questionSplit, testGap, testTurnout, topStreaks,
} from '../../lib/batchPerformanceModel';
import { formatInstitute } from '../../lib/instituteTime';
import { pdfMoney, pdfMoneyCompact } from '../../lib/pdfAssets';

/**
 * Batch Performance as an A4 landscape report (react-pdf). Everything on the
 * Batch Performance screen is here, section by section and in its order. What
 * the screen keeps behind a switch, a tooltip or a page of a table (the three
 * student lists, both chapter lists, the four leaderboards, who holds each
 * badge, the figures of each day, every student) is laid out in full.
 *
 * Figures come from the page's own reads and lib/batchPerformanceModel.js;
 * nothing is worked out differently here.
 */

const W = 842 - 64; // the width inside the margins
const GAP = 10;
const TONES = {
  good: [C.good, C.goodBg], fair: [C.fair, C.fairBg], low: [C.low, C.lowBg], ghost: [C.muted, C.track],
  exam: ['#5f3dc4', '#f1ebff'], quiz: [C.teal2, '#e6f3f6'],
};
const FILL = { good: '#37a35a', fair: '#f0a51c', low: '#dd4b4b', none: '#c9d4db', series: C.teal2 };
const fill = (tone) => FILL[tone] || FILL.series;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const STREAK_TONES = { none: 'none', starting: 'low', building: 'fair', steady: 'series', strong: 'good' };

const s = StyleSheet.create({
  page: { paddingTop: 52, paddingBottom: 40, paddingHorizontal: 32, fontFamily: 'SourceSans', fontSize: 8.5, color: C.body, lineHeight: 1.3 },
  runHead: { position: 'absolute', top: 20, left: 32, right: 32, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: C.line },
  runBrand: { fontSize: 8, fontWeight: 700, color: C.teal, letterSpacing: 1.2, textTransform: 'uppercase' },
  runName: { fontSize: 8, color: C.muted },
  footLeft: { position: 'absolute', top: 570, left: 32, fontSize: 7.2, color: C.muted },
  footRight: { position: 'absolute', top: 570, right: 32, fontSize: 7.2, color: C.muted },

  cover: { marginTop: -52, marginHorizontal: -32, paddingTop: 24, paddingHorizontal: 32, paddingBottom: 52, backgroundColor: C.teal },
  coverTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  coverBrand: { fontSize: 10, fontWeight: 700, color: '#ffffff', letterSpacing: 2, textTransform: 'uppercase' },
  coverDate: { fontSize: 8, color: '#cfeaf0' },
  coverKicker: { marginTop: 18, fontSize: 9, fontWeight: 600, color: '#ffd166', letterSpacing: 1.4, textTransform: 'uppercase' },
  coverTitle: { marginTop: 3, fontSize: 25, fontWeight: 700, color: '#ffffff', lineHeight: 1.1 },
  coverMeta: { marginTop: 6, fontSize: 9.5, color: '#dff1f5' },

  hero: { marginTop: -36, flexDirection: 'row', backgroundColor: '#ffffff', borderRadius: 10, borderWidth: 1, borderColor: C.line },
  heroMain: { flex: 1, padding: 16 },
  heroScore: { width: 200, padding: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: C.soft, borderLeftWidth: 1, borderLeftColor: C.line, borderTopRightRadius: 9, borderBottomRightRadius: 9 },

  section: { flexDirection: 'row', alignItems: 'baseline', marginTop: 8, marginBottom: 9, paddingLeft: 9, borderLeftWidth: 3.5, borderLeftColor: C.gold },
  sectionTitle: { fontSize: 15, fontWeight: 700, color: C.teal, lineHeight: 1.15 },
  sectionSub: { flex: 1, marginLeft: 10, fontSize: 8.5, color: C.muted },

  row: { flexDirection: 'row', gap: GAP, marginBottom: GAP },
  card: { borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 11, backgroundColor: '#ffffff' },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 8 },
  cardTitle: { fontSize: 10.5, fontWeight: 700, color: C.ink, lineHeight: 1.2 },
  cardSub: { fontSize: 7.5, color: C.muted, marginTop: 1 },
  empty: { fontSize: 8.5, color: C.muted, fontStyle: 'italic' },
  foot: { marginTop: 7, fontSize: 7.4, color: C.muted },
  sub: { marginTop: 9, marginBottom: 4, fontSize: 8, fontWeight: 700, color: C.teal },

  stats: { flexDirection: 'row', gap: 8, marginBottom: GAP },
  stat: { flex: 1, borderRadius: 8, paddingVertical: 9, paddingHorizontal: 10, backgroundColor: C.soft, borderTopWidth: 3 },
  statLabel: { fontSize: 7.6, fontWeight: 600, color: C.body },
  statValue: { fontSize: 19, fontWeight: 700, color: C.ink, lineHeight: 1.15 },
  statUnit: { fontSize: 11, fontWeight: 600, color: C.muted },
  statSub: { fontSize: 7.2, color: C.muted, marginTop: 1 },

  minis: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  mini: { flexGrow: 1, flexBasis: '30%', backgroundColor: C.soft, borderRadius: 6, paddingVertical: 5, paddingHorizontal: 7 },
  miniLabel: { fontSize: 7, color: C.muted },
  miniValue: { fontSize: 11.5, fontWeight: 700, color: C.ink, lineHeight: 1.2 },
  miniNote: { fontSize: 6.8, color: C.muted },

  barHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 6, marginBottom: 2.5 },
  barName: { flex: 1, fontSize: 8.5, fontWeight: 600, color: C.ink },
  barTag: { fontSize: 7, fontWeight: 400, color: C.muted },
  barValue: { fontSize: 8.5, fontWeight: 700, color: C.ink },
  barNote: { fontSize: 7.2, color: C.muted },

  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 3, marginTop: 7 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendText: { fontSize: 7.5, color: C.body },
  bold: { fontWeight: 700, color: C.ink },

  person: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2.5 },
  pos: { width: 12, fontSize: 8, fontWeight: 700, color: C.muted, textAlign: 'right' },
  personName: { flex: 1, fontSize: 8.5, color: C.ink },
  personValue: { fontSize: 8.5, fontWeight: 700, color: C.ink },

  th: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.teal, paddingVertical: 5.5, paddingHorizontal: 8 },
  thText: { fontSize: 7.2, fontWeight: 700, color: '#ffffff', textTransform: 'uppercase', letterSpacing: 0.4 },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4.5, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: C.line },
  td: { fontSize: 8.5, color: C.ink },
  small: { fontSize: 7.2, color: C.muted },
  pill: { fontSize: 7.2, fontWeight: 700, borderRadius: 7, paddingVertical: 1.5, paddingHorizontal: 6 },
});

const LocaleContext = { locale: undefined };
const num = (n) => Number(n || 0).toLocaleString(LocaleContext.locale);
const stamp = (epoch) => (epoch ? formatInstitute(epoch * 1000, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const pct = (v) => (v == null ? '—' : `${v}%`);

// ── Primitives ──────────────────────────────────────────────────────────────

/** The page's own sentences (fragments with <b>) as PDF text. */
function rich(node, key) {
  if (node == null || typeof node === 'boolean') return null;
  if (Array.isArray(node)) return node.map(rich);
  if (React.isValidElement(node)) {
    const children = rich(node.props.children);
    return node.type === 'b' ? <Text key={key} style={s.bold}>{children}</Text> : <React.Fragment key={key}>{children}</React.Fragment>;
  }
  return String(node);
}

function Section({ title, sub }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      <Text style={s.sectionSub}>{sub}</Text>
    </View>
  );
}

/** A section heading that is never left alone at the foot of a page: it moves with its first block. */
function Lead({ title, sub, children }) {
  return <View wrap={false}><Section title={title} sub={sub} />{children}</View>;
}

function Card({ title, sub, action, flex = 1, width, wrap = false, style, children }) {
  return (
    <View style={[s.card, width ? { width } : { flex }, style]} wrap={wrap}>
      {title ? (
        <View style={s.cardHead}>
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle}>{title}</Text>
            {sub ? <Text style={s.cardSub}>{sub}</Text> : null}
          </View>
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

const Row = ({ children }) => <View style={s.row} wrap={false}>{children}</View>;
const Empty = ({ children }) => <Text style={s.empty}>{children}</Text>;

function Pill({ tone = 'ghost', children }) {
  const [fg, bg] = TONES[tone] || TONES.ghost;
  return <Text style={[s.pill, { color: fg, backgroundColor: bg }]}>{children}</Text>;
}

/** Up, down or level against the period before. */
function Delta({ value, suffix = '%' }) {
  if (value == null) return null;
  const color = value > 0 ? C.good : value < 0 ? C.low : C.muted;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      {value !== 0 ? <Svg width={5} height={5} viewBox="0 0 10 10"><Path d={value > 0 ? 'M5 1 L9.5 9 L0.5 9 Z' : 'M5 9 L9.5 1 L0.5 1 Z'} fill={color} /></Svg> : null}
      <Text style={{ fontSize: 7.5, fontWeight: 700, color }}>{value === 0 ? '±0' : Math.abs(value)}{suffix}</Text>
    </View>
  );
}

function Bar({ percent, tone, height = 5 }) {
  const w = percent == null ? 0 : Math.max(percent > 0 ? 2 : 0, Math.min(100, percent));
  return (
    <View style={{ width: '100%', height, borderRadius: height / 2, backgroundColor: C.track }}>
      {w > 0 ? <View style={{ width: `${w}%`, height, borderRadius: height / 2, backgroundColor: fill(tone) }} /> : null}
    </View>
  );
}

function BarRow({ row }) {
  return (
    <View wrap={false} style={{ marginBottom: 7 }}>
      <View style={s.barHead}>
        <Text style={s.barName}>{row.label}{row.tag ? <Text style={s.barTag}>  {row.tag}</Text> : null}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {row.note ? <Text style={s.barNote}>{row.note}</Text> : null}
          <Delta value={row.delta} />
          <Text style={s.barValue}>{row.value}</Text>
        </View>
      </View>
      <Bar percent={row.percent} tone={row.tone} />
    </View>
  );
}
const BarRows = ({ rows, empty }) => (rows.length ? rows.map((row) => <BarRow key={row.key ?? row.label} row={row} />) : <Empty>{empty}</Empty>);

// More rows than this do not fit a card beside others: they get the full width, in columns, and may run over the page.
const CARD_ROWS = 10;
const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

function InColumns({ items, columns = 3, children }) {
  return chunk(items, columns).map((group, i) => (
    <View key={i} wrap={false} style={{ flexDirection: 'row', gap: 18 }}>
      {group.map((item, j) => <View key={j} style={{ flex: 1 }}>{children(item, i * columns + j)}</View>)}
      {Array.from({ length: columns - group.length }, (_, j) => <View key={`pad-${j}`} style={{ flex: 1 }} />)}
    </View>
  ));
}

/** Cards side by side, under a section heading if given. A card with a long list (`rows`) goes below at full width instead. */
function Cards({ lead, cards }) {
  const list = cards.filter(Boolean);
  const long = list.filter((c) => c.rows?.length > CARD_ROWS);
  const beside = list.filter((c) => !long.includes(c));
  const row = beside.length ? (
    <Row>
      {beside.map((c) => (
        <Card key={c.title} title={c.title} sub={c.sub} action={c.action} flex={c.flex}>
          {c.rows ? <BarRows rows={c.rows} empty={c.empty} /> : null}
          {c.body}
        </Card>
      ))}
    </Row>
  ) : null;
  return (
    <>
      {lead ? <Lead {...lead}>{row}</Lead> : row}
      {long.map((c) => (
        <Card key={c.title} title={c.title} sub={c.sub} action={c.action} flex={undefined} width={W} wrap style={{ marginBottom: GAP }}>
          <InColumns items={c.rows}>{(item) => <BarRow row={item} />}</InColumns>
          {c.body}
        </Card>
      ))}
    </>
  );
}

function Stat({ label, value, unit, sub, color = C.teal, delta }) {
  return (
    <View style={[s.stat, { borderTopColor: color }]}>
      <Text style={s.statLabel}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <Text style={s.statValue}>{value}{unit ? <Text style={s.statUnit}>{unit}</Text> : null}</Text>
        <Delta value={delta} />
      </View>
      <Text style={s.statSub}>{sub}</Text>
    </View>
  );
}

function Minis({ items }) {
  const list = items.filter(Boolean);
  if (!list.length) return null;
  return (
    <View style={s.minis}>
      {list.map(([label, value, note, tone]) => (
        <View key={label} style={s.mini}>
          <Text style={s.miniLabel}>{label}</Text>
          <Text style={[s.miniValue, tone ? { color: TONES[tone][0] } : null]}>{value}</Text>
          {note ? <Text style={s.miniNote}>{note}</Text> : null}
        </View>
      ))}
    </View>
  );
}

function Legend({ items }) {
  return (
    <View style={s.legend}>
      {items.filter(Boolean).map(([color, label, value, share]) => (
        <View key={label} style={s.legendItem}>
          <View style={{ width: 7, height: 7, borderRadius: 2, backgroundColor: color }} />
          <Text style={s.legendText}>{label}{value != null ? <Text style={s.bold}> {value}</Text> : null}{share != null ? <Text style={{ color: C.muted }}> {share}</Text> : null}</Text>
        </View>
      ))}
    </View>
  );
}

function StackBar({ parts, show = num }) {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  return (
    <>
      <View style={{ flexDirection: 'row', height: 13, gap: 1.5, borderRadius: 4, overflow: 'hidden', backgroundColor: C.track }}>
        {total > 0 ? parts.filter((p) => p.value > 0).map((p) => <View key={p.key} style={{ width: `${(p.value / total) * 100}%`, flexShrink: 1, backgroundColor: fill(p.tone) }} />) : null}
      </View>
      <Legend items={parts.map((p) => [fill(p.tone), p.label, show(p.value), total > 0 ? `${Math.round((p.value / total) * 100)}%` : null])} />
    </>
  );
}

/** Upright columns: [{ key, label, value, display, note, tone }]. */
function Columns({ columns, max, height = 92 }) {
  const top = max ?? Math.max(1, ...columns.map((c) => c.value));
  return (
    <View style={{ flexDirection: 'row', gap: 4 }}>
      {columns.map((c) => (
        <View key={c.key} style={{ flex: 1, alignItems: 'center' }}>
          <View style={{ width: '100%', height: height + 12, justifyContent: 'flex-end', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.line }}>
            <Text style={{ fontSize: 7.5, fontWeight: 700, color: C.ink, marginBottom: 1 }}>{c.display ?? c.value}</Text>
            <View style={{ width: '72%', maxWidth: 34, height: c.value > 0 ? Math.max(2, (c.value / top) * height) : 0, backgroundColor: fill(c.tone), borderTopLeftRadius: 2.5, borderTopRightRadius: 2.5 }} />
          </View>
          <Text style={{ fontSize: 7, color: C.body, marginTop: 3, textAlign: 'center' }}>{c.label}</Text>
          {c.note ? <Text style={{ fontSize: 6.4, color: C.muted, textAlign: 'center' }}>{c.note}</Text> : null}
        </View>
      ))}
    </View>
  );
}

const PhotoContext = { photos: {} };
function Avatar({ student, size = 16 }) {
  const photo = PhotoContext.photos[student.photo];
  if (photo) return <Image src={photo} style={{ width: size, height: size, borderRadius: size / 2 }} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#e3f1f4', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: size * 0.4, fontWeight: 700, color: C.teal, lineHeight: 1 }}>{initials(student.name)}</Text>
    </View>
  );
}

function Person({ student, pos, value, color, children }) {
  return (
    <View style={s.person} wrap={false}>
      {pos != null ? <Text style={s.pos}>{pos}</Text> : null}
      <Avatar student={student} />
      <Text style={s.personName}>{student.name}</Text>
      {children}
      {value != null ? <Text style={[s.personValue, color ? { color } : null]}>{value}</Text> : null}
    </View>
  );
}
const People = ({ students, value, empty, color }) => (students.length
  ? students.map((student, i) => <Person key={student.id} student={student} pos={i + 1} value={value(student)} color={color} />)
  : <Empty>{empty}</Empty>);

function Badge({ type, count, size = 13 }) {
  const key = String(type).toUpperCase();
  const [bg, fg] = BADGE_TINT[key] || [C.track, C.muted];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 1.5 }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: size * 0.46, fontWeight: 700, color: fg, lineHeight: 1 }}>{BADGE_MARK[key] || initials(badgeInfo(type).name)}</Text>
      </View>
      {count > 1 ? <Text style={{ fontSize: 6.5, fontWeight: 700, color: C.muted }}>×{count}</Text> : null}
    </View>
  );
}

/**
 * A full-width table under its section heading. A short one stays in one
 * piece; a longer one starts a page, repeats its head on every page it runs
 * over and never splits a row.
 */
const WHOLE_TABLE = 12;
function Table({ title, sub, columns, rows, empty, rowKey }) {
  const cell = (c, i) => ({
    ...(c.width ? { width: c.width } : { flex: c.flex || 1 }),
    alignItems: c.align === 'right' ? 'flex-end' : 'stretch',
    paddingLeft: c.align !== 'right' && columns[i - 1]?.align === 'right' ? 8 : 0,
  });
  const whole = rows.length <= WHOLE_TABLE;
  return (
    <View style={{ marginBottom: GAP }} wrap={!whole} break={!whole}>
      <Section title={title} sub={sub} />
      <View style={s.th} fixed>
        {columns.map((c, j) => <View key={c.key} style={cell(c, j)}><Text style={s.thText}>{c.label}</Text></View>)}
      </View>
      {rows.length === 0 ? <View style={s.tr}><Empty>{empty}</Empty></View> : null}
      {rows.map((row, i) => (
        <View key={rowKey(row)} style={[s.tr, i % 2 ? { backgroundColor: '#f9fbfc' } : null]} wrap={false}>
          {columns.map((c, j) => {
            const content = c.render(row);
            return <View key={c.key} style={cell(c, j)}>{React.isValidElement(content) ? content : <Text style={s.td}>{content ?? '—'}</Text>}</View>;
          })}
        </View>
      ))}
    </View>
  );
}

// ── Charts ──────────────────────────────────────────────────────────────────

const GRID = [0, 25, 50, 75, 100];
const at = (style) => ({ position: 'absolute', ...style });

function TrendChart({ tests, width, height = 154 }) {
  const points = [...tests].reverse().filter((t) => t.max > 0 && t.averagePercent != null)
    .map((t) => ({ ...t, pct: t.averagePercent, ctx: t.everyoneAverage == null ? null : Math.max(0, Math.min(100, (t.everyoneAverage / t.max) * 100)) }));
  if (points.length < 2) return <Empty>The trend appears once the batch has sat at least two tests.</Empty>;
  const pad = { top: 14, right: 18, bottom: 16, left: 28 };
  const iw = width - pad.left - pad.right;
  const ih = height - pad.top - pad.bottom;
  // The first point stands clear of the axis, so its figure does not run into the scale.
  const inset = 14;
  const x = (i) => pad.left + inset + (i / (points.length - 1)) * (iw - inset);
  const y = (p) => pad.top + ih - (p / 100) * ih;
  const path = (key) => points.map((p, i) => (p[key] == null ? null : `${i === 0 || points[i - 1][key] == null ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`)).filter(Boolean).join(' ');
  const slot = (iw - inset) / (points.length - 1);
  const step = Math.max(1, Math.ceil(30 / slot));
  return (
    <>
      <View style={{ width, height, position: 'relative' }}>
        <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          {GRID.map((t) => <Line key={t} x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={C.line} strokeWidth={0.8} />)}
          {points.some((p) => p.ctx != null) ? <Path d={path('ctx')} fill="none" stroke={C.gold} strokeWidth={1.6} strokeDasharray="4 3" /> : null}
          <Path d={path('pct')} fill="none" stroke={C.teal} strokeWidth={2.2} strokeLinejoin="round" />
          {points.map((p, i) => (p.ctx == null ? null : <Circle key={`c${i}`} cx={x(i)} cy={y(p.ctx)} r={2.4} fill={C.gold} />))}
          {points.map((p, i) => <Circle key={`p${i}`} cx={x(i)} cy={y(p.pct)} r={3.2} fill="#ffffff" stroke={C.teal} strokeWidth={1.8} />)}
        </Svg>
        {GRID.map((t) => <Text key={t} style={at({ left: 0, width: pad.left - 5, top: y(t) - 5, textAlign: 'right', fontSize: 7, color: C.muted })}>{t}%</Text>)}
        {points.map((p, i) => (
          <React.Fragment key={`${p.type}-${p.id}`}>
            {/* The figure goes on the side of the dot the other line is not. */}
            <Text style={at({ left: x(i) - 15, width: 30, top: p.ctx != null && p.ctx > p.pct && p.pct > 9 ? y(p.pct) + 4 : y(p.pct) - 14, textAlign: 'center', fontSize: 7.2, fontWeight: 700, color: C.teal })}>{Math.round(p.pct)}%</Text>
            {(points.length - 1 - i) % step === 0 ? <Text style={at({ left: x(i) - 20, width: 40, top: height - 12, textAlign: 'center', fontSize: 7, color: C.muted })}>{formatDate(p.date, { year: false })}</Text> : null}
          </React.Fragment>
        ))}
      </View>
      <Legend items={[[C.teal, 'This batch'], [C.gold, 'Everyone who sat the test']]} />
    </>
  );
}

const SCORE_LINE = 50;
const ATTENDANCE_LINE = 75;
function Scatter({ students, width, height = 120 }) {
  const dots = students.filter((d) => d.performance != null && d.attendance?.tracked && d.attendance.percent != null);
  if (dots.length < 3) return <Empty>This appears once at least three students have both test scores and tracked attendance.</Empty>;
  const pad = { top: 8, right: 8, bottom: 24, left: 26 };
  const min = Math.max(0, Math.min(50, Math.floor(Math.min(...dots.map((d) => d.attendance.percent)) / 10) * 10));
  const iw = width - pad.left - pad.right;
  const ih = height - pad.top - pad.bottom;
  const x = (a) => pad.left + ((a - min) / (100 - min)) * iw;
  const y = (p) => pad.top + ih - (p / 100) * ih;
  const ticks = [];
  for (let t = min; t <= 100; t += (100 - min) > 50 ? 20 : 10) ticks.push(t);
  const atRisk = (d) => d.performance < SCORE_LINE && d.attendance.percent < ATTENDANCE_LINE;
  const risky = dots.filter(atRisk);
  return (
    <>
      <View style={{ width, height, position: 'relative' }}>
        <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          <Rect x={x(min)} y={y(SCORE_LINE)} width={Math.max(0, x(ATTENDANCE_LINE) - x(min))} height={y(0) - y(SCORE_LINE)} fill={C.lowBg} />
          {GRID.map((t) => <Line key={t} x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={C.line} strokeWidth={0.8} />)}
          <Line x1={pad.left} x2={width - pad.right} y1={y(SCORE_LINE)} y2={y(SCORE_LINE)} stroke={C.muted} strokeWidth={0.9} strokeDasharray="3 3" />
          <Line x1={x(ATTENDANCE_LINE)} x2={x(ATTENDANCE_LINE)} y1={pad.top} y2={pad.top + ih} stroke={C.muted} strokeWidth={0.9} strokeDasharray="3 3" />
          {dots.map((d) => <Circle key={d.id} cx={x(d.attendance.percent)} cy={y(d.performance)} r={3.2} fill={atRisk(d) ? FILL.low : C.teal2} fillOpacity={0.8} stroke="#ffffff" strokeWidth={0.7} />)}
        </Svg>
        {GRID.map((t) => <Text key={t} style={at({ left: 0, width: pad.left - 4, top: y(t) - 5, textAlign: 'right', fontSize: 6.8, color: C.muted })}>{t}%</Text>)}
        {ticks.map((t) => <Text key={t} style={at({ left: x(t) - 14, width: 28, top: height - 22, textAlign: 'center', fontSize: 6.8, color: C.muted })}>{t}%</Text>)}
        <Text style={at({ left: pad.left, width: iw, top: height - 11, textAlign: 'center', fontSize: 7, color: C.muted })}>Attendance, last 30 days</Text>
      </View>
      <Legend items={[[FILL.low, 'Low on both', risky.length], [C.teal2, 'Everyone else', dots.length - risky.length]]} />
      <Text style={[s.foot, { marginTop: 4 }]}>Dashed lines: {SCORE_LINE}% score, {ATTENDANCE_LINE}% attendance. Every student's two figures are in the Students table.</Text>
    </>
  );
}

// ── Sections ────────────────────────────────────────────────────────────────

const batchState = (b) => (['Frozen', 'Inactive'].includes(b.status) ? 'Frozen' : b.status === 'Archived' ? 'Archived' : '');
const batchDates = (b) => (b.dateStart ? `${formatDate(b.dateStart)}${b.dateEnd ? ` – ${formatDate(b.dateEnd)}` : ''}` : '');

export function reportTitle(scope) {
  if (scope.batches.length === 1) return scope.batches[0].name;
  return scope.batches.length ? `${plural(scope.batches.length, 'batch', 'batches')} together` : 'No batch is enrolled in this course yet';
}

function Cover({ brand, generatedAt, updatedAt, report, view }) {
  const { scope, overall, attendance, lectures, engagement } = report;
  const one = scope.batches.length === 1 ? scope.batches[0] : null;
  const meta = [
    one && [one.typeLabel, batchState(one)].filter(Boolean).join(', '),
    scope.course?.title,
    `${plural(scope.students, 'student')}${view.strength > 0 ? ` of ${view.strength} seats` : ''}`,
    one && batchDates(one),
    scope.scoped && 'Only your mentees',
  ].filter(Boolean);
  const highlightColumns = view.highlights.length > 3 ? 2 : 1;
  return (
    <>
      <View style={s.cover}>
        <View style={s.coverTop}>
          <Text style={s.coverBrand}>{brand}</Text>
          <Text style={s.coverDate}>Generated {generatedAt}</Text>
        </View>
        <Text style={s.coverKicker}>Batch Performance Report</Text>
        <Text style={s.coverTitle}>{reportTitle(scope)}</Text>
        <Text style={s.coverMeta}>{meta.join('   ·   ')}</Text>
      </View>

      <View style={s.hero} wrap={false}>
        <View style={s.heroMain}>
          <Text style={[s.cardTitle, { fontSize: 12, marginBottom: 9 }]}>What stands out</Text>
          <InColumns items={view.highlights} columns={highlightColumns}>
            {([tone, , text]) => (
              <View style={{ flexDirection: 'row', gap: 7, marginBottom: 8 }}>
                <View style={{ width: 4, borderRadius: 2, backgroundColor: tone === 'ghost' ? C.faint : fill(tone) }} />
                <Text style={{ flex: 1, fontSize: 9.5, lineHeight: 1.35 }}>{rich(text)}</Text>
              </View>
            )}
          </InColumns>
        </View>
        <View style={s.heroScore}>
          <Donut value={overall.performance ?? 0} size={98} stroke={9} color={overall.performance == null ? C.track : fill(scoreTone(overall.performance))}>
            <Text style={{ fontSize: 23, fontWeight: 700, color: C.ink, lineHeight: 1.1 }}>{overall.performance == null ? 'NA' : `${overall.performance}%`}</Text>
            <Text style={{ fontSize: 7.2, color: C.muted }}>batch score</Text>
          </Donut>
          {overall.label ? <View style={{ marginTop: 6 }}><Pill tone={scoreTone(overall.performance)}>{overall.label}</Pill></View> : null}
          <Text style={{ marginTop: 5, fontSize: 7.8, color: C.muted, textAlign: 'center' }}>
            {overall.studentsWithTests > 0
              ? `Mean of ${overall.studentsWithTests === 1 ? "1 student's" : `${overall.studentsWithTests} students'`} last five tests`
              : view.students.some(isUnscored) ? 'No scored tests yet' : 'No completed tests yet'}
          </Text>
          {view.median != null ? (
            <View style={{ flexDirection: 'row', gap: 16, marginTop: 7 }}>
              {[['Top', view.best], ['Median', view.median], ['Lowest', view.lowest]].map(([label, value]) => (
                <View key={label} style={{ alignItems: 'center' }}>
                  <Text style={s.miniLabel}>{label}</Text>
                  <Text style={{ fontSize: 10.5, fontWeight: 700, color: C.ink }}>{value}%</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </View>

      <View style={[s.stats, { marginTop: 12 }]} wrap={false}>
        <Stat label="Accuracy" color={C.teal2} value={overall.accuracy == null ? 'NA' : num1(overall.accuracy)} unit={overall.accuracy == null ? '' : '%'} sub={overall.accuracy == null ? 'no test records which questions were attempted' : 'right answers of the questions attempted'} />
        <Stat label="Test turnout" color={C.violet} value={view.turnout ?? 'NA'} unit={view.turnout == null ? '' : '%'} sub={view.tests.length ? `average over the last ${plural(view.tests.length, 'test')}` : 'no tests yet'} />
        <Stat label="Attendance · 30 days" color={FILL.good} value={attendance.percent ?? 'NA'} unit={attendance.percent == null ? '' : '%'} delta={attendance.percentDelta} sub={attendance.tracked > 0 ? `${attendance.tracked} of ${scope.students} tracked` : 'not tracked for these students'} />
        <Stat label="Lectures watched" color="#1c7ed6" value={lectures ? lectures.percent : 'NA'} unit={lectures ? '%' : ''} sub={lectures ? `${lectures.studentsStarted} of ${scope.students} have started` : 'no video course to measure'} />
        <Stat label="Active this week" color={FILL.fair} value={engagement ? engagement.activeThisWeek : 'NA'} unit={engagement ? ` / ${scope.students}` : ''} sub={engagement ? 'used the app in the last 7 days' : 'no app activity recorded'} />
        <Stat label="Need attention" color={FILL.low} value={view.students.filter(needsAttention).length} sub="low scores or low attendance" />
      </View>

      {scope.batches.length > 1 ? (
        <Card flex={undefined} width={W} wrap title="Batches in this report" style={{ marginBottom: GAP }}>
          <InColumns items={scope.batches}>
            {(b) => (
              <View style={{ marginBottom: 6 }}>
                <Text style={{ fontSize: 9, fontWeight: 600, color: C.ink }}>{b.name}</Text>
                <Text style={s.small}>{[b.typeLabel, plural(b.students, 'student'), batchDates(b), batchState(b)].filter(Boolean).join(' · ')}</Text>
              </View>
            )}
          </InColumns>
        </Card>
      ) : null}
      <Text style={s.small}>Figures as they stood on {updatedAt}.</Text>
    </>
  );
}

function Scores({ report, view }) {
  const { distribution } = report.overall;
  const trendWidth = (W - GAP) * 0.62;
  const half = (W - GAP) / 2;
  return (
    <>
      <Cards
        lead={{ title: 'Scores', sub: 'Mock exams and weekly quizzes, each student by their last five tests' }}
        cards={[
          { title: 'Test trend', flex: 1.63, sub: 'Batch average against everyone who sat the same paper, as a share of the total', body: <TrendChart tests={view.tests} width={trendWidth - 26} /> },
          {
            title: 'Subject average', sub: 'Share of marks per section', empty: 'Subject averages appear after the first reported test.',
            rows: report.subjects.map((x) => ({ label: x.name, percent: x.percent, tone: scoreTone(x.percent), value: `${x.percent}%`, delta: x.delta, note: plural(x.students, 'student') })),
          },
        ]}
      />
      <Row>
        <Card title="Score spread" sub="Students in each 10-point band">
          {view.scored.length === 0 ? <Empty>The spread appears after the first reported test.</Empty> : (
            <>
              <Columns height={86} columns={view.bands.map((b) => ({ key: b.from, label: `${b.from}–${b.from === 90 ? 100 : b.from + 9}`, value: b.count, tone: scoreTone(b.from) }))} />
              <Legend items={[
                [FILL.good, 'High (75%+)', distribution.high], [FILL.fair, 'Good (50–74%)', distribution.good], [FILL.low, 'Needs attention', distribution.needsAttention],
                distribution.notScored > 0 && [FILL.none, 'Not scored yet', distribution.notScored], distribution.noTests > 0 && [FILL.none, 'No tests yet', distribution.noTests],
              ]} />
            </>
          )}
        </Card>
        <Card title="Scores and attendance" sub="Each dot is a student"><Scatter students={view.students} width={half - 24} /></Card>
      </Row>
      <Row>
        <Card title="Toppers" sub="Best scores in the batch"><People students={view.top} value={(x) => `${x.performance}%`} empty="Rankings appear after the first reported test." /></Card>
        <Card title="Improved" sub="Up on their previous five tests"><People students={view.improved} value={(x) => `+${x.performanceDelta}%`} color={C.good} empty="Nobody has improved against their previous five tests yet." /></Card>
        <Card title="Slipping" sub="Down on their previous five tests"><People students={view.slipping} value={(x) => `${x.performanceDelta}%`} color={C.low} empty="Nobody is slipping against their previous five tests." /></Card>
      </Row>
    </>
  );
}

function RecentTests({ tests }) {
  return (
    <>
      <Table
        title="Recent tests" sub={`Latest first · ${plural(tests.length, 'test')}`}
        rows={tests} rowKey={(t) => `${t.type}-${t.id}`} empty="No reported tests yet for these students."
        columns={[
          { key: 'test', label: 'Test', flex: 3, render: (t) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Pill tone={t.type === 'exam' ? 'exam' : 'quiz'}>{t.type === 'exam' ? 'Exam' : 'Quiz'}</Pill><Text style={[s.td, { flex: 1, fontWeight: 600 }]}>{t.title}</Text></View> },
          { key: 'date', label: 'Date', width: 62, render: (t) => formatDate(t.date) },
          { key: 'turnout', label: 'Turnout', width: 96, render: (t) => { const v = testTurnout(t); return <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ flex: 1 }}><Bar percent={v} tone={v != null && v < 80 ? 'fair' : undefined} /></View><Text style={[s.td, { fontWeight: 700 }]}>{t.attempted}<Text style={s.small}> / {t.strength}</Text></Text></View>; } },
          { key: 'average', label: 'Average', width: 92, align: 'right', render: (t) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Text style={[s.td, { fontWeight: 700 }]}>{t.average}{t.max ? <Text style={s.small}> / {t.max}</Text> : null}</Text>{t.averagePercent != null ? <Pill tone={scoreTone(t.averagePercent)}>{t.averagePercent}%</Pill> : null}</View> },
          { key: 'median', label: 'Median', width: 40, align: 'right', render: (t) => t.median },
          { key: 'top', label: 'Top', width: 36, align: 'right', render: (t) => t.top },
          { key: 'lowest', label: 'Lowest', width: 40, align: 'right', render: (t) => t.lowest },
          { key: 'everyone', label: 'Everyone', width: 62, align: 'right', render: (t) => <View style={{ alignItems: 'flex-end' }}><Text style={s.td}>{t.everyoneAverage ?? '—'}</Text>{t.everyoneAttempted ? <Text style={s.small}>{num(t.everyoneAttempted)} sat it</Text> : null}</View> },
          { key: 'gap', label: 'Gap', width: 44, align: 'right', render: (t) => { const gap = testGap(t); return gap == null ? '—' : <Delta value={gap} suffix=" pts" />; } },
        ]}
      />
    </>
  );
}

function Answers({ q }) {
  if (!q) return null;
  const { split, unsplit, unknown } = questionSplit(q);
  const chapters = q.chapters || [];
  const chapterRows = (view) => chapterList(chapters, view).map((c) => ({ key: c.number, label: chapterName(c), tag: chapterSubject(c), percent: c.percent, tone: scoreTone(c.percent), value: `${c.percent}%`, note: `${c.correct} right of ${c.asked} · ${plural(c.students, 'student')}` }));
  const chapterCard = (title, view) => ({ title, sub: "How often a chapter's questions are answered right · quizzes", rows: chapterRows(view), empty: 'Chapter figures appear once the batch has sat a quiz tagged by chapter.' });
  return (
    <>
      <Cards
        lead={{ title: 'How they answer', sub: `Every question in each student's last five tests · ${num(q.asked)} questions` }}
        cards={[
          {
            title: 'Question outcomes', flex: 1.5, sub: 'Right, wrong and left out, of every question asked',
            body: (
              <>
                <StackBar parts={[
                  { key: 'correct', tone: 'good', label: 'Right', value: q.correct }, { key: 'wrong', tone: 'low', label: 'Wrong', value: q.wrong }, { key: 'skipped', tone: 'none', label: 'Left out', value: q.skipped },
                  ...(unknown > 0 ? [{ key: 'unknown', tone: 'fair', label: 'Wrong or left out', value: unknown }] : []),
                ]} />
                <Minis items={[
                  q.correctPercent != null && ['Correct of all questions', `${num1(q.correctPercent)}%`, `${num(q.correct)} right of ${num(q.asked)} asked`],
                  split > 0 && ['Attempt rate', q.attemptRate == null ? 'NA' : `${num1(q.attemptRate)}%`, unsplit > 0 ? `of ${num(split)} questions with answers on record` : 'of questions asked'],
                  split > 0 && ['Accuracy', q.accuracy == null ? 'NA' : `${num1(q.accuracy)}%`, 'right answers of the questions attempted'],
                  split > 0 && ['Marks lost to negatives', num1(q.negativeMarksPerTest), 'per test, per student', q.negativeMarksPerTest > 0 ? 'low' : undefined],
                  split > 0 && q.pace && ['Time per question', `${q.pace.secondsPerQuestion}s`, `ideal ${q.pace.idealSecondsPerQuestion}s · quizzes`, q.pace.secondsPerQuestion > q.pace.idealSecondsPerQuestion * 1.15 ? 'fair' : undefined],
                ]} />
                {unsplit > 0 ? (
                  <Text style={s.foot}>
                    {split === 0
                      ? 'These test reports record only how many answers were right, not which questions were attempted. The attempt rate, the accuracy on attempted questions and the split between wrong and left out cannot be worked out from them.'
                      : `${num(unsplit)} of the ${num(q.asked)} questions come from test reports that record only how many answers were right, so they show as "Wrong or left out" when not right. The attempt rate and the accuracy cover the other ${num(split)}.`}
                  </Text>
                ) : null}
              </>
            ),
          },
          {
            title: 'By difficulty', sub: 'Accuracy on the questions attempted', empty: 'Difficulty appears once a test with graded questions is reported.',
            rows: q.levels.map((l) => ({ label: l.name, tag: `${num(l.asked)} asked`, percent: l.accuracy, tone: scoreTone(l.accuracy), value: l.accuracy == null ? '—' : `${num1(l.accuracy)}%`, note: `${l.attemptRate == null ? '—' : Math.round(l.attemptRate)}% attempted` })),
          },
        ]}
      />
      <Cards cards={[chapterCard('Weakest chapters', 'weak'), chapters.length > 0 && chapterCard('Strongest chapters', 'strong')]} />
    </>
  );
}

function Note({ title, children }) {
  return (
    <View style={[s.card, { marginBottom: GAP, backgroundColor: C.soft }]} wrap={false}>
      <Text style={s.cardTitle}>{title}</Text>
      <Text style={{ marginTop: 2, color: C.muted }}>{children}</Text>
    </View>
  );
}

function Attendance({ attendance, view }) {
  const lead = { title: 'Attendance', sub: 'Classroom attendance marked at the centre, every tracked student together' };
  if (attendance.tracked === 0) {
    return <Lead {...lead}><Note title="Attendance is not tracked for these students yet">It appears here once the centre maps the batch's students for attendance and starts marking it.</Note></Lead>;
  }
  const months = [...attendance.months].reverse().filter((m) => m.total > 0);
  return (
    <Lead {...lead}>
      <Row>
        <Card title="By month" sub="Present days out of class days, with the days present and absent" flex={1.25}>
          {months.length ? (
            <Columns max={100} columns={months.map((m) => ({ key: m.key, label: `${m.label.slice(0, 3)} ${String(m.key).slice(2, 4)}`, value: m.percent, display: `${m.percent}%`, note: `${num(m.present)} P\n${num(m.absent)} A` }))} />
          ) : <Empty>No class days yet.</Empty>}
        </Card>
        <Card title="Students by attendance" sub="Each student's last 30 days">
          <StackBar parts={view.attendanceBands} />
          <Minis items={[
            ['Academic year', attendance.year.percent == null ? 'NA' : `${attendance.year.percent}%`, `${num(attendance.year.absent)} days missed in all`],
            ['Under 75%', attendance.lowAttendance, `of ${attendance.tracked} tracked`, attendance.lowAttendance > 0 ? 'low' : undefined],
          ]} />
        </Card>
        <Card title="Lowest attendance" sub="Under 75% in the last 30 days">
          <People students={view.lowAttendance} value={(x) => `${x.attendance.percent}%`} color={C.low} empty="Nobody is under 75%." />
        </Card>
      </Row>
    </Lead>
  );
}

/** Students active on each of the last 30 days, with that day's lectures and questions under each column. */
function DailyActivity({ engagement }) {
  const { daily } = engagement;
  const top = Math.max(1, ...daily.map((d) => d.activeStudents));
  const height = 58;
  const cell = { flex: 1, textAlign: 'center', fontSize: 5.8 };
  const line = (label, show) => (
    <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 2.5 }}>
      <Text style={{ width: 62, fontSize: 7, fontWeight: 600, color: C.body }}>{label}</Text>
      {daily.map((d) => <Text key={d.date} style={[cell, { color: d.activeStudents ? C.ink : C.faint }]}>{show(d)}</Text>)}
    </View>
  );
  return (
    <>
      <View style={{ flexDirection: 'row', height, alignItems: 'flex-end' }}>
        <View style={{ width: 62 }} />
        {daily.map((d) => (
          <View key={d.date} style={{ flex: 1, alignItems: 'center' }}>
            <View style={{ width: '62%', height: d.activeStudents ? Math.max(2, (d.activeStudents / top) * height) : 0, backgroundColor: C.teal2, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
          </View>
        ))}
      </View>
      {line('Day', (d) => formatDate(d.date, { year: false }).replace(' ', '\n'))}
      {line('Active students', (d) => d.activeStudents)}
      {line('Lectures', (d) => (d.learnMinutes ? hours(d.learnMinutes) : '–'))}
      {line('Questions', (d) => (d.attempted ? num(d.attempted) : '–'))}
    </>
  );
}

function Learning({ report, view }) {
  const { lectures, engagement: e, scope } = report;
  return (
    <>
      <Cards
        lead={{ title: 'Learning on the app', sub: 'Recorded lectures watched, and day-to-day activity over the last 30 days' }}
        cards={[
          lectures
            ? { title: 'Lectures watched', sub: `${plural(lectures.videosTotal, 'video')} · ${lectures.courseName}`, rows: lectures.subjects.map((x) => ({ key: x.id, label: x.name, percent: x.percent, value: `${x.percent}%`, note: `${plural(x.videosTotal, 'video')} · ${x.studentsStarted} started` })), empty: 'No subjects in this course.' }
            : { title: 'Lectures watched', sub: 'Videos watched per subject', body: <Empty>{scope.course ? 'No video lectures are published for this course yet.' : 'Pick a course to measure lectures watched.'}</Empty> },
          { title: 'Students by lectures watched', sub: 'How far each student has got', body: lectures ? <Columns columns={view.lectureBands.map((b) => ({ key: b.key, label: b.label, value: b.value, tone: b.tone === 'none' ? 'none' : undefined }))} /> : <Empty>Appears once the course has video lectures.</Empty> },
        ]}
      />
      <Card flex={undefined} width={W} title="App activity" sub="Students active each day" style={{ marginBottom: GAP }}>
        {!e ? <Empty>No app activity has been recorded for these students in the last 30 days.</Empty> : (
          <>
            <DailyActivity engagement={e} />
            <Minis items={[
              ['Lecture time', hours(e.learnMinutesPerStudent), 'per student, 30 days'],
              ['Questions', num(e.questionsPerStudent), e.practiceAccuracy == null ? 'per student' : `per student · ${num1(e.practiceAccuracy)}% right`],
              ['Not on the app', e.inactiveStudents, 'in 30 days', e.inactiveStudents > 0 ? 'fair' : undefined],
            ]} />
          </>
        )}
      </Card>
    </>
  );
}

const BOARDS = [
  ['community', 'season', 'Leaderboard · all time', 'Top performers, by points'], ['community', 'week', 'Leaderboard · this week', 'Top performers, by points'],
  ['practice', 'season', 'Practice · all time', "The Practice tab's board"], ['practice', 'week', 'Practice · this week', "The Practice tab's board"],
];
const MEDALS = { 1: ['#ffe39a', '#8a5a00'], 2: ['#e2e8ee', '#475569'], 3: ['#f3d3b3', '#7c3f0a'] };

function BoardEntry({ entry, student }) {
  const medal = MEDALS[entry.rank];
  return (
    <View style={s.person} wrap={false}>
      <View style={{ width: 15, height: 15, borderRadius: 7.5, alignItems: 'center', justifyContent: 'center', backgroundColor: medal ? medal[0] : '#ffffff' }}>
        <Text style={{ fontSize: 7.5, fontWeight: 700, color: medal ? medal[1] : C.muted, lineHeight: 1 }}>{entry.rank}</Text>
      </View>
      <Avatar student={student} />
      <Text style={s.personName}>{student.name}</Text>
      {student.badgeCount > 0 ? <Text style={{ fontSize: 6.8, color: C.muted }}>{plural(student.badgeCount, 'badge')}</Text> : null}
      <Text style={s.personValue}>{num(entry.score)} pts</Text>
    </View>
  );
}

function Leaderboards({ boards, byId }) {
  const all = BOARDS.map(([board, period, title, sub]) => {
    const data = boards?.[board]?.[period];
    const entries = boardEntries(data, byId);
    const note = data?.source === 'points'
      ? 'The app has not ranked these students yet, so this is their points in order. Students see the board once it is ranked.'
      : `As students see it in the app${data?.generatedAt ? ` · ranked ${stamp(data.generatedAt)}` : ''}.`;
    return { title, sub, entries, note, empty: board === 'practice' ? 'The app has not ranked this board for these students yet.' : `No rankings yet${period === 'week' ? ' for this week' : ''}.` };
  });
  const body = (b) => (b.entries.length ? <>{b.entries.map((e) => <BoardEntry key={e.id} entry={e} student={byId.get(e.id)} />)}<Text style={s.foot}>{b.note}</Text></> : <Empty>{b.empty}</Empty>);
  const short = all.filter((b) => b.entries.length <= CARD_ROWS);
  return (
    <>
      {chunk(short, 2).map((pair, i) => <Row key={i}>{pair.map((b) => <Card key={b.title} title={b.title} sub={b.sub}>{body(b)}</Card>)}</Row>)}
      {all.filter((b) => b.entries.length > CARD_ROWS).map((b) => (
        <Card key={b.title} flex={undefined} width={W} wrap title={b.title} sub={`${b.sub} · all ${b.entries.length} students`} style={{ marginBottom: GAP }}>
          <InColumns items={b.entries}>{(e) => <BoardEntry entry={e} student={byId.get(e.id)} />}</InColumns>
          <Text style={s.foot}>{b.note}</Text>
        </Card>
      ))}
    </>
  );
}

const Streak = ({ days }) => <Text style={{ fontSize: 8, fontWeight: 700, color: days > 0 ? C.fair : C.faint }}>{plural(days || 0, 'day')}</Text>;
const RingKey = ({ learn, practice }) => <Legend items={[[C.teal2, 'Learn (outer ring)', learn], [C.gold, 'Practice (inner ring)', practice]]} />;

function Consistent({ consistency, students, byId }) {
  const { fromApp, rows } = consistentStudents(consistency, students, byId);
  return (
    <Card title="Most Consistent" sub={fromApp ? 'Learn and Practice progress, with the streak' : 'Longest streaks, with the rings of the days they were active this week'}>
      {rows.length === 0 ? <Empty>Nobody has been active on the app in the last week.</Empty> : (
        <>
          {rows.map((row, i) => (
            <Person key={row.student.id} student={row.student} pos={i + 1}>
              <Streak days={row.streak} />
              <Text style={{ width: 98, textAlign: 'right', fontSize: 7.2, color: C.muted }}>{row.learn}% · {row.practice}%{row.target != null ? ` · target ${row.target}%` : ''}</Text>
              <TwinRing learn={row.learn} practice={row.practice} size={17} />
            </Person>
          ))}
          <RingKey />
          <Text style={s.foot}>{fromApp ? `As students see it in the app${consistency.generatedAt ? ` · worked out ${stamp(consistency.generatedAt)}` : ''}. The app lists the top 5.` : 'The app has not worked out this list for these students yet, so it is taken from their activity.'}</Text>
        </>
      )}
    </Card>
  );
}

function HallOfFame({ badges, students }) {
  const byType = Object.fromEntries((badges || []).map((b) => [String(b.type).toUpperCase(), b]));
  const types = [...BADGES.map((b) => b.type), ...Object.keys(byType).filter((t) => !BADGES.some((b) => b.type === t))];
  const awards = (badges || []).reduce((sum, b) => sum + b.awards, 0);
  const decorated = mostDecorated(students);
  const names = students.reduce((sum, x) => sum + x.badges.length, 0);
  return (
    <Card flex={undefined} width={W} wrap={names > 80} title="Hall of Fame" sub="Badges held, and who holds them" action={<Pill>{plural(awards, 'award')}</Pill>} style={{ marginBottom: GAP }}>
      <InColumns items={types} columns={2}>
        {(type) => {
          const info = badgeInfo(type);
          const held = byType[type];
          const holders = badgeHolders(students, type);
          return (
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8, opacity: held ? 1 : 0.6 }}>
              <Badge type={type} size={22} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 9, fontWeight: 700, color: C.ink }}>{info.name}<Text style={[s.small, { fontWeight: 400 }]}>   {held ? `${plural(held.holders, 'student')}${held.awards > held.holders ? ` · ${held.awards} awards` : ''}` : 'Nobody yet'}</Text></Text>
                <Text style={s.small}>{info.how}</Text>
                {holders.length ? <Text style={{ fontSize: 8, color: C.ink, marginTop: 1 }}>{holders.map((h) => `${h.student.name} ×${h.count}`).join(', ')}</Text> : null}
              </View>
            </View>
          );
        }}
      </InColumns>
      {decorated.length ? (
        <View wrap={false}>
          <Text style={s.sub}>Most decorated</Text>
          <InColumns items={decorated}>
            {(x, i) => <Person student={x} pos={i + 1} value={x.badgeCount}>{x.badges.map((b) => <Badge key={b.type} type={b.type} count={b.count} />)}</Person>}
          </InColumns>
        </View>
      ) : null}
    </Card>
  );
}

const presence = (x) => (x.activity === 'practicing' ? 'practising' : x.activity === 'learning' ? 'learning' : 'online');

function Community({ data, error }) {
  const lead = { title: 'Community', sub: "What students see in the app's Community tab: leaderboards, daily rings, streaks, points and badges" };
  if (!data) return <Lead {...lead}><Note title="Could not load the community view">{error}</Note></Lead>;
  const { today, streaks, points, goals, online, students } = data;
  if (!students.length) return <Lead {...lead}><Note title="No students in this selection">The community view fills in once students are mapped to the batch.</Note></Lead>;

  const byId = new Map(students.map((x) => [x.id, x]));
  const onlineNow = students.filter((x) => x.online);
  const awards = data.badges.reduce((sum, b) => sum + b.awards, 0);
  const decorated = students.filter((x) => x.badgeCount > 0).length;
  const idleWeek = students.filter((x) => x.activeDays7 === 0).length;
  const rankOf = new Map((data.leaderboards?.community?.season?.entries || []).map((e) => [e.id, e.rank]));
  const roster = [...students].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  const streakers = topStreaks(students);

  return (
    <>
      <Lead {...lead}>
        <View style={s.stats}>
          <Stat label="Online now" color={FILL.good} value={online.count} unit={` / ${students.length}`} sub={online.count ? `${online.learning} learning · ${online.practicing} practising` : 'nobody was in the app'} />
          <Stat label="Active today" color={FILL.fair} value={today.active} unit={` / ${today.students}`} sub={`learnt or practised on ${dayText(today.date)}`} />
          <Stat label="Closed both rings today" color={C.teal2} value={today.bothClosed} sub={`${today.learnClosed} closed Learn · ${today.practiceClosed} closed Practice`} />
          <Stat label="On a streak" color={FILL.low} value={streaks.onStreak} unit={` / ${students.length}`} sub={streaks.longest > 0 ? `longest now ${plural(streaks.longest, 'day')}` : 'nobody has a streak running'} />
          <Stat label="Points this season" color={C.violet} value={num(points.total)} sub={`${num(points.average)} a student · ${num(points.weekTotal)} this week`} />
          <Stat label="Badges awarded" color="#1c7ed6" value={awards} sub={awards ? `held by ${plural(decorated, 'student')}` : 'no badges yet'} />
        </View>
        <Row>
          <Card title="Today's rings" sub={`Average of all ${plural(students.length, 'student')} · ${dayText(today.date, { weekday: 'long', day: 'numeric', month: 'short' })}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <TwinRing learn={today.learnAverage} practice={today.practiceAverage} size={78}>
                <Text style={{ fontSize: 15, fontWeight: 700, color: C.ink, lineHeight: 1 }}>{today.active}</Text>
                <Text style={{ fontSize: 6.8, color: C.muted }}>active</Text>
              </TwinRing>
              <View style={{ flex: 1 }}>
                {[['Learn', today.learnAverage, C.teal2, `goal ${duration(goals.learnMinutes * 60)} of learning a day`], ['Practice', today.practiceAverage, C.gold, `goal ${plural(goals.questions, 'question')} a day`]].map(([label, value, color, note]) => (
                  <View key={label} style={{ flexDirection: 'row', gap: 6, marginVertical: 3 }}>
                    <View style={{ width: 4, borderRadius: 2, backgroundColor: color }} />
                    <View><Text style={{ fontSize: 9, color: C.ink }}>{label} <Text style={s.bold}>{value}%</Text></Text><Text style={s.small}>{note}</Text></View>
                  </View>
                ))}
              </View>
            </View>
            <Minis items={[
              ['Closed Learn', today.learnClosed, 'reached the daily goal'], ['Closed Practice', today.practiceClosed, 'reached the daily goal'],
              ['Not active today', today.students - today.active, null, today.students - today.active > today.active ? 'fair' : undefined],
            ]} />
          </Card>
          <Card title="This week" sub="Average rings and students active, Monday to Sunday" flex={1.2}>
            <View style={{ flexDirection: 'row' }}>
              {data.week.map((d, i) => (
                <View key={d.date} style={{ flex: 1, alignItems: 'center', opacity: d.upcoming ? 0.4 : 1 }}>
                  <TwinRing learn={d.learnAverage} practice={d.practiceAverage} size={27} />
                  <Text style={{ fontSize: 7, marginTop: 2, fontWeight: d.date === today.date ? 700 : 400, color: d.date === today.date ? C.teal : C.muted }}>{WEEKDAYS[i]}</Text>
                  <Text style={{ fontSize: 9, fontWeight: 700, color: C.ink }}>{d.upcoming ? '–' : d.active}</Text>
                  <Text style={{ fontSize: 6, color: C.muted }}>{d.upcoming ? ' ' : `${d.learnAverage}% · ${d.practiceAverage}%`}</Text>
                </View>
              ))}
            </View>
            <Text style={s.foot}>Under each day: how many students were active, then the average Learn · Practice ring.</Text>
            <Minis items={[
              ['Not active this week', idleWeek, 'no learning or practice in 7 days', idleWeek > 0 ? 'low' : undefined],
              ['Points this week', num(points.weekTotal), 'from the days closed so far'],
            ]} />
          </Card>
        </Row>
      </Lead>
      <Row>
        <Consistent consistency={data.consistency} students={students} byId={byId} />
        <Card title="Streaks" sub="Consecutive active days, as on each student's Progress tab">
          <StackBar parts={streaks.bands.map((b) => ({ key: b.key, tone: STREAK_TONES[b.key] || 'none', label: b.label, value: b.count }))} />
          {streakers.length ? <View style={{ marginTop: 6 }}>{streakers.map((x, i) => <Person key={x.id} student={x} pos={i + 1}><Streak days={x.streak} /></Person>)}</View> : null}
          <Minis items={[['Average streak', streaks.average, 'days, everyone'], ['Longest in 90 days', streaks.best, 'days in a row']]} />
        </Card>
      </Row>
      {onlineNow.length ? (
        <Card flex={undefined} width={W} wrap title={`In the app when this was read · ${onlineNow.length}`} style={{ marginBottom: GAP }}>
          <Text style={{ color: C.ink }}>{onlineNow.map((x) => `${x.name} (${presence(x)})`).join(', ')}</Text>
        </Card>
      ) : null}
      <Leaderboards boards={data.leaderboards} byId={byId} />
      <HallOfFame badges={data.badges} students={students} />

      <Table
        title="Community, student by student" sub="Rings, streak, points and badges of every student, most points first"
        rows={roster} rowKey={(x) => x.id} empty="No students."
        columns={[
          { key: 'rank', label: '#', width: 20, align: 'right', render: (x) => rankOf.get(x.id) },
          { key: 'name', label: 'Student', flex: 2, render: (x) => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Avatar student={x} />
              <View style={{ flex: 1 }}>
                <Text style={[s.td, { fontWeight: 600 }]}>{x.name}</Text>
                <Text style={s.small}>{x.online ? `Was ${presence(x)}` : x.lastActiveOn ? (x.lastActiveOn === today.date ? 'Active today' : `Last active ${dayText(x.lastActiveOn)}`) : 'Never active on the app'}</Text>
              </View>
            </View>
          ) },
          { key: 'today', label: 'Today', width: 74, render: (x) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><TwinRing learn={x.today.learn} practice={x.today.practice} size={16} /><Text style={s.small}>{x.today.learn}% · {x.today.practice}%</Text></View> },
          { key: 'week', label: 'This week, Mon to Sun', width: 134, render: (x) => <View style={{ flexDirection: 'row', gap: 5 }}>{x.week.map((d) => <TwinRing key={d.date} learn={d.learn} practice={d.practice} size={14} />)}</View> },
          { key: 'streak', label: 'Streak', width: 36, align: 'right', render: (x) => x.streak },
          { key: 'best', label: 'Best', width: 28, align: 'right', render: (x) => x.bestStreak },
          { key: 'active', label: 'Active 7d', width: 44, align: 'right', render: (x) => (x.activeDays7 === 0 ? <Pill tone="low">0</Pill> : `${x.activeDays7} / 7`) },
          { key: 'weekPoints', label: 'Week pts', width: 42, align: 'right', render: (x) => num(x.weekPoints) },
          { key: 'points', label: 'Points', width: 42, align: 'right', render: (x) => <Text style={[s.td, { fontWeight: 700 }]}>{num(x.points)}</Text> },
          { key: 'badges', label: 'Badges', width: 120, render: (x) => (x.badgeCount ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 3 }}>{x.badges.map((b) => <Badge key={b.type} type={b.type} count={b.count} />)}</View> : '—') },
        ]}
      />
      <View style={{ marginBottom: GAP }}><RingKey /></View>
    </>
  );
}

function TheBatch({ report }) {
  const { composition: comp, mentors, hostel, fees, scope } = report;
  const makeup = [['Gender', comp?.gender], ['Class', comp?.classOfStudy], ['Board', comp?.board], ['Aspiration', comp?.aspiration]].filter(([, list]) => list?.length);
  const first = [
    {
      title: 'Who is in it',
      body: makeup.length ? makeup.map(([label, list]) => (
        <View key={label} style={{ flexDirection: 'row', marginBottom: 5 }}>
          <Text style={{ width: 52, fontSize: 8, color: C.muted, paddingTop: 1 }}>{label}</Text>
          <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
            {list.map((item) => <Text key={item.label} style={{ fontSize: 8, color: C.ink, backgroundColor: C.soft, borderRadius: 6, paddingVertical: 1.5, paddingHorizontal: 6 }}>{item.label.replace(/^Aspiring /, '')} <Text style={s.bold}>{item.count}</Text></Text>)}
          </View>
        </View>
      )) : <Empty>Students have not filled in their profiles yet.</Empty>,
    },
    {
      title: 'Mentors', sub: 'Students mapped to each mentor', empty: 'No student in this selection is mapped to a mentor.',
      rows: (mentors?.mentors || []).map((m) => ({ key: m.id, label: m.name, percent: (m.students / scope.students) * 100, value: m.students })),
      body: mentors?.mentors?.length && mentors.unassigned > 0 ? <Text style={s.foot}><Text style={{ fontWeight: 700, color: C.fair }}>{plural(mentors.unassigned, 'student')}</Text> without a mentor</Text> : null,
    },
  ];
  const second = [
    hostel && {
      title: 'Hostel and leave', sub: 'Residence, and hostel leave raised by parents',
      body: (
        <>
          <StackBar parts={[{ key: 'hostel', tone: 'series', label: 'Hostellers', value: hostel.hostellers }, { key: 'day', tone: 'none', label: 'Day scholars', value: hostel.dayScholars }]} />
          {hostel.residences.length ? <Text style={s.foot}>{hostel.residences.map((r) => `${r.name} ${r.students}`).join(' · ')}</Text> : null}
          <Minis items={[
            ['Away today', hostel.leaves.awayToday, 'on approved leave'], ['Awaiting decision', hostel.leaves.pending, 'leave requests', hostel.leaves.pending > 0 ? 'fair' : undefined],
            ['Leave · 30 days', hostel.leaves.last30Days, plural(hostel.leaves.daysLast30Days, 'day')],
          ]} />
        </>
      ),
    },
    fees && {
      title: 'Course fees', sub: `Installments billed to ${plural(fees.students, 'student')}`, action: <Pill tone={fees.paidPercent >= 75 ? 'good' : 'ghost'}>{fees.paidPercent}% received</Pill>,
      body: (
        <>
          <StackBar show={(v) => pdfMoney(v, fees.currency)} parts={[
            { key: 'paid', tone: 'good', label: 'Received', value: fees.paid }, { key: 'overdue', tone: 'low', label: 'Overdue', value: fees.overdue }, { key: 'later', tone: 'none', label: 'Not yet due', value: fees.outstanding - fees.overdue },
          ]} />
          <Minis items={[
            ['Billed', pdfMoneyCompact(fees.billed, fees.currency), 'in all'],
            ['Students overdue', fees.overdueStudents, fees.overdue > 0 ? pdfMoneyCompact(fees.overdue, fees.currency) : 'nothing overdue', fees.overdueStudents > 0 ? 'low' : undefined],
            ['Due in 30 days', pdfMoneyCompact(fees.dueNext30Days, fees.currency), 'coming installments'],
          ]} />
        </>
      ),
    },
  ];
  return (
    <>
      <Cards lead={{ title: 'The batch', sub: 'Who the students are, who mentors them and who stays in the hostel' }} cards={first} />
      <Cards cards={second} />
    </>
  );
}

function Teaching({ classes: cls, feedback: fb }) {
  if (!cls && !fb) return null;
  const share = (list, value) => (value / Math.max(...list.map((x) => x.hours), 1)) * 100;
  return (
    <Cards
      lead={{ title: 'Teaching and feedback', sub: 'What was on the published timetable in the last 30 days, and how students rate what they are taught' }}
      cards={[
        cls ? {
          title: 'Classes held', sub: 'Sessions on the timetable, by kind', empty: 'No sessions on the timetable.',
          rows: cls.types.map((t) => ({ key: t.type, label: t.label, percent: share(cls.types, t.hours), value: `${num1(t.hours)} h`, note: plural(t.sessions, 'session') })),
          body: <Minis items={[['Days scheduled', cls.scheduledDays, `of the last ${cls.days}`], ['Sessions', cls.sessions], ['Hours', num1(cls.hours), 'timetabled']]} />,
        } : { title: 'Classes held', sub: 'Sessions on the timetable, by kind', body: <Empty>No published timetable for these batches in the last 30 days.</Empty> },
        {
          title: 'Who taught', sub: 'Timetabled hours per instructor', empty: 'No instructor is named on the timetable for this period.',
          rows: (cls?.instructors || []).map((x) => ({ key: x.name, label: x.name, percent: share(cls.instructors, x.hours), value: `${num1(x.hours)} h`, note: plural(x.sessions, 'session') })),
        },
        {
          title: 'Student feedback', sub: 'Ratings these students have given',
          body: !fb ? <Empty>These students have not rated a lecture, live class or quiz yet.</Empty> : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 8 }}>
                <Text style={{ fontSize: 22, fontWeight: 700, color: C.ink, lineHeight: 1.1 }}>{num1(fb.average)}<Text style={s.statUnit}> / 5</Text></Text>
                <Text style={[s.small, { flex: 1 }]}>{plural(fb.count, 'rating')} from {plural(fb.students, 'student')}{fb.low > 0 ? ` · ${fb.low} of 2 stars or fewer` : ''}</Text>
              </View>
              <BarRows rows={[...fb.stars].reverse().map((r) => ({ key: r.stars, label: plural(r.stars, 'star'), percent: (r.count / fb.count) * 100, tone: r.stars <= 2 ? 'low' : undefined, value: r.count }))} />
              <Minis items={fb.types.map((t) => [t.label, num1(t.average), plural(t.count, 'rating')])} />
            </>
          ),
        },
      ]}
    />
  );
}

function Students({ view }) {
  const batchName = (id) => view.scopeBatches.find((b) => b.id === id)?.name || `Batch ${id}`;
  return (
    <>
      <Table
        title="Students" sub={`Every student, by rank · ${plural(view.students.length, 'student')}`}
        rows={byRank(view.students)} rowKey={(x) => x.id} empty="No students in this selection."
        columns={[
          { key: 'rank', label: '#', width: 20, align: 'right', render: (x) => <Text style={[s.td, { fontWeight: 700, color: C.muted }]}>{x.rank ?? '—'}</Text> },
          { key: 'name', label: 'Student', flex: 2, render: (x) => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Avatar student={x} />
              <View style={{ flex: 1 }}>
                <Text style={[s.td, { fontWeight: 600 }]}>{x.name}</Text>
                <Text style={s.small}>{[
                  view.scopeBatches.length > 1 && x.batchIds.map(batchName).join(' · '),
                  x.testsCounted ? `${plural(x.testsCounted, 'test')} · last ${formatDate(x.lastTestOn, { year: false })}` : 'no tests yet',
                  x.residence && `stays at ${x.residence}`,
                ].filter(Boolean).join(' · ')}</Text>
              </View>
            </View>
          ) },
          { key: 'score', label: 'Score', width: 100, render: (x) => (
            <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={{ width: 38 }}><Bar percent={x.performance} tone={scoreTone(x.performance)} /></View>
              <Text style={[s.td, { fontWeight: 700 }]}>{pct(x.performance)}</Text>
              <Delta value={x.performanceDelta} />
            </View>
          ) },
          { key: 'accuracy', label: 'Accuracy', width: 46, align: 'right', render: (x) => (x.accuracy == null ? '—' : `${num1(x.accuracy)}%`) },
          { key: 'attempted', label: 'Attempted', width: 50, align: 'right', render: (x) => (x.attemptRate == null ? '—' : `${Math.round(x.attemptRate)}%`) },
          { key: 'attendance', label: 'Attendance', width: 56, align: 'right', render: (x) => (!x.attendance.tracked ? <Text style={s.small}>Not tracked</Text> : x.attendance.percent == null ? <Text style={s.small}>No class days</Text> : <Pill tone={attTone(x.attendance.percent)}>{x.attendance.percent}%</Pill>) },
          { key: 'lectures', label: 'Lectures', width: 44, align: 'right', render: (x) => pct(x.lectures) },
          ...(view.hasActivity ? [{ key: 'app', label: 'App · 30d', width: 62, align: 'right', render: (x) => (x.activity?.activeDays ? (
            <View style={{ alignItems: 'flex-end' }}><Text style={s.td}>{plural(x.activity.activeDays, 'day')}</Text><Text style={s.small}>{hours(x.activity.learnMinutes)} · {num(x.activity.questions)} Q</Text>{x.activity.lastActiveOn ? <Text style={s.small}>last {formatDate(x.activity.lastActiveOn, { year: false })}</Text> : null}</View>
          ) : '—') }] : []),
          ...(view.hasMentors ? [{ key: 'mentor', label: 'Mentor', width: 74, render: (x) => <Text style={x.mentor ? s.td : s.small}>{x.mentor || 'None'}</Text> }] : []),
          { key: 'flags', label: 'Flags', width: 128, render: (x) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 3 }}>{flagsFor(x).map(([tone, label]) => <Pill key={label} tone={tone}>{label}</Pill>)}</View> },
        ]}
      />
    </>
  );
}

// ── Document ────────────────────────────────────────────────────────────────

export default function BatchReportDocument({ brand, generatedAt, updatedAt, locale, report, view, community, communityError, photos }) {
  LocaleContext.locale = locale;
  PhotoContext.photos = photos || {};
  const title = reportTitle(report.scope);
  return (
    <Document title={`Batch Performance - ${title}`} author={brand} subject="Batch performance report" creator={brand} producer={brand}>
      <Page size="A4" orientation="landscape" style={s.page}>
        {/* Drawn first, so the cover band hides it on page 1. */}
        <View fixed style={s.runHead}>
          <Text style={s.runBrand}>{brand} · Batch Performance</Text>
          <Text style={s.runName}>{title} · {plural(report.scope.students, 'student')}</Text>
        </View>
        <Text fixed style={s.footLeft}>Confidential: for the institute's staff. Generated {generatedAt}.</Text>
        <Text fixed style={s.footRight} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />

        <Cover brand={brand} generatedAt={generatedAt} updatedAt={updatedAt} report={report} view={view} />
        <View break />
        <Scores report={report} view={view} />
        <RecentTests tests={view.tests} />
        <Answers q={report.questions} />
        <Attendance attendance={report.attendance} view={view} />
        <Learning report={report} view={view} />
        <Community data={community} error={communityError} />
        <TheBatch report={report} />
        <Teaching classes={report.classes} feedback={report.feedback} />
        <Students view={view} />
      </Page>
    </Document>
  );
}
