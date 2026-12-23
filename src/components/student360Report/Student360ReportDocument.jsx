import React from 'react';
import {
  Document, Page, View, Text, Image, Link, Svg, Circle, Path, Line, StyleSheet, Font,
} from '@react-pdf/renderer';
import { BADGES, clampPct, dayText, duration, epochDayText, initials, plural } from '../engagement/EngagementKit';
import { instituteLocale } from '../../lib/localisation';

/**
 * Student 360 as an A4 portrait report (react-pdf): a cover with who the
 * student is and the headline figures, then what the app shows them, the
 * academics, attendance and, last, every lecture chapter. Everything on the
 * Student 360 screen is here, laid out for paper, with page numbers and a
 * running header.
 *
 * Props: the reads the page makes (profile, s360, courses, engagement,
 * courseProgress, reports, scholarships) plus brand, photo (a data URL or
 * null), generatedAt and formatMoney (row => text).
 */

const fontUrl = (file) => new URL(`fonts/pdf/${file}`, document.baseURI).href;
Font.register({
  family: 'SourceSans',
  fonts: [
    { src: fontUrl('SourceSansPro-Regular.ttf'), fontWeight: 400 },
    { src: fontUrl('SourceSansPro-Italic.ttf'), fontWeight: 400, fontStyle: 'italic' },
    { src: fontUrl('SourceSansPro-SemiBold.ttf'), fontWeight: 600 },
    { src: fontUrl('SourceSansPro-Bold.ttf'), fontWeight: 700 },
  ],
});
// Words stay whole: no automatic hyphens in names and chapter titles.
Font.registerHyphenationCallback((word) => [word]);

export const C = {
  teal: '#005f73',
  teal2: '#00788f',
  sky: '#2e9da1',
  gold: '#ffb805',
  violet: '#845ef7',
  ink: '#1d2b36',
  body: '#3b4a56',
  muted: '#6b7c8a',
  faint: '#9aa8b3',
  line: '#e2e9ee',
  track: '#edf2f5',
  soft: '#f4f8fa',
  good: '#2b8a3e',
  goodBg: '#e6f4ea',
  fair: '#b86e00',
  fairBg: '#fff1c9',
  low: '#c92a2a',
  lowBg: '#fdecec',
};
export const BADGE_TINT = {
  TOPPER: ['#fff3d1', '#a86a00'], HERO: ['#f1ebff', '#6741d9'], BIOLOGY: ['#e6f7ec', '#2b8a3e'], CHEMISTRY: ['#e7f5ff', '#1971c2'],
  PHYSICS: ['#fff0e6', '#d9480f'], MATHS: ['#e3fafc', '#0c8599'], HARD_WORKER: ['#ffe9ee', '#c2255c'], WEEKLY_MASTER: ['#edf2ff', '#3b5bdb'],
};
export const BADGE_MARK = { TOPPER: 'T', HERO: 'H', BIOLOGY: 'Bi', CHEMISTRY: 'Ch', PHYSICS: 'Ph', MATHS: 'Ma', HARD_WORKER: 'HW', WEEKLY_MASTER: 'WM' };
const TONES = { good: ['Going well', C.good, C.goodBg], watch: ['Needs attention', C.fair, C.fairBg], tip: ['Try this', C.teal2, '#e6f3f6'] };
const FOCUS_MODES = [['LEARNING', 'Learning', C.teal2], ['PRACTICING', 'Practising', C.gold], ['READING_OFFLINE', 'Reading offline', C.violet]];
const BOARDS = [['community', 'season', 'Leaderboard', 'all time'], ['community', 'week', 'Leaderboard', 'this week'], ['practice', 'season', 'Practice board', 'all time'], ['practice', 'week', 'Practice board', 'this week']];
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const HEAT = ['#edf2f5', '#b9e3ea', '#6cc3d1', '#1f97ab', '#005f73'];

const num = (n) => Number(n || 0).toLocaleString(instituteLocale());
const ordinal = (n) => { const v = n % 100; return `${n}${['th', 'st', 'nd', 'rd'][(v - 20) % 10] || ['th', 'st', 'nd', 'rd'][v] || 'th'}`; };
const pctOf = (score, max) => (max > 0 ? Math.round(Math.max(0, Math.min(100, (score / max) * 100))) : null);
const tone = (p) => (p >= 75 ? [C.good, C.goodBg] : p >= 50 ? [C.fair, C.fairBg] : [C.low, C.lowBg]);
const longDay = (iso) => dayText(iso, { day: 'numeric', month: 'short', year: 'numeric' });

