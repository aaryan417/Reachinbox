import { useState } from 'react';
import type { User } from '../types/auth';
import type { SlackStatus } from '../types/email';

export type DashboardTab = 'scheduled' | 'sent';

interface SidebarProps {
  user: User | null;
  activeTab: DashboardTab;
  scheduledCount: number;
  sentCount: number;
  slackStatus: SlackStatus | null;
  slackBusy: boolean;
  reindexBusy: boolean;
  onSelectTab: (tab: DashboardTab) => void;
  onCompose: () => void;
  onLogout: () => Promise<void>;
  onConnectSlack: () => void;
  onDisconnectSlack: () => Promise<void>;
  onReconnectSlack: () => Promise<void>;
  onReindex: () => Promise<void>;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export default function Sidebar({
  user,
  activeTab,
  scheduledCount,
  sentCount,
  slackStatus,
  slackBusy,
  reindexBusy,
  onSelectTab,
  onCompose,
  onLogout,
  onConnectSlack,
  onDisconnectSlack,
  onReconnectSlack,
  onReindex,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const userInitial = (user?.name?.[0] ?? user?.email?.[0] ?? 'U').toUpperCase();

  const content = (
    <aside className="w-64 h-full bg-white border-r border-gray-100 flex flex-col px-4 py-5 select-none">
      {/* Brand Logo matching Figma ONB mark */}
      <div className="flex items-center justify-between px-1 mb-5">
        <div className="flex items-center gap-2" aria-label="ONB ReachInbox">
          <svg
            className="h-6 w-auto text-gray-900"
            viewBox="0 0 88 26"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="2"
              y="3"
              width="18"
              height="20"
              rx="2"
              stroke="currentColor"
              strokeWidth="3.2"
            />
            <rect
              x="28"
              y="3"
              width="18"
              height="20"
              rx="2"
              stroke="currentColor"
              strokeWidth="3.2"
            />
            <path d="M28 5L46 21" stroke="currentColor" strokeWidth="3.2" />
            <rect
              x="54"
              y="3"
              width="18"
              height="20"
              rx="2"
              stroke="currentColor"
              strokeWidth="3.2"
            />
            <line x1="54" y1="13" x2="72" y2="13" stroke="currentColor" strokeWidth="3" />
          </svg>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="md:hidden p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
            aria-label="Close navigation"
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
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        )}
      </div>

      {/* User Profile Card + Dropdown */}
      <div className="relative mb-4">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-label="Account menu"
          className="w-full bg-[#F7F8FA] hover:bg-gray-100 rounded-xl p-2.5 flex items-center justify-between gap-2 transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name ?? user.email}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover border border-gray-200 shrink-0"
              />
            ) : (
              <span className="h-9 w-9 rounded-full bg-[#E6F7EC] text-[#00A838] font-semibold text-sm flex items-center justify-center shrink-0">
                {userInitial}
              </span>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-900 truncate">
                {user?.name ?? 'Google User'}
              </p>
              <p className="text-[11px] text-gray-500 truncate">{user?.email ?? ''}</p>
            </div>
          </div>
          <svg
            className={`h-4 w-4 text-gray-400 shrink-0 transition-transform ${
              menuOpen ? 'rotate-180' : ''
            }`}
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
        </button>

        {menuOpen && (
          <div className="absolute left-0 right-0 mt-1.5 bg-white rounded-xl border border-gray-200 shadow-lg z-30 p-2 space-y-1 text-xs">
            <div className="px-2.5 py-2 border-b border-gray-100">
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-gray-700">Slack Alerts</span>
                {slackStatus?.connected ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#00A838]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#00A838]" />
                    Connected
                  </span>
                ) : (
                  <span className="text-[11px] text-gray-400">
                    {slackStatus?.configured === false
                      ? 'Not configured'
                      : 'Disconnected'}
                  </span>
                )}
              </div>
              {slackStatus?.connected && (
                <p className="text-[11px] text-gray-500 truncate mb-1.5">
                  {slackStatus.teamName ?? 'Workspace'}
                  {slackStatus.channelName ? ` • #${slackStatus.channelName}` : ''}
                </p>
              )}
              {slackStatus?.connected ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={slackBusy}
                    onClick={() => void onReconnectSlack()}
                    className="flex-1 px-2 py-1 rounded-md bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium disabled:opacity-50"
                  >
                    Reconnect
                  </button>
                  <button
                    type="button"
                    disabled={slackBusy}
                    onClick={() => void onDisconnectSlack()}
                    className="flex-1 px-2 py-1 rounded-md bg-red-50 hover:bg-red-100 text-red-600 font-medium disabled:opacity-50"
                  >
                    Disconnect
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={slackBusy || slackStatus?.configured === false}
                  onClick={onConnectSlack}
                  className="w-full px-2 py-1.5 rounded-md bg-[#EBF9F0] hover:bg-[#DCFCE7] text-[#00A838] font-medium disabled:opacity-50"
                >
                  Connect Slack
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={reindexBusy}
              onClick={() => {
                void onReindex();
                setMenuOpen(false);
              }}
              className="w-full text-left px-2.5 py-2 rounded-lg text-gray-700 hover:bg-gray-100 font-medium disabled:opacity-50"
            >
              {reindexBusy ? 'Reindexing search...' : 'Reindex Search'}
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void onLogout();
              }}
              className="w-full text-left px-2.5 py-2 rounded-lg text-red-600 hover:bg-red-50 font-medium"
            >
              Logout
            </button>
          </div>
        )}
      </div>

      {/* Compose Button */}
      <button
        type="button"
        onClick={onCompose}
        className="w-full rounded-full border border-[#00A838] text-[#00A838] hover:bg-[#EBF9F0] font-medium text-sm py-2 px-4 mb-6 transition-colors"
      >
        Compose
      </button>

      {/* CORE Navigation */}
      <div className="space-y-1">
        <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
          CORE
        </p>

        <button
          type="button"
          onClick={() => onSelectTab('scheduled')}
          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors ${
            activeTab === 'scheduled'
              ? 'bg-[#E6F7EC] text-gray-900 font-semibold'
              : 'text-gray-600 hover:bg-gray-50 font-medium'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <svg
              className="h-4 w-4 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
            </svg>
            Scheduled
          </span>
          <span className="text-xs text-gray-500 font-medium tabular-nums">
            {scheduledCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('sent')}
          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors ${
            activeTab === 'sent'
              ? 'bg-[#E6F7EC] text-gray-900 font-semibold'
              : 'text-gray-600 hover:bg-gray-50 font-medium'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <svg
              className="h-4 w-4 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"
              />
            </svg>
            Sent
          </span>
          <span className="text-xs text-gray-500 font-medium tabular-nums">
            {sentCount}
          </span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden md:block h-full shrink-0">{content}</div>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/30"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
