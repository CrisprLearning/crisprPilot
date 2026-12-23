import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DateInput from '../components/DatePicker';
import { confirmDialog } from '../components/DialogHost';
import Icon from '../components/Icon';
import { apiError } from '../lib/api';
import { formatInstitute, instituteInputToDate, toInstituteInput } from '../lib/instituteTime';
import { PERMS } from '../lib/permissions';
import { getPyqSummary } from '../lib/pyqAppApi';
import {
  AUDIENCES,
  FREQUENCIES,
  IMAGE_ACCEPT,
  MAX_BODY_LENGTH,
  MAX_CTA_LABEL_LENGTH,
  MAX_HEADLINE_LENGTH,
  MAX_SLIDES,
  MAX_TITLE_LENGTH,
  createStoryAd,
  deleteStoryAd,
  listStoryAdLeads,
  listStoryAds,
  setStoryAdActive,
  updateStoryAd,
  uploadStoryAdImage,
  validateStoryAdImage,
} from '../lib/pyqStoryAdsApi';
import { useToast } from '../lib/toast';
import { Can, usePermission } from '../lib/userStore';
import './SocialPostsPage.css';
import './PyqStoryAdsPage.css';

// Admissions → PYQ Story Ads (crispr-api /api/admin/pyq-app/story-ads,
// src/lib/pyqStoryAdsApi.js). A story ad is a full-screen popup the PYQ app
// shows when it is opened: one to five slides that move on by themselves like
// a story, and a button that opens a page of ours (a course, a registration
// form). Nothing shows in the app until an ad is published here.

const STATUS = {
  live: { label: 'Live', note: 'Showing in the app now' },
  scheduled: { label: 'Scheduled', note: 'Published; waiting for its start' },
  paused: { label: 'Paused', note: 'Not showing in the app' },
  ended: { label: 'Ended', note: 'Past its end; not showing' },
};

const LEADS_PER_PAGE = 25;

