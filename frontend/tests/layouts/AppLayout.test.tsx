import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AppLayout from '../../src/layouts/AppLayout';
import { AuthContext, type AuthContextValue } from '../../src/context/authContextDef';

function renderLayout(authOverrides: Partial<AuthContextValue> = {}) {
  const authValue: AuthContextValue = {
    user: null,
    isLoading: false,
    isAuthenticated: false,
    error: null,
    refreshUser: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    clearError: vi.fn(),
    ...authOverrides,
  };

  const utils = render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<div>Home Content</div>} />
          </Route>
          <Route path="/login" element={<div>Login Page</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );

  return { ...utils, authValue };
}

describe('AppLayout', () => {
  it('should show Sign in button when unauthenticated', () => {
    renderLayout({ isAuthenticated: false, user: null });
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('should display user name, email, avatar, and Logout button when authenticated', async () => {
    const user = userEvent.setup();
    const { authValue } = renderLayout({
      isAuthenticated: true,
      user: {
        id: 'u1',
        email: 'jane@example.com',
        name: 'Jane Doe',
        avatarUrl: 'https://lh3.googleusercontent.com/a/jane',
        createdAt: new Date().toISOString(),
      },
    });

    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    expect(screen.getByText('jane@example.com')).toBeInTheDocument();
    const img = screen.getByRole('img', { name: 'Jane Doe' });
    expect(img).toHaveAttribute('src', 'https://lh3.googleusercontent.com/a/jane');

    await user.click(screen.getByRole('button', { name: 'Logout' }));
    expect(authValue.logout).toHaveBeenCalledTimes(1);
  });
});