const s = StyleSheet.create({
  page: { paddingTop: 62, paddingBottom: 54, paddingHorizontal: 36, fontFamily: 'SourceSans', fontSize: 9, color: C.body, lineHeight: 1.35 },
  runHead: { position: 'absolute', top: 24, left: 36, right: 36, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 7, borderBottomWidth: 1, borderBottomColor: C.line },
  runBrand: { fontSize: 8, fontWeight: 700, color: C.teal, letterSpacing: 1.2, textTransform: 'uppercase' },
  runName: { fontSize: 8, color: C.muted },
  footLeft: { position: 'absolute', top: 810, left: 36, fontSize: 7.5, color: C.faint },
  footRight: { position: 'absolute', top: 810, right: 36, fontSize: 7.5, color: C.muted },

  cover: { marginTop: -62, marginHorizontal: -36, paddingTop: 30, paddingHorizontal: 36, paddingBottom: 58, backgroundColor: C.teal },
  coverTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  coverBrand: { fontSize: 10, fontWeight: 700, color: '#ffffff', letterSpacing: 2, textTransform: 'uppercase' },
  coverDate: { fontSize: 8, color: '#bfe3ea' },
  coverTitle: { marginTop: 22, fontSize: 26, fontWeight: 700, color: '#ffffff', lineHeight: 1.1 },
  coverSub: { marginTop: 4, fontSize: 10.5, color: '#cfeaf0' },

  idCard: { marginTop: -38, flexDirection: 'row', backgroundColor: '#ffffff', borderRadius: 10, borderWidth: 1, borderColor: C.line, padding: 16 },
  avatar: { width: 68, height: 68, borderRadius: 34 },
  avatarEmpty: { width: 68, height: 68, borderRadius: 34, backgroundColor: '#e3f1f4', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 18, fontWeight: 700, color: C.ink, lineHeight: 1.15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 5 },
  chip: { fontSize: 7.5, fontWeight: 600, color: C.teal, backgroundColor: '#e6f3f6', borderRadius: 8, paddingVertical: 2, paddingHorizontal: 6 },
  infoGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 9 },
  info: { width: '50%', marginBottom: 5, paddingRight: 8 },
  infoLabel: { fontSize: 6.8, color: C.faint, textTransform: 'uppercase', letterSpacing: 0.6 },
  infoValue: { fontSize: 9, color: C.ink },

  section: { marginTop: 18, marginBottom: 8, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', borderBottomWidth: 1.5, borderBottomColor: C.teal, paddingBottom: 5 },
  sectionTitle: { fontSize: 14, fontWeight: 700, color: C.teal },
  sectionSub: { fontSize: 8, color: C.muted, maxWidth: 300, textAlign: 'right' },

  row: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  col: { flex: 1 },
  card: { borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 11, backgroundColor: '#ffffff' },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  cardTitle: { fontSize: 10, fontWeight: 700, color: C.ink },
  cardNote: { fontSize: 7.5, color: C.muted },
  empty: { fontSize: 8.5, color: C.muted, fontStyle: 'italic' },

  tiles: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  tile: { flex: 1, borderRadius: 8, padding: 9, backgroundColor: C.soft, borderLeftWidth: 3 },
  tileLabel: { fontSize: 6.8, color: C.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  tileValue: { fontSize: 15, fontWeight: 700, color: C.ink, marginTop: 2, lineHeight: 1.15 },
  tileSub: { fontSize: 7.3, color: C.muted, marginTop: 1 },

  facts: { flexDirection: 'row', gap: 6, marginTop: 9 },
  fact: { flex: 1, backgroundColor: C.soft, borderRadius: 6, paddingVertical: 6, paddingHorizontal: 7 },
  factLabel: { fontSize: 6.6, color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  factValue: { fontSize: 11, fontWeight: 700, color: C.ink, marginTop: 1 },
  factNote: { fontSize: 6.8, color: C.muted },

  barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  barName: { width: 92, fontSize: 8.5, color: C.ink, paddingRight: 6 },
  barTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: C.track },
  barFill: { height: 6, borderRadius: 3 },
  barVal: { width: 34, textAlign: 'right', fontSize: 8.5, fontWeight: 700, color: C.ink },

  table: { borderWidth: 1, borderColor: C.line, borderRadius: 6 },
  tr: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 5, paddingHorizontal: 8, alignItems: 'center' },
  th: { flexDirection: 'row', backgroundColor: C.teal, paddingVertical: 5, paddingHorizontal: 8, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  thText: { fontSize: 7, fontWeight: 700, color: '#ffffff', textTransform: 'uppercase', letterSpacing: 0.5 },
  td: { fontSize: 8.5, color: C.ink },
  tdMuted: { fontSize: 8, color: C.muted },
  pill: { fontSize: 7.5, fontWeight: 700, borderRadius: 7, paddingVertical: 1.5, paddingHorizontal: 6, alignSelf: 'flex-end' },
});

// ── Primitives ──────────────────────────────────────────────────────────────

function arc(cx, cy, r, pct) {
  const p = Math.max(0, Math.min(99.99, pct));
  const a = (p / 100) * 2 * Math.PI;
  const x1 = cx + r * Math.sin(a);
  const y1 = cy - r * Math.cos(a);
  return `M ${cx} ${cy - r} A ${r} ${r} 0 ${p > 50 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function Ring({ size, r, stroke, value, color }) {
  const c = size / 2;
  return (
    <>
      <Circle cx={c} cy={c} r={r} fill="none" stroke={C.track} strokeWidth={stroke} />
      {value > 0 ? <Path d={arc(c, c, r, value)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" /> : null}
    </>
  );
}

export function Donut({ value, size = 90, stroke = 9, color = C.teal, children }) {
  return (
    <View style={{ width: size, height: size, position: 'relative' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Ring size={size} r={(size - stroke) / 2} stroke={stroke} value={clampPct(value)} color={color} />
      </Svg>
      <View style={{ position: 'absolute', top: 0, left: 0, width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>{children}</View>
    </View>
  );
}

export function TwinRing({ learn, practice, size = 90, children }) {
  const w = Math.max(2.5, size / 11);
  const outer = (size - w) / 2;
  const inner = outer - w - Math.max(1.2, w / 4);
  return (
    <View style={{ width: size, height: size, position: 'relative' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Ring size={size} r={outer} stroke={w} value={clampPct(learn)} color={C.teal2} />
        <Ring size={size} r={inner} stroke={w} value={clampPct(practice)} color={C.gold} />
      </Svg>
      {children ? <View style={{ position: 'absolute', top: 0, left: 0, width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>{children}</View> : null}
    </View>
  );
}

function Section({ title, sub, breakBefore }) {
  return (
    <View style={s.section} minPresenceAhead={breakBefore ? undefined : 140} break={breakBefore}>
      <Text style={s.sectionTitle}>{title}</Text>
      {sub ? <Text style={s.sectionSub}>{sub}</Text> : null}
    </View>
  );
}

function Card({ title, note, children, style, wrap = false }) {
  return (
    <View style={[s.card, style]} wrap={wrap}>
      {title ? (
        <View style={s.cardHead}>
          <Text style={s.cardTitle}>{title}</Text>
          {note ? <Text style={s.cardNote}>{note}</Text> : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

function Tile({ label, value, sub, color = C.teal }) {
  return (
    <View style={[s.tile, { borderLeftColor: color }]}>
      <Text style={s.tileLabel}>{label}</Text>
      <Text style={s.tileValue}>{value}</Text>
      {sub ? <Text style={s.tileSub}>{sub}</Text> : null}
    </View>
  );
}

function Fact({ label, value, note, low }) {
  return (
    <View style={s.fact}>
      <Text style={s.factLabel}>{label}</Text>
      <Text style={[s.factValue, low ? { color: C.low } : null]}>{value}</Text>
      {note ? <Text style={s.factNote}>{note}</Text> : null}
    </View>
  );
}

function Bar({ name, value, label, color = C.teal2, sub, nameWidth }) {
  return (
    <View style={s.barRow} wrap={false}>
      <View style={[s.barName, nameWidth ? { width: nameWidth } : null]}>
        <Text>{name}</Text>
        {sub ? <Text style={{ fontSize: 7, color: C.muted }}>{sub}</Text> : null}
      </View>
      <View style={s.barTrack}><View style={[s.barFill, { width: `${clampPct(value)}%`, backgroundColor: color }]} /></View>
      <Text style={s.barVal}>{label ?? `${clampPct(value)}%`}</Text>
    </View>
  );
}

function Columns({ values, labels, color = C.teal2, height = 96, valueSuffix = '' }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: height + 24, gap: 4 }}>
      {values.map((v, i) => (
        <View key={i} style={{ flex: 1, alignItems: 'center' }}>
          <Text style={{ fontSize: 7, color: C.ink, fontWeight: 600, marginBottom: 2 }}>{v}{valueSuffix}</Text>
          <View style={{ width: '70%', height: height * (clampPct(v) / 100) || 1, backgroundColor: color, borderTopLeftRadius: 2.5, borderTopRightRadius: 2.5 }} />
          <View style={{ width: '100%', height: 1, backgroundColor: C.line }} />
          <Text style={{ fontSize: 7, color: C.muted, marginTop: 2 }}>{labels[i]}</Text>
        </View>
      ))}
    </View>
  );
}

function Pill({ value }) {
  if (value == null) return <Text style={[s.td, { textAlign: 'right' }]}>—</Text>;
  const [fg, bg] = tone(Number(value));
  return <Text style={[s.pill, { color: fg, backgroundColor: bg }]}>{value}%</Text>;
}

function Table({ columns, rows, empty }) {
  if (!rows.length) return <Text style={s.empty}>{empty}</Text>;
  return (
    <View style={s.table}>
      <View style={s.th} fixed={false}>
        {columns.map((c) => <Text key={c.key} style={[s.thText, { flex: c.flex || 1, textAlign: c.align || 'left' }]}>{c.label}</Text>)}
      </View>
      {rows.map((row, i) => (
        <View key={i} style={[s.tr, i === 0 ? { borderTopWidth: 0 } : null, i % 2 ? { backgroundColor: '#fafcfd' } : null]} wrap={false}>
          {columns.map((c) => (
            <View key={c.key} style={{ flex: c.flex || 1, alignItems: c.align === 'right' ? 'flex-end' : 'flex-start' }}>
              {c.render ? c.render(row) : <Text style={s.td}>{row[c.key]}</Text>}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function LineChart({ points, width = 250, height = 120 }) {
  const values = points.map((p) => p.percentile);
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = Math.max(max - min, 1);
  const pad = 18;
  const iw = width - pad * 2;
  const ih = height - pad * 2 - 4;
  const xy = points.map((p, i) => [pad + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw), pad + ih - ((p.percentile - min) / range) * ih]);
  const line = xy.map((c, i) => `${i ? 'L' : 'M'} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`).join(' ');
  const area = `${line} L ${xy[xy.length - 1][0].toFixed(1)} ${pad + ih} L ${xy[0][0].toFixed(1)} ${pad + ih} Z`;
  return (
    <View style={{ width, height, position: 'relative' }}>
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <Line x1={pad} y1={pad + ih} x2={width - pad} y2={pad + ih} stroke={C.line} strokeWidth={1} />
        <Path d={area} fill="#2e9da1" fillOpacity={0.12} />
        <Path d={line} fill="none" stroke={C.teal} strokeWidth={2} strokeLinejoin="round" />
        {xy.map((c, i) => <Circle key={i} cx={c[0]} cy={c[1]} r={3.2} fill="#ffffff" stroke={C.teal} strokeWidth={1.8} />)}
      </Svg>
      {xy.map((c, i) => (
        <React.Fragment key={i}>
          <Text style={{ position: 'absolute', left: c[0] - 15, width: 30, top: c[1] - 14, textAlign: 'center', fontSize: 7, fontWeight: 700, color: C.ink }}>{points[i].percentile}</Text>
          <Text style={{ position: 'absolute', left: c[0] - 15, width: 30, top: height - 13, textAlign: 'center', fontSize: 7, color: C.muted }}>{points[i].label}</Text>
        </React.Fragment>
      ))}
    </View>
  );
}

// ── Sections ────────────────────────────────────────────────────────────────

function Cover({ brand, generatedAt, profile, s360, photo, engagement, courses }) {
  const overall = s360.overall || {};
  const name = profile.name || 'Student';
  const phone = [profile.communicationMobileCountryCode, profile.communicationMobile].filter(Boolean).join(' ')
    || [profile.registeredMobileCountryCode, profile.registeredMobile].filter(Boolean).join(' ');
  const info = [
    ['Phone', phone], ['Email', profile.email], ['Date of birth', profile.dob], ['Gender', profile.gender],
    ['Joined', profile.joinedOn ? longDay(profile.joinedOn) : ''], ['Batch', s360.batch?.name || s360.batch],
    ['Mentor', s360.mentor?.name || s360.mentor], ['Goal', s360.summary?.aspiration || profile.aspiration],
    ['Class', profile.classOfStudy], ['Board', profile.board], ['Place', profile.place], ['Enrolled on', plural(courses.length, 'course')],
  ].filter(([, v]) => v && typeof v !== 'object');
  const season = engagement?.journey ? engagement.journey.replace('/', ' ') : '';

  return (
    <>
      <View style={s.cover}>
        <View style={s.coverTop}>
          <Text style={s.coverBrand}>{brand}</Text>
          <Text style={s.coverDate}>Generated {generatedAt}</Text>
        </View>
        <Text style={s.coverTitle}>Student 360 Report</Text>
        <Text style={s.coverSub}>Preparation, performance and engagement, in one place</Text>
      </View>

      <View style={s.idCard} wrap={false}>
        {photo ? <Image src={photo} style={s.avatar} /> : (
          <View style={s.avatarEmpty}><Text style={{ fontSize: 22, fontWeight: 700, color: C.teal }}>{initials(name)}</Text></View>
        )}
        <View style={{ flex: 1, paddingLeft: 14, paddingRight: 10 }}>
          <Text style={s.name}>{name}</Text>
          <View style={s.chips}>
            <Text style={s.chip}>ID {profile.id}</Text>
            {profile.status ? <Text style={s.chip}>{String(profile.status).replace(/^\w/, (c) => c.toUpperCase())}</Text> : null}
            {season ? <Text style={s.chip}>Season {season}</Text> : null}
          </View>
          <View style={s.infoGrid}>
            {info.map(([label, value]) => (
              <View key={label} style={s.info}>
                <Text style={s.infoLabel}>{label}</Text>
                <Text style={s.infoValue}>{String(value)}</Text>
              </View>
            ))}
          </View>
        </View>
        <View style={{ width: 112, alignItems: 'center', borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 10 }}>
          <Text style={[s.infoLabel, { marginBottom: 6 }]}>Overall performance</Text>
          {overall.testsCounted > 0 ? (
            <>
              <Donut value={overall.performance} size={84} stroke={8}>
                <Text style={{ fontSize: 18, fontWeight: 700, color: C.ink }}>{overall.performance}%</Text>
              </Donut>
              <Text style={{ marginTop: 5, fontSize: 8.5, fontWeight: 700, color: C.teal, textAlign: 'center' }}>{overall.label}</Text>
              <Text style={{ fontSize: 7, color: C.muted, textAlign: 'center' }}>last {plural(overall.testsCounted, 'test')}</Text>
            </>
          ) : <Text style={[s.empty, { textAlign: 'center' }]}>No tests counted yet</Text>}
        </View>
      </View>

      {overall.summary ? (
        <View style={{ marginTop: 10, padding: 10, backgroundColor: '#eef7f9', borderLeftWidth: 3, borderLeftColor: C.teal, borderRadius: 4 }} wrap={false}>
          <Text style={{ fontSize: 9.5, color: C.ink }}>{overall.summary}</Text>
          {overall.rank != null ? <Text style={{ marginTop: 3, fontSize: 8, color: C.muted }}>Latest rank #{overall.rank}{overall.batchStrength ? ` of ${overall.batchStrength}` : ''}</Text> : null}
        </View>
      ) : null}
    </>
  );
}

function Headlines({ s360, engagement }) {
  const t = s360.summary || {};
  const att = s360.attendance || {};
  const e = engagement;
  return (
    <>
      <Section title="At a glance" sub="The headline figures on the Student 360 screen" />
      <View style={s.tiles} wrap={false}>
        <Tile label="Strike rate" value={t.strikeRateFrom > 0 ? `${t.strikeRate}%` : '—'} sub={t.strikeRateFrom > 0 ? `over ${plural(t.strikeRateFrom, 'quiz', 'quizzes')}` : 'no quizzes yet'} />
        <Tile label="Avg quiz score" value={t.averageScoreFrom > 0 ? `${t.averageScore} / ${t.averageScoreBase}` : '—'} color="#28c76f" />
        <Tile label="PYQ solved" value={num(t.pyqSolved)} sub={t.pyqSolvedFrom ? `of ${num(t.pyqSolvedFrom)}` : undefined} color="#7367f0" />
        <Tile label="Attendance, 30 days" value={att.tracked ? `${att.percent}%` : '—'} sub={att.tracked && att.percentDelta ? `${att.percentDelta > 0 ? '+' : ''}${att.percentDelta}% on the 30 days before` : (att.tracked ? undefined : 'not tracked')} color={C.sky} />
        <Tile label="Strong subject" value={t.strongSubject || '—'} sub={t.strongSubject ? `${t.strongSubjectPercentage}%` : undefined} color="#ff9f43" />
      </View>
      {e ? (
        <View style={s.tiles} wrap={false}>
          <Tile label="Day streak" value={plural(e.streak.current, 'day')} sub={`best ${plural(e.streak.best, 'day')}`} color={C.fair} />
          <Tile label="Season points" value={num(e.points)} sub={e.journey ? e.journey.replace('/', ' ') : undefined} color={C.gold} />
          <Tile label="Readiness" value={e.progress ? `${e.progress.readiness}%` : '—'} sub="by the app's measure" color={C.teal2} />
          <Tile label="Batch rank" value={e.progress?.batchRank > 0 ? `#${e.progress.batchRank}` : '—'} sub={e.progress?.batchRank > 0 ? `${e.progress.percentile} percentile` : undefined} color="#7367f0" />
          <Tile label="Active days" value={`${e.last30Days.activeDays} / 30`} sub="last 30 days" color={e.last30Days.activeDays < 8 ? C.low : C.good} />
        </View>
      ) : null}
    </>
  );
}

