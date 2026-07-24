const AUTH_TOKEN_KEY = 'smart-meter-platform.auth.token';
const AUTH_USER_KEY = 'smart-meter-platform.auth.user';

export const authStorage = {
  getToken() {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  },

  setToken(token) {
    window.localStorage.setItem(AUTH_TOKEN_KEY, token);
  },

  clearToken() {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
  },

  getUser() {
    const raw = window.localStorage.getItem(AUTH_USER_KEY);
    if (!raw) return null;

    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  setUser(user) {
    window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
  },

  clearUser() {
    window.localStorage.removeItem(AUTH_USER_KEY);
  },

  clearAll() {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    window.localStorage.removeItem(AUTH_USER_KEY);
  },
};
