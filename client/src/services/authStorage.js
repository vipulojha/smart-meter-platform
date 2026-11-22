const AUTH_TOKEN_KEY = 'smart-meter-platform.auth.token';
const AUTH_USER_KEY = 'smart-meter-platform.auth.user';

function persistentStore() {
  return window.localStorage;
}

function sessionStore() {
  return window.sessionStorage;
}

function readFromStores(key) {
  return persistentStore().getItem(key) ?? sessionStore().getItem(key);
}

function writeToStores(key, value, persistent) {
  const target = persistent ? persistentStore() : sessionStore();
  const other = persistent ? sessionStore() : persistentStore();
  other.removeItem(key);
  target.setItem(key, value);
}

function removeFromStores(key) {
  persistentStore().removeItem(key);
  sessionStore().removeItem(key);
}

export const authStorage = {
  getToken() {
    return readFromStores(AUTH_TOKEN_KEY);
  },

  setToken(token, { persistent = true } = {}) {
    writeToStores(AUTH_TOKEN_KEY, token, persistent);
  },

  clearToken() {
    removeFromStores(AUTH_TOKEN_KEY);
  },

  /** True when the current token was stored by a "remember me" session. */
  isPersistentSession() {
    return persistentStore().getItem(AUTH_TOKEN_KEY) !== null;
  },

  getUser() {
    const raw = readFromStores(AUTH_USER_KEY);
    if (!raw) return null;

    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  setUser(user, { persistent = true } = {}) {
    writeToStores(AUTH_USER_KEY, JSON.stringify(user), persistent);
  },

  clearUser() {
    removeFromStores(AUTH_USER_KEY);
  },

  clearAll() {
    removeFromStores(AUTH_TOKEN_KEY);
    removeFromStores(AUTH_USER_KEY);
  },
};
