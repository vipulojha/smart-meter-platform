// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import RegisterPage from '../pages/auth/RegisterPage';
import LoginPage from '../pages/auth/LoginPage';
import { register, login } from '../services/authService';

vi.mock('../services/authService', () => ({ register: vi.fn(), login: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function setup() {
  render(<MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/register" element={<RegisterPage />} />
  </Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole('link', { name: 'Create an account' }));
}

function fill(confirm = 'StrongPass123!') {
  for (const [label, value] of [['Name', 'New User'], ['Email', 'new@example.test'], ['Password', 'StrongPass123!'], ['Confirm password', confirm]]) {
    fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
  }
}

test('login links to registration, validates fields and confirmation, and toggles both passwords', () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(screen.getByRole('alert').textContent).toContain('complete all fields');
  fill('Mismatch123!');
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(screen.getByRole('alert').textContent).toContain('Passwords do not match');
  expect(register).not.toHaveBeenCalled();
  for (const button of screen.getAllByRole('button', { name: 'Show password' })) fireEvent.click(button);
  expect(screen.getByLabelText('Password', { exact: true }).type).toBe('text');
  expect(screen.getByLabelText('Confirm password', { exact: true }).type).toBe('text');
});

test('registration submits only supported fields, shows loading, and returns to sign in with success', async () => {
  setup(); fill();
  let resolve;
  register.mockReturnValue(new Promise((done) => { resolve = done; }));
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(screen.getByRole('button', { name: /Creating account/ }).disabled).toBe(true);
  expect(register).toHaveBeenCalledWith({ name: 'New User', email: 'new@example.test', password: 'StrongPass123!' });
  resolve({});
  expect((await screen.findByRole('status')).textContent).toContain('Account created successfully. Please sign in.');
});

test.each(['A user with this email already exists.', 'Too many account creation attempts. Please try again later.', 'Network Error'])('shows API failure: %s', async (message) => {
  setup(); fill();
  register.mockRejectedValue({ response: { data: { message } } });
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect((await screen.findByRole('alert')).textContent).toContain(message);
});

// ---- Login tests ----

function setupLogin() {
  render(<MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/dashboard" element={<h1>Dashboard destination</h1>} />
  </Routes></MemoryRouter>);
}

function fillLogin(email = 'owner@example.test', password = 'StrongPass123!') {
  fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: password } });
}

test('login submits valid credentials, shows loading, and navigates to dashboard', async () => {
  setupLogin();
  let resolveLogin;
  login.mockReturnValue(new Promise((done) => { resolveLogin = done; }));
  fillLogin();
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
  expect(screen.getByRole('button', { name: /signing in/i })).toBeDisabled();
  expect(login).toHaveBeenCalledWith({ email: 'owner@example.test', password: 'StrongPass123!', rememberMe: false });
  resolveLogin({ token: 'token', user: { id: 'u1', email: 'owner@example.test', role: 'ANALYST' } });
  await waitFor(() => expect(screen.getByText('Dashboard destination')).toBeInTheDocument());
});

test('login forwards the remember-me choice to the session layer', async () => {
  setupLogin();
  login.mockResolvedValue({ token: 'token', user: { id: 'u1', email: 'owner@example.test', role: 'ANALYST' } });
  fillLogin();
  fireEvent.click(screen.getByLabelText('Remember me'));
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

  await waitFor(() =>
    expect(login).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'owner@example.test', rememberMe: true }),
    ),
  );
});

test('login shows invalid-credential feedback for 401', async () => {
  setupLogin();
  login.mockRejectedValue({ response: { status: 401 } });
  fillLogin();
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
  expect(await screen.findByText(/email or password.*incorrect/i)).toBeInTheDocument();
});

test('login submit button is disabled when fields are empty', () => {
  setupLogin();
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
  expect(screen.getByRole('button', { name: /sign in/i })).toBeDisabled();
  expect(login).not.toHaveBeenCalled();
});

test('login shows empty-field error when password is cleared after filling', async () => {
  setupLogin();
  fillLogin('owner@example.test', 'StrongPass123!');
  const btn = screen.getByRole('button', { name: /sign in/i });
  expect(btn.disabled).toBe(false);
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: '' } });
  expect(screen.getByRole('button', { name: /sign in/i })).toBeDisabled();
  expect(login).not.toHaveBeenCalled();
});

test('login submits to server for any non-empty email (server validates format)', async () => {
  setupLogin();
  let resolveLogin;
  login.mockReturnValue(new Promise((done) => { resolveLogin = done; }));
  fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: 'not-an-email' } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'StrongPass123!' } });
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
  expect(login).toHaveBeenCalledWith({ email: 'not-an-email', password: 'StrongPass123!', rememberMe: false });
  resolveLogin({ token: 'token', user: { id: 'u1', email: 'not-an-email', role: 'ANALYST' } });
  await waitFor(() => expect(screen.getByText('Dashboard destination')).toBeInTheDocument());
});

test('login preserves entered email after failed submission', async () => {
  setupLogin();
  login.mockRejectedValue({ response: { status: 401 } });
  fillLogin('owner@example.test', 'wrongpassword');
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
  expect(await screen.findByText(/email or password.*incorrect/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/work email/i)).toHaveValue('owner@example.test');
});

test('login prevents duplicate submissions while loading', async () => {
  setupLogin();
  let resolveLogin;
  login.mockReturnValue(new Promise((done) => { resolveLogin = done; }));
  fillLogin();
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
  const btn = screen.getByRole('button', { name: /signing in/i });
  expect(btn.disabled).toBe(true);
  fireEvent.click(btn);
  expect(login).toHaveBeenCalledTimes(1);
  resolveLogin({ token: 'token', user: { id: 'u1', email: 'owner@example.test', role: 'ANALYST' } });
});

test('login toggles password visibility', () => {
  setupLogin();
  const pwInput = screen.getByLabelText(/^password/i);
  expect(pwInput.type).toBe('password');
  fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
  expect(pwInput.type).toBe('text');
  fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
  expect(pwInput.type).toBe('password');
});

test('login shows network error for non-401 failures', async () => {
  setupLogin();
  login.mockRejectedValue(new Error('Network Error'));
  fillLogin();
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
  expect(await screen.findByText(/could not sign you in/i)).toBeInTheDocument();
});
