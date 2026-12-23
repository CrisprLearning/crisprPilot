import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import { hasAny } from './permissions';
import { listThreads } from './supportApi';
import { getMyDay } from './tasksApi';
import { listRefunds } from './refundsApi';
import { listPayoutRequests } from './instructorPayoutsApi';
import { listScholarships } from './scholarshipsApi';
import { listLeaveRequests as listStaffLeave } from './staffApi';
import { getDeliverySummary, getOrderSummary } from './ordersApi';

// ─── Pending counts on the sidebar ──────────────────────────────────────────
// The pages where somebody is waiting on staff: each has one cheap call that
// answers how many items are waiting, shown as a red badge beside the page in
// the sidebar (and on its group while the group is folded).
//
// A page is counted only when the signed-in user can open it; `needs` adds the
// permissions without which the count would be refused. A call that fails
// leaves the last known count in place, and no badge when there was none.
//
// Counts are read on sign-in, every REFRESH_MS while the tab is in view, when
// the tab comes back into view, on moving to another page, and shortly after
// anything is saved, so a badge drops as soon as the work behind it is done.

const num = (value) => Math.max(0, Number(value) || 0);

export const NAV_COUNT_SOURCES = {
  '/support': {
    hint: 'awaiting a reply',
    load: async () => num((await listThreads({ pendingOnly: true, size: 1 })).meta?.total),
  },
  '/tasks': {
    hint: 'of your tasks overdue or due today',
    load: async (config) => {
      const counts = (await getMyDay(config))?.counts || {};
      return num(counts.overdue) + num(counts.today);
    },
  },
  '/orders': {
    hint: 'paid but needing attention',
    load: async (config) => num((await getOrderSummary({}, config))?.needsAttention),
  },
  '/delivery-orders': {
    hint: 'received and not yet packed',
    load: async (config) => num((await getDeliverySummary({}, config))?.received),
  },
  '/refunds': {
    hint: 'awaiting approval',
    load: async (config) => num((await listRefunds({ status: 'pending', perPage: 1 }, config)).counts?.pending),
  },
  '/payout-requests': {
    hint: 'awaiting approval',
    load: async (config) => num((await listPayoutRequests({ status: 'pending', perPage: 1 }, config)).counts?.pending),
  },
  '/scholarships': {
    hint: 'awaiting approval',
    load: async (config) => num((await listScholarships({ status: 'pending', perPage: 1 }, config)).counts?.pending),
  },
  '/staff-leave': {
    // Everyone opens the page for their own leave; only these see the queue.
    needs: ['staffLeave.view', 'staffLeave.manage', 'staffLeave.approve'],
    hint: 'leave requests awaiting a decision',
    load: async (config) => num((await listStaffLeave({ status: 'pending', perPage: 1 }, config)).counts?.pending),
  },
  '/leave-tracker': {
    hint: 'hostel leave requests awaiting a decision',
    load: async (config) => {
      const { data } = await api.get('/admin/residence/leaves', { ...config, params: { status: 'pending' } });
      return num(data?.data?.counts?.pending);
    },
  },
};

const REFRESH_MS = 90 * 1000;   // while the tab is in view
const MIN_GAP_MS = 10 * 1000;   // moving between pages does not refetch more often than this
const AFTER_SAVE_MS = 1500;     // a save settles before the counts are read again

let counts = {};                // { [path]: number }
let wanted = [];                // the paths to count for the signed-in user
let lastRun = 0;
let running = null;
let controller = null;
let saveTimer = null;
const listeners = new Set();

function publish(next) {
  const same = Object.keys(next).length === Object.keys(counts).length
    && Object.keys(next).every((path) => next[path] === counts[path]);
  if (same) return;
  counts = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Read every count again. `force` skips the gap kept between two reads. */
export function refreshNavCounts({ force = false } = {}) {
  if (!wanted.length || document.hidden) return Promise.resolve();
  if (running) return running;
  if (!force && Date.now() - lastRun < MIN_GAP_MS) return Promise.resolve();
  lastRun = Date.now();
  const paths = wanted;
  controller = new AbortController();
  const config = { signal: controller.signal };
  running = Promise.allSettled(paths.map((path) => NAV_COUNT_SOURCES[path].load(config)))
    .then((results) => {
      if (paths !== wanted) return; // the user changed while it ran
      const next = {};
      paths.forEach((path, index) => {
        const result = results[index];
        const value = result.status === 'fulfilled' ? result.value : counts[path];
        if (value > 0) next[path] = value;
      });
      publish(next);
    })
    .finally(() => { running = null; controller = null; });
  return running;
}

function setWanted(paths) {
  if (paths.join('|') === wanted.join('|')) return;
  controller?.abort();
  running = null;
  wanted = paths;
  publish(Object.fromEntries(Object.entries(counts).filter(([path]) => paths.includes(path))));
  refreshNavCounts({ force: true });
}

// Anything saved anywhere may have cleared (or added to) a queue.
api.interceptors.response.use((response) => {
  const method = String(response?.config?.method || 'get').toLowerCase();
  if (method !== 'get' && wanted.length) {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => refreshNavCounts({ force: true }), AFTER_SAVE_MS);
  }
  return response;
});

/**
 * The pending counts for the sidebar: { [path]: number }, holding only the
 * pages with something waiting. `screens` are the pages the user can open,
 * `permissions` their permission list, `pathname` the page on screen.
 */
export function useNavCounts(screens, permissions, pathname) {
  const paths = screens
    .map((screen) => screen.path)
    .filter((path) => {
      const source = NAV_COUNT_SOURCES[path];
      if (!source) return false;
      // With no permission list to go by (an older sign-in), the page opening is enough.
      if (!source.needs || !Array.isArray(permissions) || !permissions.length) return true;
      return hasAny(permissions, source.needs);
    });
  const key = paths.join('|');

  useEffect(() => {
    setWanted(key ? key.split('|') : []);
  }, [key]);

  // Stop counting when the layout goes away (sign-out).
  useEffect(() => () => setWanted([]), []);

  useEffect(() => {
    const timer = window.setInterval(() => refreshNavCounts(), REFRESH_MS);
    const onVisible = () => { if (!document.hidden) refreshNavCounts(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  useEffect(() => { refreshNavCounts(); }, [pathname]);

  return useSyncExternalStore(subscribe, () => counts);
}

/** "4", or "99+" past two digits. */
export function navCountLabel(count) {
  return count > 99 ? '99+' : String(count);
}
