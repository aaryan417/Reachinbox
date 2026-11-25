import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import LoginPage from '../../src/pages/LoginPage';
import { AuthContext, type AuthContextValue } from '../../src/context/authContextDef';

function renderLogin(
  initialEntry = '/login',
  authOverrides: Partial<AuthContextValue> = {},
) {
  const authValue: AuthContextValue = {
    user: null,
    isLoading: false,
    isAuthenticated: false,
    error: null,
    refreshUser: vi.fn(),
    logout: vi.fn(),
    clearError: vi.fn(),
    ...authOverrides,
  };

  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Target</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('LoginPage', () => {
  it('should render Figma Login heading, Login with Google button, and email form', () => {
    renderLogin();
    expect(screen.getByRole('heading', { name: 'Login', level: 1 })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Login with Google/i }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Email ID')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Login' })).toBeInTheDocument();
  });

  it('should show notice if email/password login is submitted', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByPlaceholderText('Email ID'), 'oliver@domain.io');
    await user.type(screen.getByPlaceholderText('Password'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Login' }));

    expect(screen.getByText(/Email\/password sign-in is disabled/i)).toBeInTheDocument();
  });

  it('should display OAuth error message from query parameters', () => {
    renderLogin('/login?error=access_denied');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Google sign-in was cancelled/i)).toBeInTheDocument();
  });

  it('should display invalid_state CSRF error message', () => {
    renderLogin('/login?error=invalid_state');
    expect(screen.getByText(/invalid OAuth state/i)).toBeInTheDocument();
  });

  it('should redirect authenticated users to /dashboard', () => {
    renderLogin('/login', {
      isAuthenticated: true,
      user: {
        id: 'u1',
        email: 'user@example.com',
        name: 'User',
        avatarUrl: null,
        createdAt: new Date().toISOString(),
      },
    });
    expect(screen.getByText('Dashboard Target')).toBeInTheDocument();
  });
});
