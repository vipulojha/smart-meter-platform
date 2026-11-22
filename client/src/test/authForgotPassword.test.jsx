// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import ForgotPasswordPage from '../pages/auth/ForgotPasswordPage';
import { requestForgotPassword } from '../services/authService';

vi.mock('../services/authService', () => ({ requestForgotPassword: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function setup() {
  render(<MemoryRouter initialEntries={['/forgot-password']}><Routes>
    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
  </Routes></MemoryRouter>);
}

function fill(email = 'owner@example.test') {
  fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: email } });
}

test('forgot password submits valid email and shows neutral confirmation', async () => {
  setup();
  let resolve;
  requestForgotPassword.mockReturnValue(new Promise((done) => { resolve = done; }));
  fill();
  const btn = screen.getByRole('button', { name: /send reset instructions/i });
  fireEvent.click(btn);
  expect(btn.disabled).toBe(true);
  expect(requestForgotPassword).toHaveBeenCalledWith('owner@example.test');
  resolve({});
  expect((await screen.findByRole('status')).textContent).toContain('Instructions dispatched.');
});

test('forgot password shows neutral confirmation that does not reveal account existence', async () => {
  setup();
  requestForgotPassword.mockResolvedValue({});
  fill('nonexistent@example.test');
  fireEvent.click(screen.getByRole('button', { name: /send reset instructions/i }));
  await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
  expect(screen.getByRole('status').textContent).toContain('If an account exists for this address');
});

test('forgot password submit button is disabled when email is empty', () => {
  setup();
  expect(screen.getByRole('button', { name: /send reset instructions/i })).toBeDisabled();
  expect(requestForgotPassword).not.toHaveBeenCalled();
});

test('forgot password shows empty-field error when email is cleared after filling', () => {
  setup();
  fill('owner@example.test');
  fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: '' } });
  expect(screen.getByRole('button', { name: /send reset instructions/i })).toBeDisabled();
  expect(requestForgotPassword).not.toHaveBeenCalled();
});

test('forgot password shows network error', async () => {
  setup();
  requestForgotPassword.mockRejectedValue(new Error('Network Error'));
  fill();
  fireEvent.click(screen.getByRole('button', { name: /send reset instructions/i }));
  expect(await screen.findByText(/unable to process password recovery/i)).toBeInTheDocument();
});

test('forgot password returns to sign in after confirmation', async () => {
  setup();
  requestForgotPassword.mockResolvedValue({});
  fill();
  fireEvent.click(screen.getByRole('button', { name: /send reset instructions/i }));
  await waitFor(() => expect(screen.getByRole('link', { name: /back to sign in/i })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: /back to sign in/i }));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
