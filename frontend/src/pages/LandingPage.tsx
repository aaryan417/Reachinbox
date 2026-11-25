import { useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '../context/authContextDef';
import { getGoogleLoginUrl } from '../services/authService';

const FEATURES = [
  {
    title: 'Smart Scheduling',
    description:
      'Set exact send windows, Send Later presets, and per-email delays backed by persistent BullMQ delayed jobs.',
    icon: (
      <svg
        className="h-5 w-5 text-indigo-400"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <circle cx="12" cy="12" r="9" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
      </svg>
    ),
  },
  {
    title: 'Bulk Email',
    description:
      'Add recipients individually or upload CSV/TXT lists, format rich HTML messages, and attach validated documents.',
    icon: (
      <svg
        className="h-5 w-5 text-blue-400"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
        />
      </svg>
    ),
  },
  {
    title: 'Rate Limiting',
    description:
      'Atomic Redis Lua coordination enforces per-sender, campaign, and global hourly limits with automatic deferral and Slack alerts.',
    icon: (
      <svg
        className="h-5 w-5 text-purple-400"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 3v3m0 12v3m9-9h-3M6 12H3m15.364 6.364l-2.121-2.121M7.757 7.757L5.636 5.636m12.728 0l-2.121 2.121M7.757 16.243l-2.121 2.121"
        />
      </svg>
    ),
  },
  {
    title: 'Queue Management',
    description:
      'PostgreSQL + Redis job reconciliation, retries, cancellation, Elasticsearch email search, and live dashboard synchronization.',
    icon: (
      <svg
        className="h-5 w-5 text-emerald-400"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h10" />
      </svg>
    ),
  },
];

const STEPS = [
  {
    step: '01',
    title: 'Connect Google Account',
    description:
      'Sign in securely via Google OAuth2 with encrypted Redis-backed sessions — no passwords to manage.',
  },
  {
    step: '02',
    title: 'Compose & Schedule',
    description:
      'Import recipients from CSV or type addresses, attach files, set hourly limits and delays, and pick your send window.',
  },
  {
    step: '03',
    title: 'Track Delivery Live',
    description:
      'BullMQ workers deliver emails within rate limits while your dashboard automatically syncs Scheduled and Sent statuses.',
  },
];

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
  );
}

