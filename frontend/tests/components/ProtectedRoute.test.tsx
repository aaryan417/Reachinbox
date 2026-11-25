import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProtectedRoute from '../../src/components/ProtectedRoute';
import { AuthContext, type AuthContextValue } from '../../src/context/authContextDef';

function renderWithAuth(
  authValue: Partial<AuthContextValue>,
  initialPath = '/dashboard',
) {
  const defaultAuth: AuthContextValue = {
    user: null,
    isLoading: false,
    isAuthenticated: false,
    error: null,
    refreshUser: vi.fn(),
    logout: vi.fn(),
    clearError: vi.fn(),
    ...authValue,
  };

  return render(
    <AuthContext.Provider value={defaultAuth}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/login" element={<div>Login Screen</div>} />
          <Route element={<ProtectedRoute />}>
            <Route path="/dashboard" element={<div>Private Dashboard</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('ProtectedRoute Component', () => {
  it('should render loading spinner while checking authentication', () => {
    renderWithAuth({ isLoading: true });
    expect(screen.getByText('Checking authentication...')).toBeInTheDocument();
  });

  it('should redirect unauthenticated users to /login', () => {
    renderWithAuth({ isLoading: false, isAuthenticated: false });
    expect(screen.getByText('Login Screen')).toBeInTheDocument();
    expect(screen.queryByText('Private Dashboard')).not.toBeInTheDocument();
  });

  it('should render protected content for authenticated users', () => {
    renderWithAuth({
      isLoading: false,
      isAuthenticated: true,
      user: {
        id: 'u1',
        email: 'user@example.com',
        name: 'Test User',
        avatarUrl: null,
        createdAt: new Date().toISOString(),
      },
    });
    expect(screen.getByText('Private Dashboard')).toBeInTheDocument();
  });
});
