import { authStorage } from './authStorage';
import { apiClient } from './apiClient';

export async function register({ name, email, password }) {
  const response = await apiClient.post('/api/auth/register', { name, email, password });
  return response.data;
}

export async function login({ email, password }) {
  const response = await apiClient.post('/api/auth/login', { email, password });
  const { token, user } = response.data;

  authStorage.setToken(token);
  authStorage.setUser(user);

  return { token, user };
}

export async function logout() {
  try {
    await apiClient.post('/api/auth/logout');
  } finally {
    authStorage.clearAll();
  }
}

export async function getCurrentUser() {
  const token = authStorage.getToken();
  if (!token) {
    return null;
  }

  const response = await apiClient.get('/api/auth/me');
  const user = response.data.user;
  authStorage.setUser(user);
  return user;
}

export function getStoredAuthUser() {
  return authStorage.getUser();
}

export async function requestForgotPassword(email) {
  const response = await apiClient.post('/api/auth/forgot-password', { email });
  return response.data;
}

export async function resetPasswordWithToken({ token, newPassword }) {
  const response = await apiClient.post('/api/auth/reset-password', {
    token,
    password: newPassword,
  });
  return response.data;
}