export default function LandingPage() {
  const auth = useContext(AuthContext);
  const isAuthenticated = auth?.isAuthenticated ?? false;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleGoogleLogin = () => {
    window.location.assign(getGoogleLoginUrl());
  };

  return (
    <div className="min-h-screen bg-[#070B19] text-slate-100 flex flex-col selection:bg-indigo-500/30">
      {/* Sticky SaaS Navbar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#070B19]/85 backdrop-blur-md">
        <nav
          aria-label="Primary navigation"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between"
        >
          <Link to="/" className="flex items-center gap-2.5 group">
            <span className="h-8 w-8 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-md shadow-indigo-500/20">
              <svg
                className="h-4 w-4 text-white"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"
                />
              </svg>
            </span>
            <span className="text-lg font-bold tracking-tight text-white">
              ReachInbox
            </span>
          </Link>

          <div className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-300">
            <a href="#features" className="hover:text-white transition-colors">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors">
              How It Works
            </a>
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="rounded-lg bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-400 hover:to-purple-500 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-indigo-500/25 transition-all"
              >
                Go to Dashboard
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleGoogleLogin}
                className="inline-flex items-center gap-2 rounded-lg bg-white text-slate-900 hover:bg-slate-100 px-4 py-2 text-sm font-semibold shadow-sm transition-colors"
              >
                <GoogleIcon />
                Login with Google
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
            className="md:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
          >
            <svg
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d={mobileMenuOpen ? 'M6 18L18 6M6 6l12 12' : 'M4 6h16M4 12h16M4 18h16'}
              />
            </svg>
          </button>
        </nav>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/10 bg-[#0A1024] px-4 py-4 space-y-3">
            <a
              href="#features"
              onClick={() => setMobileMenuOpen(false)}
              className="block text-sm font-medium text-slate-300 hover:text-white"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              onClick={() => setMobileMenuOpen(false)}
              className="block text-sm font-medium text-slate-300 hover:text-white"
            >
              How It Works
            </a>
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className="block w-full text-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white"
              >
                Go to Dashboard
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleGoogleLogin}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-white text-slate-900 px-4 py-2.5 text-sm font-semibold"
              >
                <GoogleIcon />
                Login with Google
              </button>
            )}
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden pt-16 pb-20 sm:pt-24 sm:pb-28">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 h-[420px] w-[780px] rounded-full bg-gradient-to-tr from-indigo-600/25 via-purple-600/20 to-blue-500/10 blur-3xl"
          />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3.5 py-1 text-xs font-medium text-indigo-300 mb-6">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Distributed BullMQ · Redis Rate Limiting · Elasticsearch
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-white max-w-4xl mx-auto leading-[1.12]">
              Automate Your Email Outreach.{' '}
              <span className="bg-gradient-to-r from-indigo-400 via-blue-400 to-purple-400 bg-clip-text text-transparent">
                Never Miss a Follow-up.
              </span>
            </h1>

            <p className="mt-6 text-base sm:text-lg text-slate-300 max-w-2xl mx-auto leading-relaxed">
              Schedule multi-recipient campaigns with custom send delays, hourly rate
              limits, file attachments, and real-time delivery tracking — powered by
              Google OAuth and resilient background queues.
            </p>

            <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-4">
              {isAuthenticated ? (
                <Link
                  to="/dashboard"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-400 hover:to-purple-500 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition-all"
                >
                  Open Dashboard
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 px-6 py-3.5 text-sm font-semibold shadow-lg shadow-black/25 transition-all hover:-translate-y-0.5"
                >
                  <GoogleIcon />
                  Continue with Google
                </button>
              )}

              <a
                href="#how-it-works"
                className="w-full sm:w-auto inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-6 py-3.5 text-sm font-semibold text-slate-200 transition-colors"
              >
                See How It Works
              </a>
            </div>

            {/* Product Preview mirroring actual Dashboard UI */}
            <div className="mt-16 max-w-5xl mx-auto">
              <div className="rounded-2xl border border-white/15 bg-slate-900/75 p-2 sm:p-3 shadow-2xl shadow-indigo-950/60 backdrop-blur-sm">
                <div className="flex items-center gap-1.5 px-3 py-2 border-b border-white/10">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500/70" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
                  <span className="ml-3 text-[11px] text-slate-400 font-mono">
                    reachinbox.app/dashboard
                  </span>
                </div>

                {/* Actual Dashboard Aesthetic Preview */}
                <div className="rounded-b-xl bg-white text-left text-gray-900 overflow-hidden grid grid-cols-1 md:grid-cols-12">
                  {/* Preview Sidebar */}
                  <div className="md:col-span-4 lg:col-span-3 border-b md:border-b-0 md:border-r border-gray-100 p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-extrabold tracking-widest text-gray-900">
                        ONB
                      </span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#EBF9F0] text-[#00A838]">
                        Live Sync
                      </span>
                    </div>
                    <div className="rounded-xl bg-[#F7F8FA] p-2.5 flex items-center gap-2.5">
                      <span className="h-8 w-8 rounded-full bg-[#E6F7EC] text-[#00A838] text-xs font-bold flex items-center justify-center">
                        O
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-gray-900 truncate">
                          Oliver Brown
                        </p>
                        <p className="text-[10px] text-gray-500 truncate">
                          oliver.brown@domain.io
                        </p>
                      </div>
                    </div>
                    <div className="rounded-full border border-[#00A838] text-[#00A838] text-center text-xs font-medium py-1.5">
                      Compose
                    </div>
                    <div className="space-y-1 text-xs">
                      <div className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-[#E6F7EC] font-semibold text-gray-900">
                        <span>Scheduled</span>
                        <span className="text-gray-500">12</span>
                      </div>
                      <div className="flex items-center justify-between px-2.5 py-2 rounded-lg text-gray-600">
                        <span>Sent</span>
                        <span className="text-gray-400">785</span>
                      </div>
                    </div>
                  </div>

                  {/* Preview Main List */}
                  <div className="md:col-span-8 lg:col-span-9 flex flex-col">
                    <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-3">
                      <div className="flex-1 bg-[#F4F5F7] rounded-full px-3.5 py-1.5 text-xs text-gray-400">
                        Search
                      </div>
                      <span className="text-[11px] text-gray-400">Filter</span>
                    </div>
                    <div className="divide-y divide-gray-100 text-xs">
                      <div className="px-4 py-3 flex items-center gap-3">
                        <span className="w-28 font-medium text-gray-900 truncate">
                          To: John Smith
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#FFF4E5] text-[#C25E00] font-medium whitespace-nowrap">
                          Tue 9:15:12 AM
                        </span>
                        <span className="truncate text-gray-600">
                          <strong className="text-gray-900">
                            Meeting follow-up - Scheduled
                          </strong>{' '}
                          - Hi John, just wanted to follow up...
                        </span>
                      </div>
                      <div className="px-4 py-3 flex items-center gap-3">
                        <span className="w-28 font-medium text-gray-900 truncate">
                          To: Sarah Wilson
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#F3F4F6] text-gray-700 font-medium whitespace-nowrap">
                          Sent
                        </span>
                        <span className="truncate text-gray-600">
                          <strong className="text-gray-900">Re: Project Update</strong> -
                          Thanks for the update, Sarah. Looks good!
                        </span>
                      </div>
                      <div className="px-4 py-3 flex items-center gap-3">
                        <span className="w-28 font-medium text-gray-900 truncate">
                          To: Support
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-medium whitespace-nowrap">
                          Rate Limited
                        </span>
                        <span className="truncate text-gray-600">
                          <strong className="text-gray-900">
                            Quarterly Campaign Batch
                          </strong>{' '}
                          - Deferred safely to next hourly window...
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="py-20 border-t border-white/10 bg-[#090E21]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-2xl mx-auto mb-14">
              <p className="text-xs font-semibold uppercase tracking-widest text-indigo-400 mb-2">
                Core Capabilities
              </p>
              <h2 className="text-3xl sm:text-4xl font-bold text-white">
                Built for Reliable, Rate-Safe Outreach
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-400">
                Every layer is engineered for fault tolerance — from persistent queues to
                distributed hourly rate limits.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {FEATURES.map((feature) => (
                <div
                  key={feature.title}
                  className="rounded-2xl border border-white/10 bg-slate-900/65 p-6 hover:border-indigo-400/40 hover:-translate-y-0.5 transition-all duration-200"
                >
                  <div className="h-10 w-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center mb-4">
                    {feature.icon}
                  </div>
                  <h3 className="text-base font-semibold text-white mb-2">
                    {feature.title}
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    {feature.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Three-Step How It Works Section */}
        <section
          id="how-it-works"
          className="py-20 border-t border-white/10 bg-[#070B19]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-2xl mx-auto mb-14">
              <p className="text-xs font-semibold uppercase tracking-widest text-purple-400 mb-2">
                How It Works
              </p>
              <h2 className="text-3xl sm:text-4xl font-bold text-white">
                From Compose to Inbox in Three Steps
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-2xl border border-white/10 bg-slate-900/50 p-7 relative"
                >
                  <span className="inline-block text-xs font-bold tracking-wider text-indigo-400 bg-indigo-500/10 border border-indigo-400/20 rounded-full px-3 py-1 mb-4">
                    Step {item.step}
                  </span>
                  <h3 className="text-lg font-semibold text-white mb-2">{item.title}</h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Professional Footer */}
      <footer className="border-t border-white/10 bg-[#060915] py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-white">ReachInbox</span>
            <span className="text-xs text-slate-500">· Full-Stack Email Scheduler</span>
          </div>

          <div className="flex items-center gap-6 text-xs text-slate-400">
            <a href="#features" className="hover:text-white transition-colors">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors">
              How It Works
            </a>
            <Link to="/login" className="hover:text-white transition-colors">
              Login
            </Link>
            <Link to="/dashboard" className="hover:text-white transition-colors">
              Dashboard
            </Link>
          </div>

          <p className="text-xs text-slate-500">
            © 2026 ReachInbox. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
