import React, { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import { journeyChoices, journeyCodeForType, journeyYears } from '../lib/prepJourneys';
import { usePrepJourneys } from '../lib/usePrepJourneys';
import { apiError } from '../lib/api';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  CHANNEL_MODE_MANUAL,
  CHANNEL_MODE_PLACEHOLDER,
  IMAGE_ACCEPT,
  MAX_CONTENT_LENGTH,
  MAX_TARGET_URL_LENGTH,
  MAX_TITLE_LENGTH,
  POST_TYPE_GENERIC,
  POST_TYPE_JOURNEY,
  PREP_JOURNEYS,
  SHARE_POSTING,
  audienceLabel,
  createSocialPost,
  deleteSocialPost,
  formatPostAge,
  listSocialPostChannels,
  listSocialPosts,
  markSocialPostSharePosted,
  retrySocialPostShare,
  updateSocialPost,
  uploadSocialPostImage,
  validateImageFile,
} from '../lib/socialPostsApi';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import SearchBar from '../components/SearchBar';
import './SocialPostsPage.css';
import { useToast } from '../lib/toast';

const PAGE_SIZE = 10;
const SHARE_REFRESH_MS = 5000;
const YOUTUBE_STUDIO_URL = 'https://studio.youtube.com';
const LONG_CONTENT_LENGTH = 180;

// The audience filter: everyone, any journey, then each configured prep
// journey as "code:year". Without the configured list (a login that cannot
// read it) every exam is offered for this year and the next two.
function audienceOptions(master) {
  const configured = journeyChoices(master).map((j) => ({ value: `${journeyCodeForType(j.type)}:${j.year}`, label: j.label }));
  const journeys = configured.length
    ? configured
    : PREP_JOURNEYS.flatMap((j) => journeyYears(master).map((y) => ({ value: `${j.code}:${y}`, label: `${j.label} ${y}` })));
  return [
    { value: '', label: 'All Audiences' },
    { value: 'generic', label: 'Everyone' },
    { value: 'journey', label: 'Any Prep Journey' },
    ...journeys,
  ];
}

const EMPTY_FORM = {
  title: '', content: '', targetUrl: '', type: POST_TYPE_GENERIC, prepJourneyCode: '', prepJourneyYear: '',
};

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'C';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function KebabMenu({ children }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handler(event) {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div className="kebab-menu-container" ref={ref}>
      <button type="button" className="kebab-button" aria-label="Post actions" onClick={() => setOpen((v) => !v)}>
        <Icon className="ti ti-more-alt" />
      </button>
      {open && (
        <div className="kebab-dropdown active">
          {children({ close: () => setOpen(false) })}
        </div>
      )}
    </div>
  );
}

const SHARE_STATUS_LABELS = {
  pending: 'Posting…',
  processing: 'Posting…',
  published: 'Posted',
  failed: 'Failed',
  manual: 'To post manually',
  recorded: 'Not live yet',
};

function ShareRow({ share, canEdit, onRetry, onMarkPosted, onCopy }) {
  return (
    <li className="sp-share">
      <span className="sp-share-label">{share.label}</span>
      <span className={`sp-share-status ${share.status}`}>{SHARE_STATUS_LABELS[share.status] || share.status}</span>
      {share.externalUrl && share.status === 'published' && (
        <a className="sp-more" href={share.externalUrl} target="_blank" rel="noreferrer">View</a>
      )}
      {canEdit && share.status === 'failed' && (
        <button type="button" className="sp-more" onClick={() => onRetry(share)}>Retry</button>
      )}
      {canEdit && share.status === 'manual' && (
        <span className="sp-share-actions">
          <button type="button" className="sp-more" onClick={onCopy}>Copy text</button>
          <a className="sp-more" href={YOUTUBE_STUDIO_URL} target="_blank" rel="noreferrer">Open YouTube Studio</a>
          <button type="button" className="sp-more" onClick={() => onMarkPosted(share)}>Mark as posted</button>
        </span>
      )}
      {share.status === 'failed' && share.error && <p className="sp-share-error">{share.error}</p>}
    </li>
  );
}