function Parents({ parents }) {
  if (!parents.length) return null;
  return (
    <Card title="Parents" note={plural(parents.length, 'linked account')} style={{ marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {parents.map((p) => (
          <View key={p.id} style={{ width: '48.5%', backgroundColor: C.soft, borderRadius: 6, padding: 8 }}>
            <Text style={{ fontSize: 9.5, fontWeight: 700, color: C.ink }}>
              {p.name}{p.isPrimary ? <Text style={{ fontSize: 7, color: C.teal, fontWeight: 700 }}>  PRIMARY</Text> : null}
            </Text>
            {p.relation && !/^\d+$/.test(String(p.relation)) ? <Text style={s.tdMuted}>{p.relation}</Text> : null}
            <Text style={s.tdMuted}>{[[p.countryCode, p.mobile].filter(Boolean).join(' '), p.email, p.place].filter(Boolean).join('  ·  ')}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

function OnTheApp({ e, firstName }) {
  if (!e) return null;
  const { goals, rings, streak, progress, focus, last30Days: last30 } = e;
  const today = progress?.today;
  const week = progress?.week || [];
  const todayIso = today?.date || e.history[e.history.length - 1]?.date;
  const earned = Object.fromEntries((e.badges || []).map((b) => [String(b.type).toUpperCase(), b]));
  const badgeTotal = (e.badges || []).reduce((sum, b) => sum + b.count, 0);
  const places = BOARDS.map(([board, period, label, when]) => ({ label, when, place: e.leaderboard?.[board]?.[period] })).filter((p) => p.place);
  const gap = progress && progress.targetScore > 0 ? progress.targetScore - progress.mockAvg : null;
  const accuracy30 = last30.questions > 0 ? Math.round((last30.correct / last30.questions) * 100) : null;
  const hub = e.improvementHub;
  const focusMax = Math.max(1, ...(focus?.week || []).map((d) => FOCUS_MODES.reduce((sum, [k]) => sum + (d[k] || 0), 0)));

  // 12 weeks as columns, Monday first.
  const lead = e.history.length ? (new Date(`${e.history[0].date}T12:00:00Z`).getUTCDay() + 6) % 7 : 0;
  const cells = [...Array.from({ length: lead }, () => null), ...e.history];
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const level = (d) => {
    if (!d.active) return 0;
    const fill = (d.learn + d.practice) / 2;
    return fill >= 90 ? 4 : fill >= 50 ? 3 : fill >= 20 ? 2 : 1;
  };

  return (
    <>
      <Section title="On the app" sub={`What ${firstName} sees in the mobile app${e.journey ? `, season ${e.journey.replace('/', ' ')}` : ''}: streak, daily rings, rank, badges and insights`} breakBefore />

      <View style={s.row} wrap={false}>
        <Card title="Streak and today" note={`${plural(streak.current, 'day')} in a row`} style={s.col}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <TwinRing learn={rings.learn} practice={rings.practice} size={92}>
              <Text style={{ fontSize: 20, fontWeight: 700, color: C.ink, lineHeight: 1 }}>{streak.current}</Text>
              <Text style={{ fontSize: 6.5, color: C.muted }}>day streak</Text>
            </TwinRing>
            <View style={{ flex: 1, paddingLeft: 12 }}>
              <LegendLine color={C.teal2} label="Learn" value={rings.learn} note={`${today ? duration(today.learnSeconds) : '0m'} of ${duration(goals.learnMinutes * 60)} today`} />
              <LegendLine color={C.gold} label="Practice" value={rings.practice} note={`${today ? num(today.questions) : 0} of ${plural(goals.questions, 'question')} today`} />
            </View>
          </View>
          <View style={s.facts}>
            <Fact label="Best streak" value={plural(streak.best, 'day')} />
            <Fact label="Last active" value={streak.lastActiveOn ? (streak.lastActiveOn === todayIso ? 'Today' : dayText(streak.lastActiveOn)) : 'Never'} low={!streak.lastActiveOn} />
            <Fact label="Right today" value={today && today.questions > 0 ? `${today.correct} / ${today.questions}` : '—'} />
          </View>
        </Card>

        <Card title="This week" note="Monday to Sunday" style={s.col}>
          {week.length === 0 ? <Text style={s.empty}>The week appears once {firstName} is enrolled on a season.</Text> : (
            <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                {week.map((d, i) => (
                  <View key={d.date} style={{ alignItems: 'center', opacity: d.date > todayIso ? 0.45 : 1 }}>
                    <TwinRing learn={d.learn * 100} practice={d.practice * 100} size={28} />
                    <Text style={{ fontSize: 7, marginTop: 2, color: d.date === todayIso ? C.teal : C.muted, fontWeight: d.date === todayIso ? 700 : 400 }}>{WEEKDAYS[i]}</Text>
                  </View>
                ))}
              </View>
              <View style={s.facts}>
                <Fact label="Watch time" value={duration(progress.watchTimeMinutes * 60)} note="lectures this week" />
                <Fact label="Quizzes" value={num(progress.quizzesDone)} note="done this week" />
                <Fact label="Questions" value={num(progress.questionsSolved)} note="solved this season" />
              </View>
            </>
          )}
        </Card>
      </View>

      <View style={s.row} wrap={false}>
        <Card title="Readiness and rank" note={`${num(e.points)} points`} style={s.col}>
          {!progress ? <Text style={s.empty}>{firstName} is not enrolled on a season yet, so the app shows no readiness or rank.</Text> : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontSize: 24, fontWeight: 700, color: C.teal, marginRight: 10, lineHeight: 1 }}>{progress.readiness}%</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 8.5, fontWeight: 600, color: C.ink }}>Ready, by the app's measure</Text>
                  <Text style={{ fontSize: 7.5, color: C.muted }}>
                    {gap == null ? 'No target score is set for the batch.' : gap > 0 ? `${num(gap)} marks away from the target of ${num(progress.targetScore)}.` : `Reached the target of ${num(progress.targetScore)} marks.`}
                  </Text>
                </View>
              </View>
              <View style={[s.barTrack, { marginTop: 9 }]}><View style={[s.barFill, { width: `${clampPct(progress.readiness)}%`, backgroundColor: C.teal }]} /></View>
              <View style={s.facts}>
                <Fact label="Mock average" value={num(progress.mockAvg)} note={progress.scoreTrend.length > 1 ? `${progress.scoreDeltaPoints >= 0 ? '+' : ''}${progress.scoreDeltaPoints} over ${progress.scoreTrend.length} mocks` : undefined} />
                <Fact label="Batch rank" value={progress.batchRank > 0 ? `#${progress.batchRank}` : '—'} note="by points" />
                <Fact label="Percentile" value={progress.batchRank > 0 ? `${progress.percentile}` : '—'} note="in the batch" />
              </View>
            </>
          )}
          {places.length > 0 ? (
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
              {places.map((p) => (
                <View key={`${p.label}${p.when}`} style={{ flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 6, padding: 6 }}>
                  <Text style={{ fontSize: 6.5, color: C.muted }}>{p.label}</Text>
                  <Text style={{ fontSize: 6.5, color: C.muted }}>{p.when}</Text>
                  <Text style={{ fontSize: 12, fontWeight: 700, color: C.ink }}>{ordinal(p.place.rank)}</Text>
                  <Text style={{ fontSize: 6.8, color: C.muted }}>{num(p.place.score)} pts</Text>
                </View>
              ))}
            </View>
          ) : null}
        </Card>

        <Card title="Badges" note={`${badgeTotal} earned`} style={s.col}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 7 }}>
            {BADGES.map((b) => {
              const own = earned[b.type];
              const [bg, fg] = BADGE_TINT[b.type] || [C.soft, C.muted];
              return (
                <View key={b.type} style={{ width: '50%', flexDirection: 'row', alignItems: 'center', opacity: own ? 1 : 0.45 }}>
                  <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: own ? bg : C.track, alignItems: 'center', justifyContent: 'center', marginRight: 6 }}>
                    <Text style={{ fontSize: 7.5, fontWeight: 700, color: own ? fg : C.faint }}>{BADGE_MARK[b.type]}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 8.5, fontWeight: 700, color: C.ink }}>{b.name}{own && own.count > 1 ? ` ×${own.count}` : ''}</Text>
                    <Text style={{ fontSize: 6.8, color: C.muted }}>{own ? `last on ${epochDayText(own.lastAwardedAt, { day: 'numeric', month: 'short' })}` : 'Not earned yet'}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
      </View>

      <Card title="Activity, last 12 weeks" note="A day counts when anything is learnt or attempted" style={{ marginBottom: 10 }}>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ marginRight: 4, marginTop: 10 }}>
            {WEEKDAYS.map((d, i) => <Text key={i} style={{ fontSize: 6, color: C.faint, height: 12, lineHeight: 1.6 }}>{i % 2 === 0 ? d : ' '}</Text>)}
          </View>
          {weeks.map((wk, w) => {
            const head = wk.find(Boolean);
            const month = head && Number(head.date.slice(8, 10)) <= 7 ? dayText(head.date, { month: 'short' }) : '';
            return (
              <View key={w} style={{ marginRight: 3 }}>
                <Text style={{ fontSize: 6, color: C.muted, height: 10 }}>{month || ' '}</Text>
                {Array.from({ length: 7 }, (_, i) => {
                  const d = wk[i];
                  return <View key={i} style={{ width: 10, height: 10, marginBottom: 2, borderRadius: 2, backgroundColor: d ? HEAT[level(d)] : '#ffffff' }} />;
                })}
              </View>
            );
          })}
          <View style={{ flex: 1, paddingLeft: 10, justifyContent: 'flex-end' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginBottom: 4 }}>
              <Text style={{ fontSize: 6.5, color: C.muted, marginRight: 3 }}>Less</Text>
              {HEAT.map((h) => <View key={h} style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: h, marginRight: 2 }} />)}
              <Text style={{ fontSize: 6.5, color: C.muted, marginLeft: 2 }}>Both rings closed</Text>
            </View>
          </View>
        </View>
        <View style={s.facts}>
          <Fact label="Active days" value={`${last30.activeDays} / 30`} note="last 30 days" low={last30.activeDays < 8} />
          <Fact label="Learning time" value={duration(last30.learnSeconds)} note="last 30 days" />
          <Fact label="Questions" value={num(last30.questions)} note="last 30 days" />
          <Fact label="Accuracy" value={accuracy30 == null ? '—' : `${accuracy30}%`} note="of those attempted" />
          <Fact label="Points earned" value={num(last30.points)} note="last 30 days" />
        </View>
      </Card>

      <Card title="What the app tells them" note={hub ? `${num(hub.recoverableMarks)} marks recoverable${hub.urgency ? ` · ${hub.urgency.toLowerCase()} urgency` : ''}` : undefined} style={{ marginBottom: 10 }}>
        {e.insights.length === 0 && !hub ? <Text style={s.empty}>No insights yet. They appear once there is enough activity and test data.</Text> : null}
        {e.insights.map((insight) => {
          const [label, fg, bg] = TONES[insight.tone] || TONES.tip;
          return (
            <View key={insight.id} style={{ flexDirection: 'row', marginBottom: 6, backgroundColor: bg, borderLeftWidth: 3, borderLeftColor: fg, borderRadius: 4, padding: 7 }} wrap={false}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 6.8, fontWeight: 700, color: fg, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Text>
                <Text style={{ fontSize: 9, fontWeight: 700, color: C.ink }}>{insight.title}</Text>
                <Text style={{ fontSize: 8.3, color: C.body }}>{insight.body}</Text>
              </View>
            </View>
          );
        })}
        {hub && hub.priorityAreas.length > 0 ? (
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }} wrap={false}>
            <View style={{ flex: 1 }}>
              <Text style={[s.factLabel, { marginBottom: 5 }]}>Weakest chapters</Text>
              {hub.priorityAreas.map((a) => <Bar key={`${a.subject}-${a.chapter}`} name={a.chapter} sub={a.subject} value={a.accuracy} color={C.fair} nameWidth={110} />)}
            </View>
            {hub.actions?.length ? (
              <View style={{ flex: 1 }}>
                <Text style={[s.factLabel, { marginBottom: 5 }]}>Suggested next steps</Text>
                {hub.actions.map((a, i) => (
                  <View key={i} style={{ flexDirection: 'row', marginBottom: 5 }}>
                    <Text style={{ width: 14, fontSize: 8.5, fontWeight: 700, color: C.teal }}>{i + 1}.</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 8.5, fontWeight: 600, color: C.ink }}>{a.title}</Text>
                      {a.subtitle ? <Text style={{ fontSize: 7.5, color: C.muted }}>{a.subtitle}</Text> : null}
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
      </Card>

      <View style={s.row} wrap={false}>
        <Card title="Subject strength" note="Mastery, as the app shows it" style={s.col}>
          {!progress || progress.subjects.length === 0 ? <Text style={s.empty}>Appears after the first reported test or practice of the season.</Text>
            : progress.subjects.map((sub) => <Bar key={sub.key} name={sub.name} value={sub.mastery} />)}
        </Card>
        <Card title="Focus timer" note={`${plural(focus.streak, 'day')} streak`} style={s.col}>
          {focus.weekSeconds === 0 && focus.lastWeekSeconds === 0 && focus.bestStreak === 0 ? <Text style={s.empty}>{firstName} has not used the focus timer.</Text> : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 52, gap: 6 }}>
                {focus.week.map((d, i) => (
                  <View key={d.date} style={{ flex: 1, alignItems: 'center' }}>
                    <View style={{ width: '60%', height: 40, justifyContent: 'flex-end' }}>
                      {FOCUS_MODES.map(([k, , color]) => (d[k] > 0 ? <View key={k} style={{ height: 40 * (d[k] / focusMax), backgroundColor: color }} /> : null))}
                    </View>
                    <Text style={{ fontSize: 6.5, color: C.muted, marginTop: 2 }}>{WEEKDAYS[i]}</Text>
                  </View>
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                {FOCUS_MODES.map(([k, label, color]) => (
                  <View key={k} style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ width: 6, height: 6, borderRadius: 1, backgroundColor: color, marginRight: 3 }} />
                    <Text style={{ fontSize: 6.8, color: C.muted }}>{label}</Text>
                  </View>
                ))}
              </View>
              <View style={s.facts}>
                <Fact label="This week" value={duration(focus.weekSeconds)} note={`${plural(focus.sessionsThisWeek, 'session')} · last week ${duration(focus.lastWeekSeconds)}`} />
                <Fact label="Today" value={duration(focus.todaySeconds)} />
                <Fact label="Best streak" value={plural(focus.bestStreak, 'day')} note="15 min or more a day" />
              </View>
            </>
          )}
        </Card>
      </View>
    </>
  );
}

