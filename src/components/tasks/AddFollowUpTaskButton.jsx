import React, { useState } from 'react';
import Icon from '../Icon';
import TaskDrawer from './TaskDrawer';
import { Can } from '../../lib/userStore';
import { PERMS } from '../../lib/permissions';
import './tasks.css';

/**
 * "Add follow-up task": opens the task drawer with the link already made.
 *
 *   <AddFollowUpTaskButton entity={{ type: 'lead', id: lead.id, label: lead.name }} showToast={showToast} />
 *
 * `entity.type` is student, lead, order (with `source`) or ticket. Shown only
 * to people who hold a Tasks permission. `className` replaces the button's own
 * look so it can match the buttons beside it.
 */
export default function AddFollowUpTaskButton({ entity, title, className = 'legacy-btn legacy-btn-default tk-followup-btn', label = 'Add Follow-up Task', showToast, onCreated }) {
  const [open, setOpen] = useState(false);
  if (!entity?.id) return null;

  return (
    <Can anyOf={[PERMS.TASKS_VIEW, PERMS.TASKS_ASSIGN, PERMS.TASKS_MANAGE]}>
      <button type="button" className={className} onClick={() => setOpen(true)} data-testid="add-follow-up-task">
        <Icon className="ti ti-check-box" /> {label}
      </button>
      {open ? (
        <TaskDrawer
          preset={{ entity, title: title || `Follow up with ${entity.label || 'this person'}` }}
          showToast={showToast}
          onClose={() => setOpen(false)}
          onChanged={(what, task) => { if (what === 'created') onCreated?.(task); }}
        />
      ) : null}
    </Can>
  );
}
