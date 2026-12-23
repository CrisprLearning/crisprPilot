import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  listTickets,
  findTicketByCode,
  getTicket,
  updateTicket,
  listTicketMessages,
  sendTicketMessage,
  createTicketNote,
  extractApiError,
  getApiErrorCode,
} from '../../lib/supportApi';
import { formatPhone } from '../../lib/phone';
import { TAGS, tagLabel, TICKET_STATUSES, statusLabel, isOpenStatus, sourceMeta, formatDateTime } from '../../lib/supportModel';
import { SEARCH_DEBOUNCE_MS } from '../../hooks/useDebouncedValue';
import ActionMenu from '../ActionMenu';
import Icon from '../Icon';
import NoMatches from '../NoMatches';
import SearchBar from '../SearchBar';
import Select from '../Select';
import useAutoRefresh from './useAutoRefresh';
import './support.css';

// The tickets of every source in one table. "Open" (Draft + In Progress) is
// the team's working view; a ticket opens in a side drawer where it is
// assigned, tagged, moved along, answered and annotated.

const PAGE_SIZE = 25;
// The list re-reads itself this often while the browser tab is visible.
const POLL_MS = 20000;

// The table's columns that sort the list (on the server, as it is paged).
// `first` is the direction a column starts in when picked.
const COLUMNS = [
  { key: 'ticketCode', label: 'Ticket ID', first: 'desc' },
  { key: 'customerName', label: 'User Name', first: 'asc' },
  { key: 'mobile', label: 'Mobile', first: 'asc' },
  { key: 'source', label: 'Source', first: 'asc' },
  { key: 'title', label: 'First Message', first: 'asc' },
  { key: 'assignee', label: 'Assigned To', first: 'asc' },
  { key: 'tag', label: 'Tag', first: 'asc' },
  { key: 'status', label: 'Status', first: 'asc' },
  { key: 'lastMessageAt', label: 'Last Message At', first: 'desc' },
];
const STATUS_VIEWS = [
  { value: 'OPEN', label: 'Open' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: '', label: 'All' },
];

export function SourceIcon({ source, withLabel = false }) {
  const meta = sourceMeta(source);
  return (
    <span className="sup-source">
      <span className={`chat-source-icon ${meta.className}`} title={`From ${meta.label}`} aria-label={`From ${meta.label}`}>
        <Icon className={`ti ${meta.icon}`} />
      </span>
      {withLabel ? <span>{meta.label}</span> : null}
    </span>
  );
}

// A ticket that was resolved and opened again reads "Re-opened" until it is next resolved.
export function StatusChip({ status, reopenedAt = null }) {
  return <span className={`ticket-status-chip status-${String(status).toLowerCase()}`}>{reopenedAt && status !== 'RESOLVED' ? 'Re-opened' : statusLabel(status)}</span>;
}

// The User Name column. The server's sort=customerName orders by this same
// fallback chain (SupportTicketService::SHOWN_NAME): keep the two in step.
const customerName = (ticket) => ticket.customerName || (ticket.anonymous ? 'Anonymous' : '') || ticket.createdBy?.name || 'Unknown';
// `mobile` is the WhatsApp id (code and number in one run); shown from its parts, "+91 9876543210".
const mobileOf = (ticket) => (ticket.mobile && ticket.mobile !== '0' ? formatPhone(ticket) : '');
const awaitsSupport = (ticket) => isOpenStatus(ticket.status) && ticket.lastSender === 'student';

