import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ErrorMessage from '../components/ErrorMessage';
import Loading from '../components/Loading';
import { useAuth } from '../hooks/useAuth';
import { getGoogleLoginUrl } from '../services/authService';

const ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Google sign-in was cancelled. Please try again to continue.',
  invalid_state: 'Security verification failed (invalid OAuth state). Please try again.',
  oauth_failed: 'Google authentication failed. Please try again.',
  oauth_not_configured:
    'Google OAuth is not configured on the server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
  session_expired: 'Your session has expired. Please sign in again.',
  session_error: 'Unable to establish a secure session. Please try again.',
};

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isAuthenticated, isLoading, error: authError } = useAuth();

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [emailNotice, setEmailNotice] = useState<string | null>(null);

  const errorParam = searchParams.get('error');
  const displayError = errorParam
    ? (ERROR_MESSAGES[errorParam] ?? `Authentication error: ${errorParam}`)
    : (emailNotice ?? authError);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      navigate('/dashboard', { replace: true });
    }
  }, [isAuthenticated, isLoading, navigate]);

  const handleGoogleLogin = () => {
    window.location.assign(getGoogleLoginUrl());
  };

  const handleEmailSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setEmailNotice(
      'Email/password sign-in is disabled. Please use "Login with Google" to continue.',
    );
  };

  if (isLoading) {
    return <Loading fullScreen message="Checking session..." />;
  }

  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-[420px] bg-white rounded-xl border border-gray-200 p-8 sm:p-10">
        <h1 className="text-[28px] font-bold text-gray-900 text-center mb-7">Login</h1>

        {displayError && (
          <div className="mb-5">
            <ErrorMessage title="Authentication Notice" message={displayError} />
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleLogin}
          className="w-full bg-[#EBF9F0] hover:bg-[#DCFCE7] text-gray-800 font-medium text-sm rounded-lg py-3 px-4 flex items-center justify-center gap-3 transition-colors"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
            />
            <path
              fill="#34A853"
              d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
            />
            <path
              fill="#EA4335"
              d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.955 1.19 15.245 0 12.255 0 7.565 0 3.515 2.7 1.545 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
            />
          </svg>
          Login with Google
        </button>

        <div className="my-5 flex items-center gap-3">
          <div className="flex-1 h-px bg-gray-200" />
          <span className="text-xs text-gray-400 whitespace-nowrap">
            or sign up through email
          </span>
          <div className="flex-1 h-px bg-gray-200" />
        </div>

        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="login-email" className="sr-only">
              Email ID
            </label>
            <input
              id="login-email"
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="Email ID"
              className="w-full bg-[#F4F5F7] rounded-lg px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00A838]/30"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="sr-only">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Password"
              className="w-full bg-[#F4F5F7] rounded-lg px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00A838]/30"
            />
          </div>

          <button
            type="submit"
            className="w-full bg-[#00A838] hover:bg-[#009432] text-white font-semibold text-sm rounded-lg py-3 transition-colors mt-1"
          >
            Login
          </button>
        </form>
      </div>
    </div>
  );
}
