import { apiClient } from './apiClient';

export async function fetchUsers() {
  const response = await apiClient.get('/api/users');
  return response.data?.data || [];
}

export async function createUser(payload) {
  const response = await apiClient.post('/api/users', payload);
  return response.data?.data;
}

export async function updateUser(userId, payload) {
  const response = await apiClient.patch(`/api/users/${userId}`, payload);
  return response.data?.data;
}

export async function resetUserPassword(userId, password) {
  const response = await apiClient.patch(`/api/users/${userId}/password`, { password });
  return response.data?.data;
}