const number = (value) => Number(value || 0).toLocaleString('en-IN');
const moment = (epoch) => formatInstitute(epoch, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const isoMoment = (value) => (value ? moment(Math.floor(new Date(value).getTime() / 1000)) : '—');

// "+919876543210" as "+91 98765 43210".
function mobileLabel(mobile) {
  const match = /^\+91(\d{5})(\d{5})$/.exec(mobile || '');
  return match ? `+91 ${match[1]} ${match[2]}` : (mobile || '—');
}

function scheduleLabel(ad) {
  if (ad.startsAt && ad.endsAt) return `${moment(ad.startsAt)} to ${moment(ad.endsAt)}`;
  if (ad.startsAt) return `From ${moment(ad.startsAt)}`;
  if (ad.endsAt) return `Until ${moment(ad.endsAt)}`;
  return 'No end date';
}

function isHttpsLink(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

// The slide as the phone shows it: the image edge to edge, the story bars at
// the top, the words over a shade at the bottom, then the button.
function PhonePreview({ slide, count, index, ctaLabel }) {
  return (
    <div className="psa-phone" aria-label="How the slide looks in the app">
      {slide?.src ? <img src={slide.src} alt="" /> : <div className="psa-phone-empty"><Icon className="ti ti-image" /><span>Add a slide image</span></div>}
      <div className="psa-phone-bars" aria-hidden="true">
        {Array.from({ length: Math.max(1, count) }, (_, bar) => <span key={bar} className={bar < index ? 'is-done' : bar === index ? 'is-now' : ''} />)}
      </div>
      <span className="psa-phone-close" aria-hidden="true"><Icon className="ti ti-close" /></span>
      <div className="psa-phone-foot">
        {slide?.headline ? <strong>{slide.headline}</strong> : null}
        {slide?.body ? <p>{slide.body}</p> : null}
        <span className="psa-phone-cta">{ctaLabel || 'Register now'}</span>
      </div>
    </div>
  );
}

function emptyForm() {
  return {
    title: '', ctaLabel: 'Register now', ctaUrl: '', slideSeconds: 10, audience: 'all', exams: [], frequency: 'daily',
    startsAt: '', endsAt: '',
  };
}

let slideKey = 0;
const newSlide = (values) => ({ key: `s${slideKey += 1}`, image: null, file: null, src: null, headline: '', body: '', ...values });

function AdFormModal({ ad, exams, onClose, onSaved, showToast }) {
  const [form, setForm] = useState(() => (ad ? {
    title: ad.title, ctaLabel: ad.ctaLabel, ctaUrl: ad.ctaUrl, slideSeconds: ad.slideSeconds, audience: ad.audience,
    exams: ad.exams || [], frequency: ad.frequency,
    startsAt: ad.startsAt ? toInstituteInput(ad.startsAt) : '', endsAt: ad.endsAt ? toInstituteInput(ad.endsAt) : '',
  } : emptyForm()));
  const [slides, setSlides] = useState(() => (ad?.slides || []).map((slide) => newSlide({
    image: slide.image, src: slide.image, headline: slide.headline || '', body: slide.body || '',
  })));
  const [current, setCurrent] = useState(0);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const inputRef = useRef(null);
  const objectUrls = useRef([]);

  useEffect(() => () => objectUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const setField = (key, value) => {
    setForm((cur) => ({ ...cur, [key]: value }));
    setErrors((cur) => ({ ...cur, [key]: undefined }));
  };
  const setSlideField = (key, value) => setSlides((cur) => cur.map((slide, index) => (index === current ? { ...slide, [key]: value } : slide)));

  const addFiles = (files) => {
    const picked = Array.from(files || []);
    if (picked.length === 0) return;
    const room = MAX_SLIDES - slides.length;
    const problem = picked.map(validateStoryAdImage).find(Boolean);
    if (problem) { setErrors((cur) => ({ ...cur, slides: problem })); return; }
    const added = picked.slice(0, room).map((file) => {
      const src = URL.createObjectURL(file);
      objectUrls.current.push(src);
      return newSlide({ file, src });
    });
    setSlides((cur) => [...cur, ...added]);
    setCurrent(slides.length);
    setErrors((cur) => ({ ...cur, slides: picked.length > room ? `A story can have at most ${MAX_SLIDES} slides.` : undefined }));
  };

  const removeSlide = (index) => {
    setSlides((cur) => cur.filter((_, at) => at !== index));
    setCurrent((cur) => Math.max(0, cur > index || cur === slides.length - 1 ? cur - 1 : cur));
  };

  const moveSlide = (index, by) => {
    const to = index + by;
    if (to < 0 || to >= slides.length) return;
    setSlides((cur) => {
      const next = [...cur];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });
    setCurrent(to);
  };

  const toggleExam = (slug) => setField('exams', form.exams.includes(slug) ? form.exams.filter((item) => item !== slug) : [...form.exams, slug]);

  const validate = () => {
    const found = {};
    if (!form.title.trim()) found.title = 'Give the ad a name.';
    if (slides.length === 0) found.slides = 'Add at least one slide.';
    if (!form.ctaLabel.trim()) found.ctaLabel = 'Enter the words on the button.';
    if (!isHttpsLink(form.ctaUrl.trim())) found.ctaUrl = 'Enter a full link starting with https://';
    const starts = form.startsAt ? instituteInputToDate(form.startsAt) : null;
    const ends = form.endsAt ? instituteInputToDate(form.endsAt) : null;
    if (starts && ends && ends <= starts) found.endsAt = 'The end must be after the start.';
    return found;
  };

  const save = async (publish) => {
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      // Uploaded only now, so a cancelled form leaves nothing behind on the storage.
      const stored = [];
      for (const slide of slides) {
        // eslint-disable-next-line no-await-in-loop
        const image = slide.file ? await uploadStoryAdImage(slide.file) : slide.image;
        stored.push({ image, headline: slide.headline.trim() || null, body: slide.body.trim() || null });
      }
      const epoch = (value) => (value ? Math.floor(instituteInputToDate(value).getTime() / 1000) : null);
      const payload = {
        title: form.title.trim(),
        slides: stored,
        ctaLabel: form.ctaLabel.trim(),
        ctaUrl: form.ctaUrl.trim(),
        slideSeconds: Number(form.slideSeconds),
        audience: form.audience,
        exams: form.exams,
        frequency: form.frequency,
        startsAt: epoch(form.startsAt),
        endsAt: epoch(form.endsAt),
        ...(publish === null ? {} : { active: publish }),
      };
      onSaved(ad ? await updateStoryAd(ad.id, payload) : await createStoryAd(payload));
    } catch (error) {
      const { message, fields } = apiError(error, 'The story ad could not be saved.');
      if (fields) setErrors(Object.fromEntries(Object.entries(fields).map(([key, value]) => [key.split('.')[0], Array.isArray(value) ? value[0] : value])));
      showToast('error', 'Not saved', message);
      setSaving(false);
    }
  };

  const slide = slides[current];
  const frequency = FREQUENCIES.find((item) => item.value === form.frequency);

  return (
    <div className="legacy-modal-backdrop active" onClick={() => !saving && onClose()}>
      <div className="legacy-modal-dialog legacy-large psa-dialog" role="dialog" aria-modal="true" aria-labelledby="psa-form-title" onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="psa-form-title"><Icon className="ti ti-announcement" /> {ad ? 'Edit Story Ad' : 'New Story Ad'}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose} disabled={saving}><Icon className="ti ti-close" /></button>
        </div>
        <form className="form-modal sp-modal-form" onSubmit={(event) => { event.preventDefault(); save(null); }} noValidate>
          <div className="legacy-modal-body">
            <div className="psa-composer">
              <div className="psa-stage">
                <PhonePreview slide={slide} count={slides.length} index={current} ctaLabel={form.ctaLabel.trim()} />
                <div className="psa-strip" role="list" aria-label="Slides">
                  {slides.map((item, index) => (
                    <button key={item.key} type="button" role="listitem" className={`psa-thumb ${index === current ? 'is-on' : ''}`} aria-label={`Slide ${index + 1}`} aria-pressed={index === current} onClick={() => setCurrent(index)}>
                      <img src={item.src} alt="" />
                    </button>
                  ))}
                  {slides.length < MAX_SLIDES ? (
                    <button type="button" className="psa-thumb psa-add" aria-label="Add a slide" onClick={() => inputRef.current?.click()}><Icon className="ti ti-plus" /></button>
                  ) : null}
                </div>
                <input ref={inputRef} type="file" accept={IMAGE_ACCEPT} multiple className="sp-file-input" onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }} />
                {errors.slides ? <span className="sp-field-error">{errors.slides}</span> : <span className="sp-field-hint">Tall images work best: 1080 × 1920 (9:16), JPEG, PNG or WebP, up to 5 MB. Up to {MAX_SLIDES} slides.</span>}
              </div>

              <div className="sp-fields">
                <div className="sp-field">
                  <label htmlFor="psa-title">Name</label>
                  <input id="psa-title" value={form.title} maxLength={MAX_TITLE_LENGTH} placeholder="e.g. IAT crash course, January" onChange={(event) => setField('title', event.target.value)} />
                  {errors.title ? <span className="sp-field-error">{errors.title}</span> : <span className="sp-field-hint">Only for this page. Students do not see it.</span>}
                </div>

                {slide ? (
                  <fieldset className="psa-slide-fields">
                    <legend>
                      Slide {current + 1} of {slides.length}
                      <span className="psa-slide-actions">
                        <button type="button" aria-label="Move this slide earlier" disabled={current === 0} onClick={() => moveSlide(current, -1)}><Icon className="ti ti-arrow-left" /></button>
                        <button type="button" aria-label="Move this slide later" disabled={current === slides.length - 1} onClick={() => moveSlide(current, 1)}><Icon className="ti ti-arrow-right" /></button>
                        <button type="button" aria-label="Remove this slide" onClick={() => removeSlide(current)}><Icon className="ti ti-trash" /></button>
                      </span>
                    </legend>
                    <div className="sp-field">
                      <label htmlFor="psa-headline">Headline over the image (optional)</label>
                      <input id="psa-headline" value={slide.headline} maxLength={MAX_HEADLINE_LENGTH} onChange={(event) => setSlideField('headline', event.target.value)} />
                    </div>
                    <div className="sp-field">
                      <label htmlFor="psa-body">Line under the headline (optional)</label>
                      <input id="psa-body" value={slide.body} maxLength={MAX_BODY_LENGTH} onChange={(event) => setSlideField('body', event.target.value)} />
                      <span className="sp-field-hint">Leave both empty when the image already carries its words.</span>
                    </div>
                  </fieldset>
                ) : null}

                <div className="sp-field-row">
                  <div className="sp-field">
                    <label htmlFor="psa-cta-label">Button</label>
                    <input id="psa-cta-label" value={form.ctaLabel} maxLength={MAX_CTA_LABEL_LENGTH} onChange={(event) => setField('ctaLabel', event.target.value)} />
                    {errors.ctaLabel ? <span className="sp-field-error">{errors.ctaLabel}</span> : null}
                  </div>
                  <div className="sp-field">
                    <label htmlFor="psa-seconds">Seconds per slide</label>
                    <input id="psa-seconds" type="number" min={3} max={15} value={form.slideSeconds} onChange={(event) => setField('slideSeconds', Math.min(15, Math.max(3, Number(event.target.value) || 10)))} />
                  </div>
                </div>

                <div className="sp-field">
                  <label htmlFor="psa-cta-url">Button opens</label>
                  <input id="psa-cta-url" type="url" inputMode="url" placeholder="https://crisprlearning.com/courses" value={form.ctaUrl} maxLength={2048} onChange={(event) => setField('ctaUrl', event.target.value)} />
                  {errors.ctaUrl
                    ? <span className="sp-field-error">{errors.ctaUrl}</span>
                    : <span className="sp-field-hint">Opens in the phone's browser. utm_source=pyq_app is added so registrations can be traced to this ad.</span>}
                </div>

                <div className="sp-field">
                  <span className="sp-field-label">Show to</span>
                  <div className="sp-audience-choice psa-three">
                    {AUDIENCES.map((item) => (
                      <button key={item.value} type="button" aria-pressed={form.audience === item.value} onClick={() => setField('audience', item.value)}>{item.label}</button>
                    ))}
                  </div>
                </div>

                {exams.length > 0 ? (
                  <div className="sp-field">
                    <span className="sp-field-label">Students preparing for</span>
                    <div className="psa-chips">
                      <button type="button" aria-pressed={form.exams.length === 0} onClick={() => setField('exams', [])}>Every exam</button>
                      {exams.map((exam) => (
                        <button key={exam.slug} type="button" aria-pressed={form.exams.includes(exam.slug)} onClick={() => toggleExam(exam.slug)}>{exam.name}</button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="sp-field">
                  <span className="sp-field-label">How often</span>
                  <div className="sp-audience-choice psa-three">
                    {FREQUENCIES.map((item) => (
                      <button key={item.value} type="button" aria-pressed={form.frequency === item.value} onClick={() => setField('frequency', item.value)}>{item.label}</button>
                    ))}
                  </div>
                  <span className="sp-field-hint">{frequency?.hint}</span>
                </div>

                <div className="sp-field-row">
                  <div className="sp-field">
                    <label htmlFor="psa-starts">Starts (optional)</label>
                    <DateInput id="psa-starts" type="datetime-local" value={form.startsAt} onChange={(event) => setField('startsAt', event.target.value)} />
                  </div>
                  <div className="sp-field">
                    <label htmlFor="psa-ends">Ends (optional)</label>
                    <DateInput id="psa-ends" type="datetime-local" value={form.endsAt} min={form.startsAt || undefined} onChange={(event) => setField('endsAt', event.target.value)} />
                    {errors.endsAt ? <span className="sp-field-error">{errors.endsAt}</span> : null}
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            {ad ? (
              <button type="submit" className="legacy-btn legacy-btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save Changes'}</button>
            ) : (
              <>
                <button type="button" className="legacy-btn legacy-btn-default" disabled={saving} onClick={() => save(false)}>Save As Draft</button>
                <button type="button" className="legacy-btn legacy-btn-primary" disabled={saving} onClick={() => save(true)}>{saving ? 'Saving…' : 'Publish To The App'}</button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

function LeadsModal({ ad, onClose }) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ rows: [], total: 0, lastPage: 1, loading: true, error: '' });

  useEffect(() => {
    const controller = new AbortController();
    setState((cur) => ({ ...cur, loading: true, error: '' }));
    listStoryAdLeads(ad.id, { page, perPage: LEADS_PER_PAGE }, { signal: controller.signal })
      .then((result) => setState({ ...result, loading: false, error: '' }))
      .catch((error) => {
        if (controller.signal.aborted) return;
        setState((cur) => ({ ...cur, loading: false, error: apiError(error, 'The students could not be loaded.').message }));
      });
    return () => controller.abort();
  }, [ad.id, page]);

  return (
    <div className="legacy-modal-backdrop active" onClick={onClose}>
      <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-labelledby="psa-leads-title" onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="psa-leads-title"><Icon className="ti ti-user" /> Students Who Tapped “{ad.title}”</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">
          <p className="psa-leads-note">Signed-in students who tapped the button, latest first. Taps by students who were not signed in are counted, but there is no number to show for them.</p>
          {state.error ? (
            <div className="sp-state" role="alert"><Icon className="ti ti-alert" /><h3>Could not load the students</h3><p>{state.error}</p></div>
          ) : state.loading && state.rows.length === 0 ? (
            <p className="psa-leads-note" role="status">Loading…</p>
          ) : state.rows.length === 0 ? (
            <div className="sp-state"><Icon className="ti ti-user" /><h3>No signed-in student has tapped it yet</h3></div>
          ) : (
            <div className="students-table-container">
              <table className="students-table">
                <thead><tr><th>Student</th><th>Mobile</th><th>Taps</th><th>First Tapped</th><th>Last Tapped</th></tr></thead>
                <tbody>
                  {state.rows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.name || <span className="psa-faint">No name given</span>}</td>
                      <td>
                        <a className="name-link" href={`tel:${row.mobile}`}>{mobileLabel(row.mobile)}</a>{' '}
                        <a className="psa-whatsapp" href={`https://wa.me/${String(row.mobile || '').replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                      </td>
                      <td>{number(row.clicks)}</td>
                      <td>{isoMoment(row.firstClickedAt)}</td>
                      <td>{isoMoment(row.lastClickedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="legacy-modal-footer">
          {state.lastPage > 1 ? (
            <span className="psa-pager">
              <button type="button" className="legacy-btn legacy-btn-default" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page} of {state.lastPage} · {number(state.total)} students</span>
              <button type="button" className="legacy-btn legacy-btn-default" disabled={page >= state.lastPage} onClick={() => setPage(page + 1)}>Next</button>
            </span>
          ) : null}
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function AdCard({ ad, examNames, canEdit, busy, onEdit, onToggle, onDelete, onLeads }) {
  const status = STATUS[ad.status] || STATUS.paused;
  const stats = ad.stats;
  const rate = stats && stats.views > 0 ? `${Math.round((stats.clicks / stats.views) * 100)}%` : '—';
  const audience = AUDIENCES.find((item) => item.value === ad.audience)?.label || ad.audience;
  const frequency = FREQUENCIES.find((item) => item.value === ad.frequency)?.label || ad.frequency;
  const exams = ad.exams?.length ? ad.exams.map((slug) => examNames[slug] || slug).join(', ') : 'Every exam';

  return (
    <article className="psa-card" data-testid={`psa-card-${ad.id}`}>
      <div className="psa-card-art">
        <img src={ad.slides[0]?.image} alt="" loading="lazy" />
        {ad.slides.length > 1 ? <span className="psa-count">{ad.slides.length} slides</span> : null}
      </div>
      <div className="psa-card-body">
        <div className="psa-card-head">
          <h3>{ad.title}</h3>
          <span className={`psa-status is-${ad.status}`} title={status.note}>{status.label}</span>
        </div>
        <dl className="psa-facts">
          <div><dt>Show to</dt><dd>{audience} · {exams}</dd></div>
          <div><dt>How often</dt><dd>{frequency} · {ad.slideSeconds}s a slide</dd></div>
          <div><dt>When</dt><dd>{scheduleLabel(ad)}</dd></div>
          <div><dt>Button</dt><dd>{ad.ctaLabel} → <a href={ad.ctaUrl} target="_blank" rel="noopener noreferrer">{ad.ctaUrl.replace(/^https:\/\//, '')}</a></dd></div>
        </dl>
        {stats ? (
          <dl className="psa-stats">
            <div><dt>Shown</dt><dd>{number(stats.views)}</dd></div>
            <div><dt>Taps</dt><dd>{number(stats.clicks)}</dd></div>
            <div><dt>Tap rate</dt><dd>{rate}</dd></div>
            <div><dt>Students</dt><dd>{number(stats.leads)}</dd></div>
          </dl>
        ) : <p className="psa-faint">The figures could not be read from the PYQ app's server.</p>}
        <div className="psa-card-actions">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => onLeads(ad)}><Icon className="ti ti-user" /> Students Who Tapped</button>
          {canEdit ? (
            <>
              {ad.status !== 'ended' ? (
                <button type="button" className={`legacy-btn ${ad.active ? 'legacy-btn-default' : 'legacy-btn-primary'}`} disabled={busy} onClick={() => onToggle(ad)}>
                  <Icon className={`ti ${ad.active ? 'ti-control-pause' : 'ti-control-play'}`} /> {ad.active ? 'Pause' : 'Publish'}
                </button>
              ) : null}
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => onEdit(ad)}><Icon className="ti ti-pencil" /> Edit</button>
              <button type="button" className="legacy-btn legacy-btn-default psa-danger" aria-label={`Delete ${ad.title}`} onClick={() => onDelete(ad)}><Icon className="ti ti-trash" /></button>
            </>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export default function PyqStoryAdsPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const canEdit = can(PERMS.LEADS_EDIT);
  const [ads, setAds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [exams, setExams] = useState([]);
  // null = closed, {} = a new ad, an ad = editing it.
  const [editing, setEditing] = useState(null);
  const [leadsOf, setLeadsOf] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      setAds(await listStoryAds());
    } catch (error) {
      setLoadError(apiError(error, 'The story ads could not be loaded.').message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // The app's exams, to aim an ad at the students of one. Without them an ad still goes to every exam.
  useEffect(() => {
    let active = true;
    getPyqSummary().then((summary) => { if (active) setExams(summary?.exams || []); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const examNames = useMemo(() => Object.fromEntries(exams.map((exam) => [exam.slug, exam.name])), [exams]);

  const handleSaved = (saved) => {
    setEditing(null);
    showToast('success', 'Story ad saved', saved.status === 'live' ? 'It shows in the app within a minute.' : saved.status === 'scheduled' ? 'It will show in the app from its start.' : 'It is not showing in the app yet. Publish it when it is ready.');
    load();
  };

  const handleToggle = async (ad) => {
    if (!ad.active && !(await confirmDialog({
      title: 'Publish To The App',
      message: `“${ad.title}” will pop up for students when they open the PYQ app.`,
      confirmLabel: 'Publish',
    }))) return;
    setBusyId(ad.id);
    try {
      const saved = await setStoryAdActive(ad.id, !ad.active);
      setAds((cur) => cur.map((item) => (item.id === ad.id ? { ...item, ...saved } : item)));
      showToast('success', saved.active ? 'Published' : 'Paused', saved.active ? 'It shows in the app within a minute.' : 'It stops showing in the app within a minute.');
    } catch (error) {
      showToast('error', 'Not changed', apiError(error, 'The story ad could not be changed.').message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (ad) => {
    if (!(await confirmDialog({ title: 'Delete Story Ad', message: `“${ad.title}” will stop showing in the app and leave this page.`, confirmLabel: 'Delete', danger: true }))) return;
    try {
      await deleteStoryAd(ad.id);
      setAds((cur) => cur.filter((item) => item.id !== ad.id));
      showToast('success', 'Story ad deleted', 'It no longer shows in the app.');
    } catch (error) {
      showToast('error', 'Not deleted', apiError(error, 'The story ad could not be deleted.').message);
    }
  };

  return (
    <section className="quiz-listing-page data-table-page psa-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-announcement" /></span>
          <div>
            <h2>PYQ Story Ads</h2>
            <p>Full-screen story popups shown when the Crispr PYQ app is opened, with a button to a course or registration page. Nothing shows until an ad is published here.</p>
          </div>
        </div>
        <Can permission={PERMS.LEADS_EDIT}>
          <button type="button" className="create-quiz-button" onClick={() => setEditing({})}><Icon className="ti ti-plus" /> New Story Ad</button>
        </Can>
      </div>

      {loading ? (
        <div className="psa-list" aria-busy="true"><div className="psa-card psa-skeleton" /><div className="psa-card psa-skeleton" /></div>
      ) : loadError ? (
        <div className="sp-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Could not load story ads</h3>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setLoading(true); load(); }}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : ads.length === 0 ? (
        <div className="sp-state">
          <Icon className="ti ti-announcement" />
          <h3>No story ads yet</h3>
          <p>{canEdit ? 'Create one to tell PYQ app students about a course, a batch or a registration that is open.' : 'Story ads will appear here once they are created.'}</p>
        </div>
      ) : (
        <div className="psa-list">
          {ads.map((ad) => (
            <AdCard key={ad.id} ad={ad} examNames={examNames} canEdit={canEdit} busy={busyId === ad.id} onEdit={setEditing} onToggle={handleToggle} onDelete={handleDelete} onLeads={setLeadsOf} />
          ))}
        </div>
      )}

      {editing ? (
        <AdFormModal key={editing.id || 'new'} ad={editing.id ? editing : null} exams={exams} onClose={() => setEditing(null)} onSaved={handleSaved} showToast={showToast} />
      ) : null}
      {leadsOf ? <LeadsModal ad={leadsOf} onClose={() => setLeadsOf(null)} /> : null}
    </section>
  );
}
