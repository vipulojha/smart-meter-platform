// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import RegisterPage from '../pages/auth/RegisterPage';
import LoginPage from '../pages/auth/LoginPage';
import { register } from '../services/authService';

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
