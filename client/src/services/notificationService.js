import { apiClient } from './apiClient';

export async function fetchNotifications({ status, limit } = {}) {
  const response = await apiClient.get('/api/notifications', {
    params: {
      ...(status ? { status } : {}),
      ...(limit ? { limit } : {}),
    },
  });

  return response.data.data || [];
}

export async function fetchUnreadNotificationCount() {
  const response = await apiClient.get('/api/notifications/unread-count');
  return response.data.data?.count ?? 0;
}

export async function markNotificationRead(notificationId) {
  const response = await apiClient.patch(`/api/notifications/${notificationId}/read`);
  return response.data.data;
}

export async function markAllNotificationsRead() {
  const response = await apiClient.patch('/api/notifications/read-all');
  return response.data.data;
}