function LegendLine({ color, label, value, note }) {
  return (
    <View style={{ flexDirection: 'row', marginBottom: 7 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color, marginTop: 2, marginRight: 6 }} />
      <View>
        <Text style={{ fontSize: 9, color: C.ink }}>{label} <Text style={{ fontWeight: 700 }}>{clampPct(value)}%</Text></Text>
        <Text style={{ fontSize: 7.5, color: C.muted }}>{note}</Text>
      </View>
    </View>
  );
}

function Academics({ s360, courses, courseProgress, reports, scholarships, formatMoney }) {
  const subjects = s360.subjects || [];
  const overall = s360.overall || {};
  const tests = s360.lastTests || [];
  const examPoints = tests.filter((t) => t.percentile != null).slice().reverse().map((t, i) => ({ label: `T${i + 1}`, percentile: t.percentile }));
  const quizBars = (s360.examTrend || []).map((q) => pctOf(q.score, q.max)).filter((v) => v != null);
  const last = examPoints[examPoints.length - 1];
  const delta = examPoints.length > 1 ? last.percentile - examPoints[examPoints.length - 2].percentile : null;
  const avg = examPoints.length ? Math.round(examPoints.reduce((sum, p) => sum + p.percentile, 0) / examPoints.length) : null;
  const lectures = courseProgress?.subjects || [];
  const done = lectures.reduce((sum, x) => sum + (x.modulesDone || 0), 0);
  const total = lectures.reduce((sum, x) => sum + (x.modulesTotal || 0), 0);

  return (
    <>
      <Section title="Academics" sub="Scores, courses, lectures watched and the reports sent home, as on the parent portal" />

      <View style={s.row} wrap={false}>
        <Card title="Exam performance" note={delta != null ? `${delta >= 0 ? 'Up' : 'Down'} ${Math.abs(delta)} on the test before` : 'Percentile per exam'} style={s.col}>
          {examPoints.length === 0 ? <Text style={s.empty}>No completed exams yet.</Text> : (
            <>
              {examPoints.length > 1 ? <LineChart points={examPoints} width={232} height={112} /> : null}
              <View style={s.facts}>
                <Fact label="Latest" value={`${last.percentile}`} note="percentile" />
                <Fact label="Best" value={`${Math.max(...examPoints.map((m) => m.percentile))}`} note="percentile" />
                <Fact label="Average" value={`${avg}`} note="percentile" />
                {overall.rank != null ? <Fact label="Rank" value={`#${overall.rank}`} note={overall.batchStrength ? `of ${overall.batchStrength}` : 'latest'} /> : null}
              </View>
            </>
          )}
        </Card>
        <Card title="Quiz scores" note={`Last ${plural(quizBars.length, 'quiz', 'quizzes')}, % of total`} style={s.col}>
          {quizBars.length === 0 ? <Text style={s.empty}>No quiz reports yet.</Text>
            : <Columns values={quizBars} labels={quizBars.map((_, i) => `${i + 1}`)} height={110} valueSuffix="%" />}
        </Card>
      </View>

      {tests.length > 0 ? (
        <Card title="Exams" note={`Latest ${plural(tests.length, 'exam')}`} style={{ marginBottom: 10 }} wrap={tests.length > 14}>
          <Table
            empty=""
            rows={tests}
            columns={[
              { key: 'name', label: 'Exam', flex: 3, render: (t) => <View><Text style={[s.td, { fontWeight: 600 }]}>{t.name}</Text>{t.subject ? <Text style={s.tdMuted}>{t.subject}</Text> : null}</View> },
              { key: 'date', label: 'Date', flex: 1.3, render: (t) => <Text style={s.tdMuted}>{longDay(t.date)}</Text> },
              { key: 'score', label: 'Score', align: 'right', render: (t) => <Text style={s.td}>{t.score}<Text style={s.tdMuted}>{t.max ? ` / ${t.max}` : ''}</Text></Text> },
              { key: 'rank', label: 'Rank', align: 'right', render: (t) => <Text style={s.td}>{t.rank != null ? `#${t.rank}` : '—'}<Text style={s.tdMuted}>{t.batchStrength ? ` of ${t.batchStrength}` : ''}</Text></Text> },
              { key: 'percentile', label: 'Percentile', align: 'right', render: (t) => <Text style={[s.td, { fontWeight: 700 }]}>{t.percentile ?? '—'}</Text> },
            ]}
          />
        </Card>
      ) : null}

      <View style={s.row} wrap={false}>
        <Card title="Subject averages" note="Last 5 quizzes each" style={s.col}>
          {subjects.length === 0 ? <Text style={s.empty}>No quiz reports yet.</Text> : subjects.map((sub) => <Bar key={sub.name} name={sub.name} value={sub.percent} color={C.teal} />)}
        </Card>
        <Card title="Lectures watched" note={total > 0 ? `${done} of ${total} videos` : undefined} style={s.col}>
          {lectures.length === 0 ? <Text style={s.empty}>No video progress yet.</Text> : (
            <>
              {courseProgress.courseName ? <Text style={{ fontSize: 8, color: C.muted, marginBottom: 6 }}>{courseProgress.courseName}</Text> : null}
              {lectures.map((x) => <Bar key={x.id} name={x.name} sub={`${x.modulesDone} of ${plural(x.modulesTotal, 'video')}${x.totalHours ? ` · ${x.watchHours ?? 0} of ${x.totalHours} h` : ''}`} value={x.percent} color={C.sky} nameWidth={118} />)}
            </>
          )}
        </Card>
      </View>

      <Card title="Courses and test series" note={`${courses.length} enrolled`} style={{ marginBottom: 10 }} wrap={courses.length > 12}>
        <Table
          empty="No active enrolments."
          rows={courses}
          columns={[
            { key: 'name', label: 'Course', flex: 3.2, render: (c) => <View><Text style={[s.td, { fontWeight: 600 }]}>{c.name}</Text><Text style={s.tdMuted}>{[c.type === 'test-series' ? 'Test series' : 'Course', c.source ? `${c.source}${c.source === 'Granted' && c.viaBatch ? ' through a batch' : ''}` : '', c.order ? `Order #${c.order.number}` : ''].filter(Boolean).join('  ·  ')}</Text></View> },
            { key: 'enrolledOn', label: 'Enrolled', flex: 1.2, render: (c) => <Text style={s.tdMuted}>{c.enrolledOn ? longDay(c.enrolledOn) : '—'}</Text> },
            { key: 'accessEndsOn', label: 'Access till', flex: 1.2, render: (c) => <Text style={s.tdMuted}>{c.accessEndsOn ? longDay(c.accessEndsOn) : '—'}</Text> },
            {
              key: 'progress', label: 'Progress', flex: 1.6, align: 'right', render: (c) => (
                <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%' }}>
                  <View style={[s.barTrack, { height: 5 }]}><View style={[s.barFill, { height: 5, width: `${clampPct(c.progress)}%`, backgroundColor: C.teal }]} /></View>
                  <Text style={[s.td, { width: 28, textAlign: 'right', fontWeight: 700 }]}>{clampPct(c.progress)}%</Text>
                </View>
              ),
            },
          ]}
        />
      </Card>

      <Card title="Recent scores" note={plural((s360.quizzes || []).length, 'attempt')} style={{ marginBottom: 10 }} wrap={(s360.quizzes || []).length > 16}>
        <Table
          empty="No quizzes attempted yet."
          rows={s360.quizzes || []}
          columns={[
            { key: 'title', label: 'Quiz', flex: 3.4, render: (q) => <Text style={[s.td, { fontWeight: 600 }]}>{q.title}</Text> },
            { key: 'date', label: 'Date', flex: 1.3, render: (q) => <Text style={s.tdMuted}>{longDay(q.dateOfExam)}</Text> },
            { key: 'score', label: 'Score', align: 'right', render: (q) => <Text style={s.td}>{q.score}<Text style={s.tdMuted}>{q.max ? ` / ${q.max}` : ''}</Text></Text> },
            { key: 'accuracy', label: 'Accuracy', align: 'right', render: (q) => <Pill value={q.accuracy} /> },
          ]}
        />
      </Card>

      <View style={s.row} wrap={false}>
        <Card title="Progress reports" note={plural(reports.length, 'report')} style={s.col}>
          {reports.length === 0 ? <Text style={s.empty}>No progress report has been issued to this student yet.</Text> : reports.map((r) => (
            <View key={r.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: C.line }}>
              <View style={{ flex: 1, paddingRight: 6 }}>
                <Text style={[s.td, { fontWeight: 600 }]}>{r.title}</Text>
                <Text style={s.tdMuted}>Issued {longDay(r.issuedOn)}</Text>
              </View>
              {r.url ? <Link src={r.url} style={{ fontSize: 8, color: C.teal2 }}>Open</Link> : null}
            </View>
          ))}
        </Card>
        <Card title="Scholarships and fee concessions" note={scholarships == null ? undefined : plural(scholarships.length, 'request')} style={s.col}>
          {scholarships == null ? <Text style={s.empty}>Not available to this login.</Text>
            : scholarships.length === 0 ? <Text style={s.empty}>No scholarship or concession for this student.</Text>
              : scholarships.map((row) => (
                <View key={row.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: C.line }}>
                  <View style={{ flex: 1, paddingRight: 6 }}>
                    <Text style={[s.td, { fontWeight: 600 }]}>{row.source === 'referral' ? 'Referral reward' : (row.scheme?.name || 'No scheme')}</Text>
                    <Text style={s.tdMuted}>{[row.order?.orderNumber ? `Order ${row.order.orderNumber}` : '', row.reason].filter(Boolean).join('  ·  ')}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[s.td, { fontWeight: 700 }]}>{formatMoney(row.approvedAmount || row.amount, row.currency)}</Text>
                    <Text style={s.tdMuted}>{String(row.status || '').replace(/^\w/, (c) => c.toUpperCase())}</Text>
                  </View>
                </View>
              ))}
        </Card>
      </View>
    </>
  );
}

