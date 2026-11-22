// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { authStorage } from '../services/authStorage';

const TOKEN_KEY = 'smart-meter-platform.auth.token';
const USER_KEY = 'smart-meter-platform.auth.user';

describe('authStorage persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('stores the session in localStorage when "remember me" is selected', () => {
    authStorage.setToken('persistent-token', { persistent: true });
    authStorage.setUser({ id: 'SYN-1' }, { persistent: true });

    expect(authStorage.getToken()).toBe('persistent-token');
    expect(authStorage.getUser()).toEqual({ id: 'SYN-1' });
    expect(window.localStorage.getItem(TOKEN_KEY)).toBe('persistent-token');
    expect(window.localStorage.getItem(USER_KEY)).toContain('SYN-1');
    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(USER_KEY)).toBeNull();
    expect(authStorage.isPersistentSession()).toBe(true);
  });

  it('stores the session in sessionStorage when "remember me" is not selected', () => {
    authStorage.setToken('session-token', { persistent: false });
    authStorage.setUser({ id: 'SYN-2' }, { persistent: false });

    expect(authStorage.getToken()).toBe('session-token');
    expect(authStorage.getUser()).toEqual({ id: 'SYN-2' });
    expect(window.localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBe('session-token');
    expect(window.sessionStorage.getItem(USER_KEY)).toContain('SYN-2');
    expect(authStorage.isPersistentSession()).toBe(false);
  });

  it('moves the token when the persistence choice changes on a later sign-in', () => {
    authStorage.setToken('first-token', { persistent: true });
    authStorage.setToken('second-token', { persistent: false });

    expect(authStorage.getToken()).toBe('second-token');
    expect(window.localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBe('second-token');
  });

  it('clears both stores on logout', () => {
    authStorage.setToken('a', { persistent: true });
    authStorage.setUser({ id: 'SYN-3' }, { persistent: false });

    authStorage.clearAll();

    expect(authStorage.getToken()).toBeNull();
    expect(authStorage.getUser()).toBeNull();
    expect(window.localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(USER_KEY)).toBeNull();
  });

  it('defaults to a persistent session for callers that omit the option', () => {
    authStorage.setToken('default-token');

    expect(authStorage.getToken()).toBe('default-token');
    expect(window.localStorage.getItem(TOKEN_KEY)).toBe('default-token');
    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});
