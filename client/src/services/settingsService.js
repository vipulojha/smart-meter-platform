import { apiClient } from './apiClient';

export async function fetchNotificationPreferences() {
  const response = await apiClient.get('/api/settings/notifications');
  return response.data.data;
}

export async function updateNotificationPreferences(preferences) {
  const response = await apiClient.patch('/api/settings/notifications', preferences);
  return response.data.data;
}