export default function SupportTicketsTab({ associates, onOpenConversation, onTicketChanged }) {
  const [status, setStatus] = useState('OPEN');
  const [source, setSource] = useState('');
  const [tag, setTag] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  // Newest message first, as the "Last Message At" column reads.
  const [sort, setSort] = useState({ key: 'lastMessageAt', dir: 'desc' });
  const sortParam = `${sort.dir === 'desc' ? '-' : ''}${sort.key}`;

  const [tickets, setTickets] = useState([]);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openTicket, setOpenTicket] = useState(null);

  // ?ticket=<code> opens that ticket's drawer: a link from another screen.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedCode = searchParams.get('ticket') || '';
  const [linkError, setLinkError] = useState('');
  useEffect(() => {
    setLinkError('');
    if (!linkedCode) return undefined;
    let cancelled = false;
    findTicketByCode(linkedCode)
      .then((ticket) => {
        if (cancelled) return;
        if (ticket) setOpenTicket(ticket);
        else setLinkError(`Ticket ${linkedCode} was not found.`);
      })
      .catch((err) => { if (!cancelled) setLinkError(extractApiError(err, `Failed to open ticket ${linkedCode}.`)); });
    return () => { cancelled = true; };
  }, [linkedCode]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => { setPage(1); }, [status, source, tag, assigneeId, search, sortParam]);

  // Only the latest request is applied, whether a load or a quiet re-read.
  const requestRef = useRef(0);
  const query = { page, size: PAGE_SIZE, status, source, tag, assigneeId, search, sort: sortParam };

  useEffect(() => {
    const controller = new AbortController();
    const request = ++requestRef.current;
    setLoading(true);
    setError('');
    listTickets(query, { signal: controller.signal })
      .then(({ items, meta: next }) => { if (request === requestRef.current) { setTickets(items); setMeta(next); } })
      .catch((err) => { if (!controller.signal.aborted && request === requestRef.current) { setTickets([]); setError(extractApiError(err, 'Failed to load tickets.')); } })
      .finally(() => { if (!controller.signal.aborted && request === requestRef.current) setLoading(false); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, status, source, tag, assigneeId, search, sortParam, reloadKey]);

  // New tickets and new messages show up on their own: a quiet re-read while
  // the browser tab is visible, and at once when the window comes back.
  useAutoRefresh(() => {
    if (loading || error) return;
    const request = ++requestRef.current;
    listTickets(query)
      .then(({ items, meta: next }) => { if (request === requestRef.current) { setTickets(items); setMeta(next); } })
      .catch(() => { /* the next re-read tries again */ });
  }, POLL_MS);

  const reload = () => setReloadKey((key) => key + 1);

  const sortBy = (key) => setSort((current) => (current.key === key
    ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
    : { key, dir: COLUMNS.find((column) => column.key === key)?.first || 'asc' }));

  // The list rows carry customerName and lastSender, which a single ticket does not.
  const applyTicket = useCallback((next) => {
    setTickets((prev) => prev.map((row) => (row.id === next.id ? { ...row, ...next } : row)));
    setOpenTicket((prev) => (prev && prev.id === next.id ? { ...prev, ...next } : prev));
    onTicketChanged?.(next);
  }, [onTicketChanged]);

  const closeDrawer = () => {
    setOpenTicket(null);
    if (linkedCode) {
      setSearchParams((prev) => { const next = new URLSearchParams(prev); next.delete('ticket'); return next; }, { replace: true });
    }
    // A ticket that left this view (resolved, reassigned) drops out on the next load.
    reload();
  };

  const totalPages = Math.max(1, meta.totalPages || 1);
  const hasFilters = !!(source || tag || assigneeId);

  return (
    <div className="sup-tickets data-table-page">
      <div className="sup-toolbar">
        <div className="sup-seg" role="tablist" aria-label="Ticket status">
          {STATUS_VIEWS.map((view) => (
            <button key={view.label} type="button" role="tab" aria-selected={status === view.value} className={status === view.value ? 'active' : ''} onClick={() => setStatus(view.value)}>
              {view.label}
            </button>
          ))}
        </div>
      </div>

      <div className="filter-bar sup-filter-bar">
        <SearchBar value={searchInput} onChange={setSearchInput} placeholder="Search by ticket ID, name, mobile or message..." maxLength={80} aria-label="Search tickets" />
        <Select className="legacy-select" value={source} onChange={(event) => setSource(event.target.value)} aria-label="Source">
          <option value="">All Sources</option>
          <option value="APP">Mobile App</option>
          <option value="WHATSAPP">WhatsApp</option>
        </Select>
        <Select className="legacy-select" value={tag} onChange={(event) => setTag(event.target.value)} aria-label="Tag">
          <option value="">All Tags</option>
          {TAGS.map((value) => <option key={value} value={value}>{tagLabel(value)}</option>)}
        </Select>
        <Select className="legacy-select" value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} aria-label="Assigned to">
          <option value="">All Assignees</option>
          <option value="unassigned">Unassigned</option>
          {associates.map((associate) => <option key={associate.id} value={associate.id}>{associate.name}</option>)}
        </Select>
      </div>

      {linkError ? <div className="ticket-form-error" role="alert"><Icon className="ti ti-alert" /> {linkError}</div> : null}

      {error ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could not load tickets</h4>
          <p>{error}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : loading && tickets.length === 0 ? (
        <div className="empty-state"><Icon className="ti ti-ticket" /><h4>Loading tickets…</h4></div>
      ) : tickets.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-ticket" />
          <h4>{hasFilters || search ? 'No tickets match' : status === 'OPEN' ? 'No open tickets' : 'No tickets'}</h4>
          {hasFilters || search
            ? <NoMatches what="tickets" search={search} filtered={hasFilters} onClearSearch={() => setSearchInput('')} onClearFilters={() => { setSource(''); setTag(''); setAssigneeId(''); }} />
            : <p>{status === 'OPEN' ? 'Every ticket has been resolved.' : 'Nothing here yet.'}</p>}
        </div>
      ) : (
        <>
          <div className={`students-table-container ${loading ? 'co-table-refreshing' : ''}`}>
            <table className="students-table sup-table">
              <thead>
                <tr>
                  {COLUMNS.map((column) => {
                    const active = sort.key === column.key;
                    return (
                      <th key={column.key} className={`sortable ${active ? 'active' : ''}`} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                        <button type="button" onClick={() => sortBy(column.key)} title={`Sort by ${column.label}`}>
                          {column.label}
                          <Icon className={`sort-icon ti ${!active ? 'ti-arrows-vertical' : sort.dir === 'asc' ? 'ti-arrow-up' : 'ti-arrow-down'}`} />
                        </button>
                      </th>
                    );
                  })}
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {tickets.map((ticket) => (
                  <tr key={ticket.id} className="sup-row" onClick={() => setOpenTicket(ticket)}>
                    <td className="sup-code">{ticket.ticketCode}</td>
                    <td className="sup-name" title={customerName(ticket)}>{customerName(ticket)}</td>
                    <td className="sup-nowrap">{mobileOf(ticket) || '—'}</td>
                    <td><SourceIcon source={ticket.channel} /></td>
                    <td className="sup-preview">
                      <span title={ticket.title}>{ticket.title}</span>
                      {awaitsSupport(ticket) ? <span className="sup-badge sup-badge-await">Awaiting reply</span> : null}
                    </td>
                    <td>{ticket.assigneeId ? ticket.assigneeName : <span className="sup-muted">Unassigned</span>}</td>
                    <td>{ticket.tag && ticket.tag !== 'None' ? <span className="sup-tag">{tagLabel(ticket.tag)}</span> : <span className="sup-muted">—</span>}</td>
                    <td><StatusChip status={ticket.status} reopenedAt={ticket.reopenedAt} /></td>
                    <td className="sup-nowrap">{formatDateTime(ticket.lastMessageAt || ticket.updatedAt) || '—'}</td>
                    <td>
                      <ActionMenu label={`Actions for ticket ${ticket.ticketCode}`} items={[{ icon: 'ti-eye', label: 'Open Ticket', onClick: () => setOpenTicket(ticket) }]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pagination-container">
            <div className="pagination-info">
              Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, meta.total)} of {meta.total} ticket{meta.total === 1 ? '' : 's'}
            </div>
            {totalPages > 1 ? (
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={page === 1 || loading} onClick={() => setPage((current) => Math.max(1, current - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                <span className="pagination-info">Page {page} of {totalPages}</span>
                <button type="button" className="pagination-btn" disabled={page >= totalPages || loading} onClick={() => setPage((current) => Math.min(totalPages, current + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            ) : null}
          </div>
        </>
      )}

      {openTicket ? (
        <TicketDrawer
          ticket={openTicket}
          associates={associates}
          onClose={closeDrawer}
          onChanged={applyTicket}
          onOpenConversation={onOpenConversation}
        />
      ) : null}
    </div>
  );
}

// One ticket, in a side drawer: its details, the conversation of a ticket
// raised in the app, the team's internal follow-ups, and a box that either
// replies to the customer or adds an internal note. The note is the default,
// so nothing reaches the customer unless the agent chooses that.
function TicketDrawer({ ticket, associates, onClose, onChanged, onOpenConversation }) {
  const isApp = ticket.channel === 'APP';
  const resolved = ticket.status === 'RESOLVED';

  const [messages, setMessages] = useState([]);
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [updateError, setUpdateError] = useState('');

  const [mode, setMode] = useState('note'); // 'note' | 'customer'
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const threadEndRef = useRef(null);
  const ticketId = ticket.id;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    setMessages([]);
    setNotes([]);
    setDraft('');
    setSendError('');
    setUpdateError('');
    setMode('note');
    Promise.all([getTicket(ticketId), isApp ? listTicketMessages(ticketId) : Promise.resolve([])])
      .then(([fresh, thread]) => {
        if (cancelled) return;
        onChanged(fresh);
        setNotes(Array.isArray(fresh?.notes) ? fresh.notes : []);
        setMessages(thread);
      })
      .catch((err) => { if (!cancelled) setLoadError(extractApiError(err, 'Failed to load the ticket.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId, isApp]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: 'nearest' });
  }, [messages.length]);

  // Notes are closed on a resolved ticket, so the box falls back to a reply.
  const canNote = !resolved;
  const canReply = isApp;
  const activeMode = mode === 'note' && !canNote && canReply ? 'customer' : mode === 'customer' && !canReply ? 'note' : mode;

  const patch = async (changes) => {
    setUpdateError('');
    try {
      onChanged(await updateTicket(ticket.id, changes));
    } catch (err) {
      const code = getApiErrorCode(err);
      if (code === 'invalid_transition') setUpdateError('That status change is not allowed.');
      else if (code === 'ticket_already_open') setUpdateError('This student already has another open ticket, so this one cannot be re-opened.');
      else setUpdateError(extractApiError(err, 'Failed to update the ticket.'));
    }
  };

  const submit = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setSendError('');
    try {
      if (activeMode === 'customer') {
        const message = await sendTicketMessage(ticket.id, { text });
        setMessages((prev) => [...prev, message]);
        // The first reply moves a draft to In Progress on the server.
        onChanged({ ...(await getTicket(ticket.id)), lastSender: 'admin', lastMessageAt: message.createdAt });
        // Back to the safe default, so the next thing typed is not sent by habit.
        setMode('note');
      } else {
        const note = await createTicketNote(ticket.id, { text });
        setNotes((prev) => [...prev, note]);
        onChanged({ ...ticket, noteCount: (ticket.noteCount || 0) + 1 });
      }
      setDraft('');
    } catch (err) {
      if (getApiErrorCode(err) === 'ticket_resolved') setSendError('This ticket is resolved. Re-open it to add notes.');
      else setSendError(extractApiError(err, activeMode === 'customer' ? 'Failed to send the reply.' : 'Failed to add the note.'));
    } finally {
      setSending(false);
    }
  };

  const mobile = mobileOf(ticket);
  const composerOff = !canNote && !canReply;

  return (
    <div className="legacy-modal-backdrop active is-drawer drawer-wide sup-ticket-drawer" onClick={onClose}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={`Ticket ${ticket.ticketCode}`} onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3>
            <Icon className="ti ti-ticket" /> {ticket.ticketCode}
            <span style={{ marginLeft: 10 }}><StatusChip status={ticket.status} reopenedAt={ticket.reopenedAt} /></span>
          </h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>

        <div className="legacy-modal-body">
          <div className="sup-ticket-who">
            <SourceIcon source={ticket.channel} withLabel />
            <strong>{customerName(ticket)}</strong>
            {mobile ? <span>{mobile}</span> : null}
            {ticket.category ? <span>{ticket.category}</span> : null}
            <span>Raised {formatDateTime(ticket.createdAt)}</span>
            {resolved && ticket.resolvedAt ? <span>Resolved {formatDateTime(ticket.resolvedAt)}{ticket.resolvedBy?.name ? ` by ${ticket.resolvedBy.name}` : ''}</span> : null}
          </div>

          {loadError ? <div className="ticket-form-error"><Icon className="ti ti-alert" /> {loadError}</div> : null}
          {updateError ? <div className="ticket-form-error"><Icon className="ti ti-alert" /> {updateError}</div> : null}

          <div className="sup-ticket-fields">
            <label>
              <span className="ticket-form-label">Assign To</span>
              <Select className="legacy-select" aria-label="Assign to" value={ticket.assigneeId || ''} onChange={(event) => patch({ assigneeId: event.target.value ? Number(event.target.value) : null })}>
                <option value="">Unassigned</option>
                {associates.filter((associate) => associate.active !== false || associate.id === ticket.assigneeId).map((associate) => (
                  <option key={associate.id} value={associate.id}>{associate.name}</option>
                ))}
              </Select>
            </label>
            <label>
              <span className="ticket-form-label">Tag</span>
              <Select className="legacy-select" aria-label="Ticket tag" value={ticket.tag || 'None'} onChange={(event) => patch({ tag: event.target.value })}>
                {TAGS.map((value) => <option key={value} value={value}>{tagLabel(value)}</option>)}
              </Select>
            </label>
            <label>
              <span className="ticket-form-label">Status</span>
              <Select className="legacy-select" aria-label="Ticket status" value={ticket.status} onChange={(event) => patch({ status: event.target.value })}>
                {TICKET_STATUSES.map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
              </Select>
            </label>
          </div>

          <div className="ticket-original-issue">
            <div className="ticket-section-label">Issue</div>
            <div className="ticket-view-title">{ticket.title}</div>
            {ticket.description ? <div className="ticket-view-description">{ticket.description}</div> : null}
          </div>

          {isApp ? (
            <>
              <div className="ticket-section-label">Conversation ({messages.length})</div>
              <div className="sup-thread">
                {loading ? (
                  <div className="ticket-notes-empty">Loading…</div>
                ) : messages.length === 0 ? (
                  <div className="ticket-notes-empty">No messages yet.</div>
                ) : messages.map((message) => (
                  <div key={message.id} className={`sup-msg ${message.sender === 'admin' ? 'is-admin' : 'is-student'}`}>
                    <div className="sup-msg-bubble">
                      <div className="sup-msg-text">{message.text}</div>
                      {message.photos?.length ? (
                        <div className="sup-msg-photos">
                          {message.photos.map((url) => (
                            <a key={url} href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="Attachment from the student" /></a>
                          ))}
                        </div>
                      ) : null}
                      <div className="sup-msg-meta">
                        {message.sender === 'admin' ? (message.senderName || 'Support') : customerName(ticket)} · {formatDateTime(message.createdAt)}
                      </div>
                    </div>
                  </div>
                ))}
                <div ref={threadEndRef} />
              </div>
              {isOpenStatus(ticket.status) && messages.length > 0 && messages[messages.length - 1].sender !== 'admin' ? (
                <p className="sup-hint"><Icon className="ti ti-info-alt" /> The student cannot send another message until support replies.</p>
              ) : null}
            </>
          ) : mobile ? (
            <button type="button" className="legacy-btn legacy-btn-default sup-open-conversation" onClick={() => onOpenConversation?.(ticket)}>
              <Icon className="ti ti-comments" /> Open WhatsApp Conversation
            </button>
          ) : null}

          <div className="ticket-section-label">
            Internal Follow-ups ({notes.length}) <span className="sup-internal-flag">Not visible to the customer</span>
          </div>
          <div className="ticket-notes-list">
            {loading ? (
              <div className="ticket-notes-empty">Loading…</div>
            ) : notes.length === 0 ? (
              <div className="ticket-notes-empty">No follow-ups yet.</div>
            ) : [...notes].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).map((note) => (
              <div key={note.id} className="ticket-note-item">
                <div className="ticket-note-meta">
                  <strong>{note.author?.name || 'Support'}</strong>
                  <span>{formatDateTime(note.createdAt)}</span>
                </div>
                <div className="ticket-note-text">{note.text}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="legacy-modal-footer sup-composer">
          {composerOff ? (
            <p className="sup-hint"><Icon className="ti ti-info-alt" /> This ticket is resolved. Re-open it to add follow-ups{mobile ? ', or reply from the WhatsApp conversation' : ''}.</p>
          ) : (
            <>
              <div className="sup-composer-mode" role="radiogroup" aria-label="Who sees this">
                <button type="button" role="radio" aria-checked={activeMode === 'note'} className={activeMode === 'note' ? 'active' : ''} disabled={!canNote} title={canNote ? '' : 'Re-open the ticket to add notes'} onClick={() => setMode('note')}>
                  <Icon className="ti ti-lock" /> Internal Note Only
                </button>
                <button type="button" role="radio" aria-checked={activeMode === 'customer'} className={`is-customer ${activeMode === 'customer' ? 'active' : ''}`} disabled={!canReply} title={canReply ? '' : 'Reply to a WhatsApp ticket from its conversation'} onClick={() => setMode('customer')}>
                  <Icon className="ti ti-location-arrow" /> Send to Customer
                </button>
              </div>
              {sendError ? <div className="ticket-form-error" style={{ margin: 0 }}><Icon className="ti ti-alert" /> {sendError}</div> : null}
              <div className="sup-composer-row">
                <textarea
                  className={`legacy-input sup-composer-input ${activeMode === 'customer' ? 'is-customer' : ''}`}
                  rows={2}
                  maxLength={activeMode === 'customer' ? 2000 : 4000}
                  placeholder={activeMode === 'customer' ? 'Reply to the student. They will see this in the app.' : 'Add an internal follow-up. Only the team sees this.'}
                  value={draft}
                  onChange={(event) => { setDraft(event.target.value); setSendError(''); }}
                  onKeyDown={(event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit(); }}
                />
                <button type="button" className="btn-send" onClick={submit} disabled={!draft.trim() || sending}>
                  {sending ? 'Saving…' : activeMode === 'customer' ? 'Send to Customer' : 'Add Internal Note'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