function Attendance({ attendance }) {
  const all = attendance?.months || [];
  const tracked = attendance?.tracked;
  const months = all.filter((m) => m.total > 0).slice(0, 8).reverse();
  const present = all.reduce((sum, m) => sum + (m.present || 0), 0);
  const absent = all.reduce((sum, m) => sum + (m.absent || 0), 0);
  const yearTotal = all.reduce((sum, m) => sum + (m.total || 0), 0);
  const yearPct = present + absent ? Math.round((present / (present + absent)) * 100) : null;
  const marked = all.flatMap((m) => m.days || []).filter((d) => d.status === 'present' || d.status === 'absent').sort((a, b) => (a.date < b.date ? 1 : -1));
  let streak = 0;
  for (const d of marked) { if (d.status === 'present') streak += 1; else break; }
  const lastAbsent = marked.find((d) => d.status === 'absent')?.date;
  const since = all.length ? String(all[all.length - 1].label || '').split(' ')[0] : '';
  const attLabel = (p) => (p >= 85 ? 'High' : p >= 70 ? 'Fair' : 'Low');

  return (
    <>
      <Section title="Class attendance" sub={tracked && yearTotal > 0 ? `${Math.round((present / yearTotal) * 100)}% this academic year` : undefined} />
      {!tracked ? <Card><Text style={s.empty}>Attendance is not tracked for this student.</Text></Card> : (
        <>
          <View style={s.tiles} wrap={false}>
            <Tile label="Last 30 days" value={`${attendance.percent}%`} sub={`${attLabel(attendance.percent)}${attendance.percentDelta ? ` · ${attendance.percentDelta > 0 ? '+' : ''}${attendance.percentDelta}% on the 30 days before` : ''}`} color={attendance.percent < 70 ? C.low : C.good} />
            <Tile label="This month" value={`${all[0]?.present ?? 0} / ${all[0]?.total ?? 0}`} sub={`classes attended in ${all[0]?.label || 'this month'}`} color={C.sky} />
            <Tile label={since ? `Since ${since}` : 'Academic year'} value={yearPct == null ? '—' : `${yearPct}%`} sub={`${present} present · ${absent} absent`} color={C.teal} />
            <Tile label="Attendance streak" value={plural(streak, 'class day')} sub={lastAbsent ? `last absent on ${dayText(lastAbsent)}` : 'never marked absent'} color={C.gold} />
          </View>

          {months.length > 0 ? (
            <Card title="Month by month" note={`Present on ${present} of ${yearTotal} class days this academic year`} style={{ marginBottom: 10 }}>
              <Columns values={months.map((m) => m.percent)} labels={months.map((m) => String(m.label || '').slice(0, 3))} color="#28c76f" height={80} valueSuffix="%" />
            </Card>
          ) : null}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {all.filter((m) => m.days?.length && m.total > 0).map((m) => <MonthCalendar key={m.key || m.label} month={m} />)}
          </View>
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 6 }}>
            {[['Present', C.goodBg, C.good], ['Absent', C.lowBg, C.low], ['Holiday, off or upcoming', C.soft, C.faint]].map(([label, bg, fg]) => (
              <View key={label} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: bg, borderWidth: 1, borderColor: fg, marginRight: 4 }} />
                <Text style={{ fontSize: 7, color: C.muted }}>{label}</Text>
              </View>
            ))}
          </View>
        </>
      )}
    </>
  );
}

