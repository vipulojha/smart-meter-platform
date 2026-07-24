import axios from 'axios';
import { authStorage } from './authStorage';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000',
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = authStorage.getToken();

  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

export async function login({ email, password }) {
  const response = await api.post('/api/auth/login', { email, password });
  const { token, user } = response.data;

  authStorage.setToken(token);
  authStorage.setUser(user);

  return { token, user };
}

export async function logout() {
  try {
    await api.post('/api/auth/logout');
  } finally {
    authStorage.clearAll();
  }
}

export async function getCurrentUser() {
  const token = authStorage.getToken();
  if (!token) {
    return null;
  }

  const response = await api.get('/api/auth/me');
  const user = response.data.user;
  authStorage.setUser(user);
  return user;
}

export function getStoredAuthUser() {
  return authStorage.getUser();
}
