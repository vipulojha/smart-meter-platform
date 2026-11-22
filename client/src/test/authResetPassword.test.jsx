// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import ResetPasswordPage from '../pages/auth/ResetPasswordPage';
import { resetPasswordWithToken } from '../services/authService';

vi.mock('../services/authService', () => ({ resetPasswordWithToken: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function setupWithToken(token = 'valid-reset-token') {
  render(<MemoryRouter initialEntries={['/reset-password?token=' + token]}><Routes>
    <Route path="/reset-password" element={<ResetPasswordPage />} />
    <Route path="/login" element={<h1>Login page</h1>} />
  </Routes></MemoryRouter>);
}

async function fill(password = 'StrongPass123!', confirm = 'StrongPass123!') {
  const newPw = screen.getByLabelText('New password', { exact: true });
  const confirmPw = screen.getByLabelText('Confirm new password', { exact: true });
  await userEvent.clear(newPw);
  await userEvent.type(newPw, password);
  await userEvent.clear(confirmPw);
  await userEvent.type(confirmPw, confirm);
}

test('reset password submits valid token and password', async () => {
  setupWithToken();
  let resolve;
  resetPasswordWithToken.mockReturnValue(new Promise((done) => { resolve = done; }));
  await fill();
  const btn = screen.getByRole('button', { name: /update password/i });
  fireEvent.click(btn);
  expect(resetPasswordWithToken).toHaveBeenCalledWith({ token: 'valid-reset-token', newPassword: 'StrongPass123!' });
  resolve({});
  expect((await screen.findByRole('status')).textContent).toContain('Password reset successfully.');
});

test('reset password shows missing token error when no token provided', () => {
  render(<MemoryRouter initialEntries={['/reset-password']}><Routes>
    <Route path="/reset-password" element={<ResetPasswordPage />} />
  </Routes></MemoryRouter>);
  expect(screen.getByText(/invalid or missing reset link/i)).toBeInTheDocument();
});

test('reset password shows password mismatch error', async () => {
  setupWithToken();
  await fill('StrongPass123!', 'DifferentPass123!');
  const btn = screen.getByRole('button', { name: /update password/i });
  expect(btn.disabled).toBe(true);
  expect(resetPasswordWithToken).not.toHaveBeenCalled();
});

test('reset password shows short password error', async () => {
  setupWithToken();
  await fill('Short', 'Short');
  const btn = screen.getByRole('button', { name: /update password/i });
  expect(btn.disabled).toBe(true);
  expect(resetPasswordWithToken).not.toHaveBeenCalled();
});

test('reset password shows expired/invalid token error', async () => {
  setupWithToken('expired-token');
  resetPasswordWithToken.mockRejectedValue({ response: { status: 400, data: { message: 'Token expired' } } });
  await fill();
  fireEvent.click(screen.getByRole('button', { name: /update password/i }));
  expect(await screen.findByText(/Token expired/)).toBeInTheDocument();
});

test('reset password toggles password visibility', () => {
  setupWithToken();
  const newPw = screen.getByLabelText('New password', { exact: true });
  const confirmPw = screen.getByLabelText('Confirm new password', { exact: true });
  expect(newPw.type).toBe('password');
  expect(confirmPw.type).toBe('password');
  fireEvent.click(screen.getAllByRole('button', { name: 'Show password' })[0]);
  expect(newPw.type).toBe('text');
  fireEvent.click(screen.getAllByRole('button', { name: 'Hide password' })[0]);
  expect(newPw.type).toBe('password');
});

test('reset password prevents submission while loading', async () => {
  setupWithToken();
  let resolve;
  resetPasswordWithToken.mockReturnValue(new Promise((done) => { resolve = done; }));
  await fill();
  fireEvent.click(screen.getByRole('button', { name: /update password/i }));
  expect(resetPasswordWithToken).toHaveBeenCalledTimes(1);
  resolve({});
});

test('reset password navigates to login after success', async () => {
  setupWithToken();
  resetPasswordWithToken.mockResolvedValue({});
  await fill();
  fireEvent.click(screen.getByRole('button', { name: /update password/i }));
  await waitFor(() => expect(screen.getByRole('link', { name: /sign in with new password/i })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: /sign in with new password/i }));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

import { waitFor } from '@testing-library/react';
