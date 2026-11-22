import { useSyncExternalStore } from 'react';
import { fetchUnreadNotificationCount } from '../services/notificationService';

export const NOTIFICATION_POLL_INTERVAL_MS = 30000;

// One authoritative unread count for the whole app. Every component reads the
// same value, and a single poll runs while at least one component is mounted.
let currentCount = 0;
let pollTimer = null;
const listeners = new Set();

function publish(nextCount) {
  currentCount = Math.max(0, Number(nextCount) || 0);
  listeners.forEach((listener) => listener());
  return currentCount;
}

/** Reloads the count from the server. A failed request keeps the last known count. */
export async function refreshUnreadCount() {
  try {
    return publish(await fetchUnreadNotificationCount());
  } catch {
    return currentCount;
  }
}

function subscribe(listener) {
  listeners.add(listener);
  if (listeners.size === 1) {
    refreshUnreadCount();
    pollTimer = setInterval(refreshUnreadCount, NOTIFICATION_POLL_INTERVAL_MS);
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(pollTimer);
      pollTimer = null;
      // The next session (possibly another user) starts from the server value.
      currentCount = 0;
    }
  };
}

function getSnapshot() {
  return currentCount;
}

export function useNotificationCount() {
  const unreadCount = useSyncExternalStore(subscribe, getSnapshot);

  return {
    unreadCount,
    decrement: (delta = 1) => publish(currentCount - delta),
    setUnreadCount: publish,
    refresh: refreshUnreadCount,
  };
}
