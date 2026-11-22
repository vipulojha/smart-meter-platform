// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import NotificationsPage from '../pages/NotificationsPage';
import {
  NOTIFICATION_POLL_INTERVAL_MS,
  refreshUnreadCount,
  useNotificationCount,
} from '../hooks/useNotificationCount';

const mocks = vi.hoisted(() => ({
  fetchNotifications: vi.fn(),
  fetchUnreadNotificationCount: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}));

vi.mock('../services/notificationService', () => mocks);

const unread = (id) => ({
  id,
  title: `Notice ${id}`,
  message: 'Synthetic notice',
  severity: 'INFO',
  status: 'UNREAD',
  type: 'SYSTEM',
  createdAt: '2026-01-01T00:00:00.000Z',
});

/** Stands in for the top bar badge: another consumer of the shared count. */
function CountProbe() {
  const { unreadCount } = useNotificationCount();
  return <output aria-label="badge count">{unreadCount}</output>;
}

function renderPageWithBadge() {
  return render(
    <>
      <CountProbe />
      <NotificationsPage />
    </>,
  );
}

beforeEach(() => {
  mocks.fetchNotifications.mockResolvedValue([unread('n1'), unread('n2')]);
  mocks.fetchUnreadNotificationCount.mockResolvedValue(2);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('shared notification unread count', () => {
  test('marking one notification read updates the page and the badge immediately, once', async () => {
    mocks.markNotificationRead.mockResolvedValue({ ...unread('n1'), status: 'READ' });
    renderPageWithBadge();
    expect(await screen.findByText('2 unread', { exact: false })).toBeInTheDocument();
    expect(screen.getByLabelText('badge count')).toHaveTextContent('2');

    await userEvent.click(screen.getAllByRole('button', { name: 'Mark read' })[0]);

    await waitFor(() => expect(screen.getByLabelText('badge count')).toHaveTextContent('1'));
    expect(screen.getByText('1 unread', { exact: false })).toBeInTheDocument();
  });

  test('mark all read sets every consumer to zero', async () => {
    mocks.markAllNotificationsRead.mockResolvedValue({ modifiedCount: 2 });
    renderPageWithBadge();
    await screen.findByText('2 unread', { exact: false });

    await userEvent.click(screen.getByRole('button', { name: 'Mark all read' }));

    await waitFor(() => expect(screen.getByLabelText('badge count')).toHaveTextContent('0'));
    expect(screen.getByText('0 unread', { exact: false })).toBeInTheDocument();
  });

  test('a failed mark-read request leaves the count unchanged', async () => {
    mocks.markNotificationRead.mockRejectedValue(new Error('network'));
    renderPageWithBadge();
    await screen.findByText('2 unread', { exact: false });

    await userEvent.click(screen.getAllByRole('button', { name: 'Mark read' })[0]);

    expect(await screen.findByText('Unable to mark notification as read.')).toBeInTheDocument();
    expect(screen.getByLabelText('badge count')).toHaveTextContent('2');
  });

  test('a failed refresh keeps the last known count instead of resetting to zero', async () => {
    render(<CountProbe />);
    await waitFor(() => expect(screen.getByLabelText('badge count')).toHaveTextContent('2'));

    mocks.fetchUnreadNotificationCount.mockRejectedValueOnce(new Error('offline'));
    await act(() => refreshUnreadCount());

    expect(screen.getByLabelText('badge count')).toHaveTextContent('2');
  });

  test('one poll serves every consumer and stops when the last one unmounts', async () => {
    vi.useFakeTimers();
    const view = render(
      <>
        <CountProbe />
        <CountProbe />
      </>,
    );
    await act(async () => {});
    expect(mocks.fetchUnreadNotificationCount).toHaveBeenCalledTimes(1);

    mocks.fetchUnreadNotificationCount.mockResolvedValue(5);
    await act(() => vi.advanceTimersByTimeAsync(NOTIFICATION_POLL_INTERVAL_MS));
    expect(mocks.fetchUnreadNotificationCount).toHaveBeenCalledTimes(2);
    screen.getAllByLabelText('badge count').forEach((badge) => expect(badge).toHaveTextContent('5'));

    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(NOTIFICATION_POLL_INTERVAL_MS * 3));
    expect(mocks.fetchUnreadNotificationCount).toHaveBeenCalledTimes(2);
  });
});