function PostCard({ post, canEdit, onEdit, onDelete, onRetryShare, onMarkSharePosted, onCopyText }) {
  const [expanded, setExpanded] = useState(false);
  const isLong = post.content.length > LONG_CONTENT_LENGTH;
  const edited = post.lastUpdatedAt > post.createdAt;

  return (
    <article className="sp-post">
      <header className="sp-post-head">
        <span className="sp-avatar" aria-hidden="true">{initials(post.createdByName)}</span>
        <div className="sp-post-who">
          <div className="sp-post-author">{post.createdByName || 'Crispr'}</div>
          <div className="sp-post-meta">
            <span>{formatPostAge(post.createdAt)}{edited ? ' · Edited' : ''}</span>
            <span className={`sp-audience ${Number(post.type) === POST_TYPE_JOURNEY ? 'journey' : ''}`}>{audienceLabel(post)}</span>
          </div>
        </div>
        {canEdit && (
          <KebabMenu>
            {({ close }) => (
              <>
                <button type="button" className="kebab-dropdown-item" onClick={() => { close(); onEdit(post); }}>
                  <Icon className="ti ti-pencil" /><span>Edit</span>
                </button>
                <button type="button" className="kebab-dropdown-item" onClick={() => { close(); onDelete(post); }}>
                  <Icon className="ti ti-trash" /><span>Delete</span>
                </button>
              </>
            )}
          </KebabMenu>
        )}
      </header>
      {post.image && <img className="sp-post-image" src={post.image} alt={post.title} loading="lazy" />}
      <div className="sp-post-body">
        <h3 className="sp-post-title">{post.title}</h3>
        {post.content && (
          <>
            <p className={`sp-post-content ${isLong && !expanded ? 'clamped' : ''}`}>{post.content}</p>
            {isLong && (
              <button type="button" className="sp-more" onClick={() => setExpanded((v) => !v)}>
                {expanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </>
        )}
        {post.targetUrl && (
          <a className="sp-post-link" href={post.targetUrl} target="_blank" rel="noreferrer">
            {post.targetUrl}
          </a>
        )}
        {post.shares?.length > 0 && (
          <ul className="sp-shares">
            {post.shares.map((share) => (
              <ShareRow
                key={share.id}
                share={share}
                canEdit={canEdit}
                onRetry={onRetryShare}
                onMarkPosted={onMarkSharePosted}
                onCopy={() => onCopyText(post)}
              />
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

function isWebLink(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function validateForm(form) {
  const errors = {};
  if (!form.title.trim()) errors.title = 'Enter a title.';
  const targetUrl = form.targetUrl.trim();
  if (targetUrl && !isWebLink(targetUrl)) errors.targetUrl = 'Enter a full link starting with https://';
  if (form.type === POST_TYPE_JOURNEY) {
    if (!form.prepJourneyCode) errors.prepJourneyCode = 'Choose a prep journey.';
    if (!form.prepJourneyYear) errors.prepJourneyYear = 'Choose a year.';
  }
  return errors;
}

// Why this new post can't go to a channel, else null.
function channelBlock(channel, file) {
  if (!channel.available) return 'Not connected';
  if (channel.requiresImage && !file) return 'Needs an image';
  if (channel.requiresImage && file.type !== 'image/jpeg') return 'Needs a JPEG image';
  return null;
}

function channelNote(channel) {
  if (channel.mode === CHANNEL_MODE_MANUAL) return 'You post this yourself: YouTube does not let community posts be published from here.';
  if (channel.mode === CHANNEL_MODE_PLACEHOLDER) return 'Not connected yet. Nothing is published on this channel.';
  return null;
}

function PostFormModal({ post, onClose, onSaved, showToast }) {
  const [form, setForm] = useState(() => (post ? {
    title: post.title,
    content: post.content,
    targetUrl: post.targetUrl || '',
    type: Number(post.type),
    prepJourneyCode: post.prepJourneyCode ? String(post.prepJourneyCode) : '',
    prepJourneyYear: post.prepJourneyYear ? String(post.prepJourneyYear) : '',
  } : EMPTY_FORM));
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [imageRemoved, setImageRemoved] = useState(false);
  const [errors, setErrors] = useState({});
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [channels, setChannels] = useState([]);
  const [selectedChannels, setSelectedChannels] = useState([]);
  const inputRef = useRef(null);

  // A post goes out once, when it is published, so only a new post has these.
  useEffect(() => {
    if (post) return undefined;
    let active = true;
    listSocialPostChannels()
      .then((list) => { if (active) setChannels(list); })
      .catch(() => { if (active) setErrors((cur) => ({ ...cur, channels: 'The other channels could not be loaded.' })); });
    return () => { active = false; };
  }, [post]);

  const toggleChannel = (key) => {
    setSelectedChannels((cur) => (cur.includes(key) ? cur.filter((c) => c !== key) : [...cur, key]));
    setErrors((cur) => ({ ...cur, channels: undefined }));
  };

  const channelsToSend = channels
    .filter((c) => selectedChannels.includes(c.channel) && !channelBlock(c, file))
    .map((c) => c.channel);
  const goesPublic = channels.some((c) => channelsToSend.includes(c.channel) && c.mode !== CHANNEL_MODE_PLACEHOLDER);

  useEffect(() => {
    if (!file) { setPreviewUrl(null); return undefined; }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const savedImage = imageRemoved ? null : post?.image || null;
  const shownImage = previewUrl || savedImage;

  // The years of the configured prep journeys; a post saved for a year
  // since dropped from the list stays selectable.
  const prepJourneys = usePrepJourneys();
  const years = journeyYears(prepJourneys, [post?.prepJourneyYear]);

  const setField = (key, value) => {
    setForm((cur) => ({ ...cur, [key]: value }));
    setErrors((cur) => ({ ...cur, [key]: undefined }));
  };

  const pickFile = (picked) => {
    if (!picked) return;
    const problem = validateImageFile(picked);
    if (problem) {
      setErrors((cur) => ({ ...cur, image: problem }));
      return;
    }
    setFile(picked);
    setImageRemoved(false);
    setErrors((cur) => ({ ...cur, image: undefined }));
  };

  const removeImage = () => {
    setFile(null);
    setImageRemoved(true);
    setErrors((cur) => ({ ...cur, image: undefined }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const found = validateForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      // Uploaded only now, so a cancelled form leaves nothing behind on Bunny.
      const image = file ? await uploadSocialPostImage(file) : savedImage;
      const isJourney = form.type === POST_TYPE_JOURNEY;
      const payload = {
        title: form.title.trim(),
        image,
        content: form.content.trim(),
        targetUrl: form.targetUrl.trim() || null,
        type: form.type,
        prepJourneyCode: isJourney ? Number(form.prepJourneyCode) : null,
        prepJourneyYear: isJourney ? Number(form.prepJourneyYear) : null,
        ...(post ? {} : { channels: channelsToSend }),
      };
      const saved = post ? await updateSocialPost(post.id, payload) : await createSocialPost(payload);
      onSaved(saved, Boolean(post));
    } catch (error) {
      const { message, fields } = apiError(error, 'The post could not be saved.');
      if (fields) {
        setErrors(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])));
      }
      showToast('error', 'Not saved', message);
      setSaving(false);
    }
  };

  return (
    <div className="legacy-modal-backdrop active" onClick={() => !saving && onClose()}>
      <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-labelledby="sp-form-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="sp-form-title"><Icon className="ti ti-gallery" /> {post ? 'Edit Post' : 'New Post'}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose} disabled={saving}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <form className="form-modal sp-modal-form" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            <div className="sp-composer">
              <div>
                <button
                  type="button"
                  className={`sp-dropzone ${shownImage ? 'has-image' : ''} ${dragging ? 'dragging' : ''} ${errors.image ? 'invalid' : ''}`}
                  onClick={() => inputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files?.[0]); }}
                >
                  {shownImage ? (
                    <>
                      <img src={shownImage} alt="Post preview" />
                      <span className="sp-dropzone-change">Change</span>
                    </>
                  ) : (
                    <>
                      <Icon className="ti ti-image" />
                      <span>Add an image (optional)</span>
                      <small>JPEG, PNG, WebP or GIF, up to 10 MB</small>
                    </>
                  )}
                </button>
                <input
                  ref={inputRef}
                  type="file"
                  accept={IMAGE_ACCEPT}
                  className="sp-file-input"
                  onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }}
                />
                {shownImage && <button type="button" className="sp-more" onClick={removeImage}>Remove image</button>}
                {errors.image && <span className="sp-field-error">{errors.image}</span>}
              </div>

              <div className="sp-fields">
                <div className="sp-field">
                  <label htmlFor="sp-title">Title</label>
                  <input
                    id="sp-title"
                    value={form.title}
                    maxLength={MAX_TITLE_LENGTH}
                    onChange={(e) => setField('title', e.target.value)}
                  />
                  {errors.title && <span className="sp-field-error">{errors.title}</span>}
                </div>

                <div className="sp-field">
                  <label htmlFor="sp-content">Content</label>
                  <textarea
                    id="sp-content"
                    value={form.content}
                    maxLength={MAX_CONTENT_LENGTH}
                    onChange={(e) => setField('content', e.target.value)}
                  />
                  <div className="sp-field-count">{form.content.length}/{MAX_CONTENT_LENGTH}</div>
                  {errors.content && <span className="sp-field-error">{errors.content}</span>}
                </div>

                <div className="sp-field">
                  <label htmlFor="sp-target-url">Target URL (optional)</label>
                  <input
                    id="sp-target-url"
                    type="url"
                    inputMode="url"
                    placeholder="https://"
                    value={form.targetUrl}
                    maxLength={MAX_TARGET_URL_LENGTH}
                    onChange={(e) => setField('targetUrl', e.target.value)}
                  />
                  {errors.targetUrl
                    ? <span className="sp-field-error">{errors.targetUrl}</span>
                    : <span className="sp-field-hint">Tapping the post in the app opens this link in a new window.</span>}
                </div>

                <div className="sp-field">
                  <span className="sp-field-label">Visible to</span>
                  <div className="sp-audience-choice">
                    <button type="button" aria-pressed={form.type === POST_TYPE_GENERIC} onClick={() => setField('type', POST_TYPE_GENERIC)}>
                      Everyone
                    </button>
                    <button type="button" aria-pressed={form.type === POST_TYPE_JOURNEY} onClick={() => setField('type', POST_TYPE_JOURNEY)}>
                      One prep journey
                    </button>
                  </div>
                </div>

                {form.type === POST_TYPE_JOURNEY && (
                  <div className="sp-field-row">
                    <div className="sp-field">
                      <span className="sp-field-label">Prep journey</span>
                      <FilterDropdown
                        label="Select"
                        value={form.prepJourneyCode}
                        options={PREP_JOURNEYS.map((j) => ({ value: String(j.code), label: j.label }))}
                        ariaLabel="Prep journey"
                        onChange={(value) => setField('prepJourneyCode', value)}
                      />
                      {errors.prepJourneyCode && <span className="sp-field-error">{errors.prepJourneyCode}</span>}
                    </div>
                    <div className="sp-field">
                      <span className="sp-field-label">Year</span>
                      <FilterDropdown
                        label="Select"
                        value={form.prepJourneyYear}
                        options={years.map((y) => ({ value: String(y), label: String(y) }))}
                        ariaLabel="Year"
                        onChange={(value) => setField('prepJourneyYear', value)}
                      />
                      {errors.prepJourneyYear && <span className="sp-field-error">{errors.prepJourneyYear}</span>}
                    </div>
                  </div>
                )}

                {!post && (channels.length > 0 || errors.channels) && (
                  <div className="sp-field">
                    <span className="sp-field-label">Also post to</span>
                    <div className="sp-channels">
                      {channels.map((channel) => {
                        const blocked = channelBlock(channel, file);
                        const note = blocked || channelNote(channel);
                        return (
                          <label key={channel.channel} className={`sp-channel ${blocked ? 'blocked' : ''}`}>
                            <input
                              type="checkbox"
                              checked={!blocked && selectedChannels.includes(channel.channel)}
                              disabled={Boolean(blocked)}
                              onChange={() => toggleChannel(channel.channel)}
                            />
                            <span>
                              {channel.label}
                              {note && <small>{note}</small>}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    {form.type === POST_TYPE_JOURNEY && goesPublic && (
                      <p className="sp-channel-warning">These channels are public, so everyone can see this post, not just this prep journey.</p>
                    )}
                    {errors.channels && <span className="sp-field-error">{errors.channels}</span>}
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
              <Icon className="ti ti-check" /> {saving ? 'Saving…' : (post ? 'Save Changes' : 'Publish Post')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function SocialPostsPage() {
  const prepJourneys = usePrepJourneys();
  const audienceFilterOptions = useMemo(() => audienceOptions(prepJourneys), [prepJourneys]);
  const showToast = useToast();
  const { can } = usePermission();
  const canEdit = can(PERMS.SOCIAL_POSTS_EDIT);

  const [posts, setPosts] = useState([]);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const [searchInput, setSearchInput] = useState('');
  const [searchKey, setSearchKey] = useState('');
  const [audience, setAudience] = useState('');

  // null = closed, {} = new post, a post = editing it.
  const [editing, setEditing] = useState(null);

  // Only the newest request may fill the list, so a slow response to an older
  // filter can't overwrite the current one.
  const requestRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchKey(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const filters = useCallback(() => {
    if (audience === 'generic') return { type: POST_TYPE_GENERIC };
    if (audience === 'journey') return { type: POST_TYPE_JOURNEY };
    if (audience) {
      const [prepJourneyCode, prepJourneyYear] = audience.split(':');
      return { type: POST_TYPE_JOURNEY, prepJourneyCode, prepJourneyYear };
    }
    return {};
  }, [audience]);

  const loadFirstPage = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setLoading(true);
    setLoadError(null);
    try {
      const { items, meta } = await listSocialPosts({ page: 1, size: PAGE_SIZE, searchKey, ...filters() });
      if (requestRef.current !== request) return;
      setPosts(items);
      setPage(1);
      setLastPage(meta.last_page || 1);
    } catch (error) {
      if (requestRef.current !== request) return;
      setLoadError(apiError(error, 'The posts could not be loaded.').message);
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [searchKey, filters]);

  useEffect(() => { loadFirstPage(); }, [loadFirstPage]);

  const loadMore = async () => {
    const request = requestRef.current;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const { items, meta } = await listSocialPosts({ page: next, size: PAGE_SIZE, searchKey, ...filters() });
      if (requestRef.current !== request) return;
      // A post published since page 1 shifts rows along; don't show one twice.
      setPosts((cur) => {
        const seen = new Set(cur.map((p) => p.id));
        return [...cur, ...items.filter((p) => !seen.has(p.id))];
      });
      setPage(next);
      setLastPage(meta.last_page || 1);
    } catch (error) {
      showToast('error', 'Could not load more', apiError(error).message);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleSaved = (saved, wasEdit) => {
    setEditing(null);
    showToast('success', wasEdit ? 'Post updated' : 'Post published', wasEdit ? 'Your changes are live in the app.' : 'It is now on the Explore page.');
    // Reload rather than patch: the post may no longer match the active filter.
    loadFirstPage();
  };

  // Facebook and Instagram post in the background: pick up their results.
  const posting = posts.some((post) => post.shares?.some((share) => SHARE_POSTING.includes(share.status)));
  useEffect(() => {
    if (!posting) return undefined;
    const timer = window.setTimeout(async () => {
      try {
        const { items } = await listSocialPosts({ page: 1, size: PAGE_SIZE, searchKey, ...filters() });
        const fresh = new Map(items.map((item) => [item.id, item.shares]));
        setPosts((cur) => cur.map((post) => (fresh.has(post.id) ? { ...post, shares: fresh.get(post.id) } : post)));
      } catch {
        // The next change to the list reloads it; a missed refresh does no harm.
      }
    }, SHARE_REFRESH_MS);
    return () => window.clearTimeout(timer);
  }, [posting, posts, searchKey, filters]);

  const replaceShare = (share) => {
    setPosts((cur) => cur.map((post) => ({
      ...post,
      shares: post.shares?.map((existing) => (existing.id === share.id ? share : existing)),
    })));
  };

  const handleRetryShare = async (share) => {
    const confirmed = await confirmDialog({
      title: `Retry ${share.label}`,
      message: `Check ${share.label} first: if the post is already there, retrying will post it twice.`,
      confirmLabel: 'Retry',
    });
    if (!confirmed) return;
    try {
      replaceShare(await retrySocialPostShare(share.id));
    } catch (error) {
      showToast('error', 'Not retried', apiError(error, 'The post could not be retried.').message);
    }
  };

  const handleMarkSharePosted = async (share) => {
    if (!(await confirmDialog({ title: 'Mark as Posted', message: 'Mark this share as posted? Use this when it was published by hand, outside Crispr Pilot.', confirmLabel: 'Mark as Posted', icon: 'ti-check' }))) return;
    try {
      replaceShare(await markSocialPostSharePosted(share.id));
    } catch (error) {
      showToast('error', 'Not updated', apiError(error, 'The post could not be updated.').message);
    }
  };

  const handleCopyText = async (post) => {
    try {
      await navigator.clipboard.writeText([post.title, post.content].filter(Boolean).join('\n\n'));
      showToast('success', 'Copied', 'The post text is ready to paste.');
    } catch {
      showToast('error', 'Not copied', 'Your browser blocked copying. Select the text from the post instead.');
    }
  };

  const handleDelete = async (post) => {
    const confirmed = await confirmDialog({
      title: 'Delete post',
      message: `"${post.title}" will disappear from the Explore page.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteSocialPost(post.id);
      setPosts((cur) => cur.filter((p) => p.id !== post.id));
      showToast('success', 'Post deleted', 'It is no longer visible in the app.');
    } catch (error) {
      showToast('error', 'Not deleted', apiError(error, 'The post could not be deleted.').message);
    }
  };

  const filtered = Boolean(searchKey || audience);

  return (
    <section className="quiz-listing-page data-table-page sp-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-gallery" /></span>
          <div>
            <h2>Social Posts</h2>
            <p>Posts published here appear on the Explore page of the mobile app.</p>
          </div>
        </div>
        <Can permission={PERMS.SOCIAL_POSTS_EDIT}>
          <button type="button" className="create-quiz-button" onClick={() => setEditing({})}>
            <Icon className="ti ti-plus" /> New Post
          </button>
        </Can>
      </div>

      <div className="filter-bar">
        <SearchBar value={searchInput} onChange={setSearchInput} placeholder="Search posts by title or content..." />
        <FilterDropdown
          label="All Audiences"
          value={audience}
          options={audienceFilterOptions}
          maxHeight="280px"
          ariaLabel="Filter by audience"
          onChange={setAudience}
        />
      </div>

      {loading ? (
        <div className="sp-feed" aria-busy="true">
          <div className="sp-post sp-skeleton" />
          <div className="sp-post sp-skeleton" />
        </div>
      ) : loadError ? (
        <div className="sp-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Could not load posts</h3>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={loadFirstPage}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : posts.length === 0 ? (
        <div className="sp-state">
          <Icon className="ti ti-gallery" />
          {filtered ? (
            <>
              <h3>No matching posts</h3>
              <p>Try a different search or audience.</p>
            </>
          ) : (
            <>
              <h3>No posts yet</h3>
              <p>{canEdit ? 'Publish the first post to show it on the Explore page.' : 'Published posts will appear here.'}</p>
            </>
          )}
        </div>
      ) : (
        <div className="sp-feed">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              canEdit={canEdit}
              onEdit={setEditing}
              onDelete={handleDelete}
              onRetryShare={handleRetryShare}
              onMarkSharePosted={handleMarkSharePosted}
              onCopyText={handleCopyText}
            />
          ))}
          {page < lastPage && (
            <div className="sp-load-more">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? 'Loading…' : 'Load More'}
              </button>
            </div>
          )}
        </div>
      )}

      {editing && (
        <PostFormModal
          key={editing.id || 'new'}
          post={editing.id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={handleSaved}
          showToast={showToast}
        />
      )}
    </section>
  );
}
