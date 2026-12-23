import React, { useState } from 'react';
import ActionMenu from '../ActionMenu';
import Icon from '../Icon';
import { confirmDialog } from '../DialogHost';
import { CategoryDrawer } from '../ExpensePanels';
import { apiError } from '../../lib/api';
import { deleteCategory } from '../../lib/expensesApi';
import { TabHeaderActions, actionLabel } from './shared';

// The expense categories. The list comes with the page's options, so a change
// here reloads them for every tab.
export default function CategoriesTab({ options, canManage, showToast, onOptionsChanged, headerSlot }) {
  const [editor, setEditor] = useState(null); // { category: row | null }
  const [busyId, setBusyId] = useState(0);

  async function remove(category) {
    const ok = await confirmDialog({ title: 'Delete this category?', message: `${category.name} is removed from the list. No expense uses it.`, confirmLabel: 'Delete Category', danger: true });
    if (!ok) return;
    setBusyId(category.id);
    try {
      await deleteCategory(category.id);
      showToast('success', 'Category Deleted', category.name);
    } catch (error) {
      showToast('error', 'Could Not Delete', apiError(error, 'Could not delete the category.').message);
    } finally {
      setBusyId(0);
      onOptionsChanged();
    }
  }

  function saved(category, created) {
    setEditor(null);
    showToast('success', created ? 'Category Added' : 'Category Saved', category?.name || '');
    onOptionsChanged();
  }

  return (
    <>
      <TabHeaderActions slot={headerSlot} actions={[
        canManage && { key: 'add', icon: 'ti-plus', label: actionLabel('Add Category', 'categories-add'), onSelect: () => setEditor({ category: null }) },
      ]} />

      <p className="exp-lede">What an expense can be filed under. A category in use cannot be deleted: switch it off and it is no longer offered for new expenses.</p>

      <div className="students-table-container">
        <table className="students-table crp-table exp-table" data-testid="categories-table">
          <thead>
            <tr>
              <th>Category</th>
              <th className="crp-num">Expenses</th>
              <th>Status</th>
              <th className="actions-column" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {options.categories.map((category) => (
              <tr key={category.id} data-testid={`category-row-${category.id}`}>
                <td>
                  <span className="profile-name">{category.name}</span>
                  {category.isSystem ? <span className="rf-mine exp-tag"><Icon className="ti ti-lock" /> Built in</span> : null}
                </td>
                <td className="crp-num">{category.expenses}</td>
                <td><span className={`rf-pill ${category.active ? 'is-refunded' : 'is-revoked'}`}>{category.active ? 'Active' : 'Switched off'}</span></td>
                <td className="actions-column">
                  <ActionMenu label={`Actions for ${category.name}`} busy={busyId === category.id} empty={<span className="rf-readonly">{category.isSystem ? 'Cannot be changed' : 'View only'}</span>} items={[
                    canManage && !category.isSystem && { icon: 'ti-pencil', label: 'Edit', onClick: () => setEditor({ category }) },
                    canManage && !category.isSystem && category.expenses === 0 && { icon: 'ti-trash', label: 'Delete', danger: true, onClick: () => remove(category) },
                  ]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editor ? <CategoryDrawer key={editor.category?.id || 'new'} category={editor.category} onClose={() => setEditor(null)} onSaved={saved} /> : null}
    </>
  );
}
