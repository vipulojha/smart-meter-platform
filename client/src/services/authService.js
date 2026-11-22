import { authStorage } from './authStorage';
import { apiClient } from './apiClient';

/** Public sign-in options; registration is off in packaged installs. */
export async function fetchAuthOptions() {
  const response = await apiClient.get('/api/auth/options');
  return response.data;
}

export async function register({ name, email, password }) {
  const response = await apiClient.post('/api/auth/register', { name, email, password });
  return response.data;
}

export async function login({ email, password, rememberMe = true }) {
  const response = await apiClient.post('/api/auth/login', { email, password });
  const { token, user } = response.data;

  // "Remember me" selects where the session lives: persistent localStorage
  // when checked, sessionStorage (cleared when the tab closes) when not.
  authStorage.setToken(token, { persistent: rememberMe });
  authStorage.setUser(user, { persistent: rememberMe });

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
  // Keep the cached profile in the same store as the token so a session-only
  // sign-in does not leave a persistent user record behind.
  authStorage.setUser(user, { persistent: authStorage.isPersistentSession() });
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
