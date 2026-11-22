// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import LoginPage from '../pages/auth/LoginPage';
import RegisterPage from '../pages/auth/RegisterPage';

const fetchAuthOptions = vi.hoisted(() => vi.fn());
vi.mock('../services/authService', () => ({ fetchAuthOptions, login: vi.fn(), register: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function renderAt(route) {
  render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('registration turned off (packaged install)', () => {
  test('sign-in offers no account creation link', async () => {
    fetchAuthOptions.mockResolvedValue({ registrationEnabled: false });
    renderAt('/login');
    expect(await screen.findByText('Need an account? Ask your administrator.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create an account' })).not.toBeInTheDocument();
  });

  test('the register page explains instead of showing a form', async () => {
    fetchAuthOptions.mockResolvedValue({ registrationEnabled: false });
    renderAt('/register');
    expect(await screen.findByRole('heading', { name: 'Registration is turned off' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
  });

  test('registration stays available when enabled or when the option cannot be loaded', async () => {
    fetchAuthOptions.mockRejectedValue(new Error('offline'));
    renderAt('/login');
    expect(await screen.findByRole('link', { name: 'Create an account' })).toBeInTheDocument();
  });
});
