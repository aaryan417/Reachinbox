import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Button from '../components/Button';
import { useAuth } from '../hooks/useAuth';

export default function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const userInitial = (user?.name?.[0] ?? user?.email?.[0] ?? 'U').toUpperCase();

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-white border-b border-gray-200 shadow-sm">
        <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <span className="text-xl font-bold text-primary-600">📧 ReachInbox</span>
          </Link>
          <div className="flex items-center gap-6">
            <Link
              to="/"
              className={`text-sm font-medium transition-colors ${
                location.pathname === '/'
                  ? 'text-primary-600'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Home
            </Link>
            <Link
              to="/dashboard"
              className={`text-sm font-medium transition-colors ${
                location.pathname === '/dashboard'
                  ? 'text-primary-600'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Dashboard
            </Link>

            {isAuthenticated && user ? (
              <div className="flex items-center gap-3 pl-4 border-l border-gray-200">
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.name ?? user.email}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 rounded-full object-cover border border-gray-200"
                  />
                ) : (
                  <span className="h-8 w-8 rounded-full bg-primary-100 text-primary-700 font-semibold text-sm flex items-center justify-center">
                    {userInitial}
                  </span>
                )}
                <div className="hidden sm:flex flex-col leading-tight">
                  <span className="text-sm font-medium text-gray-900">
                    {user.name ?? user.email}
                  </span>
                  <span className="text-xs text-gray-500">{user.email}</span>
                </div>
                <Button variant="ghost" size="sm" onClick={() => void handleLogout()}>
                  Logout
                </Button>
              </div>
            ) : (
              <Link to="/login">
                <Button variant="primary" size="sm">
                  Sign in
                </Button>
              </Link>
            )}
          </div>
        </nav>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="bg-white border-t border-gray-100 py-4">
        <p className="text-center text-sm text-gray-500">
          © 2024 ReachInbox — Outbox Labs Internship Assignment
        </p>
      </footer>
    </div>
  );
}
