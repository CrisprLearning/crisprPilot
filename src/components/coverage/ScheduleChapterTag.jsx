import React from 'react';
import Select from '../Select';

// The chapter a classroom lecture or live stream teaches (Schedules → event
// form). It is optional: a class that is tagged counts towards Syllabus
// Coverage once it has been held. `courses` is the schedule lookups' course
// list, each with its modules and their chapters.

const labelStyle = { fontSize: 12, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.04em', fontWeight: 600 };
const selectStyle = { width: '100%', padding: '9px 12px', border: '1px solid var(--line)', borderRadius: 8, fontSize: 14, color: 'var(--ink)', background: 'var(--panel)', outline: 'none', appearance: 'auto' };

export default function ScheduleChapterTag({ courses, courseId, moduleId, chapterId, setCourseId, setModuleId, setChapterId }) {
  const course = (courses || []).find((c) => String(c.id) === String(courseId));
  const modules = course?.modules || [];
  const chapters = modules.find((m) => String(m.id) === String(moduleId))?.chapters || [];
  const partial = Boolean(courseId) && !chapterId;

  return (
    <div style={{ display: 'grid', gap: 6, marginTop: 10 }} data-testid="schedule-chapter-tag">
      <span style={labelStyle}>Chapter taught (optional)</span>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
        <Select aria-label="Course of the chapter taught" value={courseId || ''} onChange={(e) => { setCourseId(e.target.value); setModuleId(''); setChapterId(''); }} style={selectStyle}>
          <option value="">No chapter</option>
          {(courses || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select aria-label="Subject of the chapter taught" value={moduleId || ''} onChange={(e) => { setModuleId(e.target.value); setChapterId(''); }} disabled={!course} style={selectStyle}>
          <option value="">{course ? 'Pick subject' : 'Pick course first'}</option>
          {modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </Select>
        <Select aria-label="Chapter taught" value={chapterId || ''} onChange={(e) => setChapterId(e.target.value)} disabled={!moduleId} style={selectStyle}>
          <option value="">{moduleId ? 'Pick chapter' : 'Pick subject first'}</option>
          {chapters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </div>
      <span style={{ fontSize: 12, color: partial ? 'var(--orange-56)' : 'var(--muted)', lineHeight: 1.45 }}>
        {partial
          ? 'Pick the chapter as well, or the class is not counted in Syllabus Coverage.'
          : 'A tagged class counts towards the batch\'s Syllabus Coverage once it has been held.'}
      </span>
    </div>
  );
}