function MonthCalendar({ month }) {
  const lead = (month.days[0].weekday + 6) % 7; // weekday 0 = Sunday; Monday first
  const cells = [...Array.from({ length: lead }, () => null), ...month.days];
  const cell = 21;
  const color = (st) => (st === 'present' ? [C.goodBg, C.good] : st === 'absent' ? [C.lowBg, C.low] : [C.soft, C.faint]);
  return (
    <View style={{ width: 167, borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 8 }} wrap={false}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
        <Text style={{ fontSize: 8.5, fontWeight: 700, color: C.ink }}>{month.label}</Text>
        <Text style={{ fontSize: 7, color: C.muted }}>{month.present ?? 0}/{month.total ?? 0} · {month.percent ?? 0}%</Text>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <Text key={i} style={{ width: cell + 1.5, textAlign: 'center', fontSize: 6, color: C.faint }}>{d}</Text>)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map((c, i) => {
          if (!c) return <View key={`p${i}`} style={{ width: cell, height: 15, margin: 0.75 }} />;
          const [bg, fg] = color(c.status);
          return (
            <View key={c.date} style={{ width: cell, height: 15, margin: 0.75, borderRadius: 3, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 6.5, color: fg, fontWeight: c.status === 'present' || c.status === 'absent' ? 700 : 400 }}>{c.day}{c.late ? '*' : ''}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function LectureAppendix({ courseProgress }) {
  const subjects = (courseProgress?.subjects || []).filter((x) => (x.chapters || []).length);
  if (!subjects.length) return null;
  return (
    <>
      <Section title="Lectures watched, chapter by chapter" sub={courseProgress.courseName || undefined} breakBefore />
      {subjects.map((sub) => (
        <View key={sub.id} style={{ marginBottom: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: C.soft, borderRadius: 5, paddingVertical: 5, paddingHorizontal: 8, marginBottom: 4 }} minPresenceAhead={40}>
            <Text style={{ fontSize: 10, fontWeight: 700, color: C.ink }}>{sub.name}</Text>
            <Text style={{ fontSize: 8, color: C.muted }}>{sub.modulesDone} of {plural(sub.modulesTotal, 'video')}  ·  <Text style={{ fontWeight: 700, color: C.teal }}>{sub.percent}%</Text></Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 }}>
            {sub.chapters.map((c) => (
              <View key={c.id} style={{ width: 254, flexDirection: 'row', alignItems: 'center', paddingVertical: 2.5, borderBottomWidth: 0.5, borderBottomColor: C.line }} wrap={false}>
                <Text style={{ flex: 1, fontSize: 7.8, color: C.ink, paddingRight: 4 }}>{c.name}</Text>
                <View style={{ width: 54, height: 4, borderRadius: 2, backgroundColor: C.track }}><View style={{ width: `${clampPct(c.percent)}%`, height: 4, borderRadius: 2, backgroundColor: c.percent >= 90 ? C.good : C.sky }} /></View>
                <Text style={{ width: 52, textAlign: 'right', fontSize: 7.3, color: C.muted }}>{c.modulesDone}/{c.modulesTotal} · {c.percent}%</Text>
              </View>
            ))}
          </View>
        </View>
      ))}
    </>
  );
}

// ── Document ────────────────────────────────────────────────────────────────

export default function Student360ReportDocument({
  brand, generatedAt, profile, s360, courses, engagement, courseProgress, reports, scholarships, photo, formatMoney,
}) {
  const name = profile.name || 'Student';
  const firstName = name.split(' ')[0] || 'The student';
  return (
    <Document title={`Student 360 - ${name}`} author={brand} subject="Student 360 report" creator={brand} producer={brand}>
      <Page size="A4" orientation="portrait" style={s.page}>
        <View
          fixed
          style={s.runHead}
          render={({ pageNumber }) => (pageNumber > 1 ? (
            <>
              <Text style={s.runBrand}>{brand} · Student 360</Text>
              <Text style={s.runName}>{name} · ID {profile.id}</Text>
            </>
          ) : null)}
        />
        <Text fixed style={s.footLeft}>Confidential: for the student, the family and the institute's staff. Generated {generatedAt}.</Text>
        <Text fixed style={s.footRight} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />

        <Cover brand={brand} generatedAt={generatedAt} profile={profile} s360={s360} photo={photo} engagement={engagement} courses={courses} />
        <Headlines s360={s360} engagement={engagement} />
        <View style={{ marginTop: 4 }}><Parents parents={profile.parents || []} /></View>
        <OnTheApp e={engagement} firstName={firstName} />
        <Academics s360={s360} courses={courses} courseProgress={courseProgress} reports={reports} scholarships={scholarships} formatMoney={formatMoney} />
        <Attendance attendance={s360.attendance} />
        <LectureAppendix courseProgress={courseProgress} />
      </Page>
    </Document>
  );
}
