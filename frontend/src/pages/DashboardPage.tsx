import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ComposeView from '../components/ComposeView';
import EmailDetailView from '../components/EmailDetailView';
import EmailListItem from '../components/EmailListItem';
import ErrorMessage from '../components/ErrorMessage';
import Loading from '../components/Loading';
import Sidebar, { type DashboardTab } from '../components/Sidebar';
import { useAuth } from '../hooks/useAuth';
import {
  deleteSentEmail,
  fetchEmailById,
  fetchScheduledEmails,
  fetchSentEmails,
  reindexEmails,
  searchEmails,
} from '../services/emailService';
import {
  disconnectSlack,
  fetchSlackStatus,
  getSlackConnectUrl,
  reconnectSlack,
} from '../services/slackService';
import type {
  EmailRecord,
  EmailStatus,
  PaginationMeta,
  SlackStatus,
} from '../types/email';

const STATUS_FILTER_OPTIONS: Array<{ label: string; value: EmailStatus | '' }> = [
  { label: 'All statuses', value: '' },
  { label: 'Pending', value: 'PENDING' },
  { label: 'Queued', value: 'QUEUED' },
  { label: 'Sending', value: 'SENDING' },
  { label: 'Rate Limited', value: 'RATE_LIMITED' },
  { label: 'Sent', value: 'SENT' },
  { label: 'Failed', value: 'FAILED' },
];

export default function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<DashboardTab>('scheduled');
  const [viewMode, setViewMode] = useState<'list' | 'compose' | 'detail'>('list');
  const [selectedEmail, setSelectedEmail] = useState<EmailRecord | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [scheduledCount, setScheduledCount] = useState(0);
  const [sentCount, setSentCount] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<EmailStatus | ''>('');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [starredIds, setStarredIds] = useState<Record<string, boolean>>(() => {
    try {
      const saved = window.localStorage.getItem('reachinbox_ui_stars');
      return saved ? (JSON.parse(saved) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  const [slackStatus, setSlackStatus] = useState<SlackStatus | null>(null);
  const [slackBusy, setSlackBusy] = useState(false);
  const [reindexBusy, setReindexBusy] = useState(false);
  const [emailPendingDelete, setEmailPendingDelete] = useState<EmailRecord | null>(null);
  const [deletingEmail, setDeletingEmail] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const isPollingRef = useRef(false);

  // Handle Slack OAuth callback banner params
  useEffect(() => {
    const slackParam = searchParams.get('slack');
    const slackError = searchParams.get('slackError');
    if (slackParam === 'connected') {
      setToastMessage('Slack workspace connected successfully.');
      searchParams.delete('slack');
      setSearchParams(searchParams, { replace: true });
    } else if (slackError) {
      setListError(`Slack connection error: ${slackError}`);
      searchParams.delete('slackError');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadCountsAndSlack = useCallback(async () => {
    try {
      const [schedRes, sentRes, slackRes] = await Promise.allSettled([
        fetchScheduledEmails({ page: 1, limit: 1 }),
        fetchSentEmails({ page: 1, limit: 1 }),
        fetchSlackStatus(),
      ]);

      if (schedRes.status === 'fulfilled') {
        setScheduledCount(schedRes.value.pagination.total);
      }
      if (sentRes.status === 'fulfilled') {
        setSentCount(sentRes.value.pagination.total);
      }
      if (slackRes.status === 'fulfilled') {
        setSlackStatus(slackRes.value);
      }
    } catch {
      // Non-fatal metadata fetch errors are surfaced in the main list if needed
    }
  }, []);

  const loadEmails = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!options.silent) {
        setLoadingList(true);
        setListError(null);
      }
      try {
        const useSearchEndpoint = Boolean(debouncedQuery || statusFilter);
        const response = useSearchEndpoint
          ? await searchEmails({
              q: debouncedQuery || undefined,
              status: statusFilter || undefined,
              page,
              limit: 20,
            })
          : activeTab === 'scheduled'
            ? await fetchScheduledEmails({ page, limit: 20 })
            : await fetchSentEmails({ page, limit: 20 });

        setEmails(response.data);
        setPagination(response.pagination);
        setListError(null);

        if (!useSearchEndpoint) {
          if (activeTab === 'scheduled') {
            setScheduledCount(response.pagination.total);
          } else {
            setSentCount(response.pagination.total);
          }
        }
      } catch {
        if (!options.silent) {
          setListError('Failed to load emails. Please try refreshing.');
        }
      } finally {
        if (!options.silent) {
          setLoadingList(false);
        }
      }
    },
    [activeTab, debouncedQuery, page, statusFilter],
  );

  const syncDashboardState = useCallback(async () => {
    if (isPollingRef.current || document.visibilityState === 'hidden') {
      return;
    }

    isPollingRef.current = true;
    try {
      if (viewMode === 'list') {
        const useSearchEndpoint = Boolean(debouncedQuery || statusFilter);
        const tasks: Array<Promise<unknown>> = [loadEmails({ silent: true })];

        if (useSearchEndpoint) {
          tasks.push(
            fetchScheduledEmails({ page: 1, limit: 1 }).then((res) =>
              setScheduledCount(res.pagination.total),
            ),
            fetchSentEmails({ page: 1, limit: 1 }).then((res) =>
              setSentCount(res.pagination.total),
            ),
          );
        } else if (activeTab === 'scheduled') {
          tasks.push(
            fetchSentEmails({ page: 1, limit: 1 }).then((res) =>
              setSentCount(res.pagination.total),
            ),
          );
        } else {
          tasks.push(
            fetchScheduledEmails({ page: 1, limit: 1 }).then((res) =>
              setScheduledCount(res.pagination.total),
            ),
          );
        }

        await Promise.allSettled(tasks);
      } else if (
        viewMode === 'detail' &&
        selectedEmail &&
        (selectedEmail.status === 'PENDING' ||
          selectedEmail.status === 'QUEUED' ||
          selectedEmail.status === 'SENDING' ||
          selectedEmail.status === 'RATE_LIMITED')
      ) {
        const updated = await fetchEmailById(selectedEmail.id);
        setSelectedEmail(updated);
      }
    } catch {
      // Preserve existing state on transient background polling failures
    } finally {
      isPollingRef.current = false;
    }
  }, [activeTab, debouncedQuery, loadEmails, selectedEmail, statusFilter, viewMode]);

  useEffect(() => {
    void loadCountsAndSlack();
  }, [loadCountsAndSlack]);

  useEffect(() => {
    if (viewMode === 'list') {
      void loadEmails();
    }
  }, [loadEmails, viewMode]);

  // Poll every 4s while dashboard is active and tab is visible
  useEffect(() => {
    if (viewMode === 'compose') {
      return;
    }

    let intervalId: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (intervalId !== null || document.visibilityState === 'hidden') {
        return;
      }
      intervalId = setInterval(() => {
        void syncDashboardState();
      }, 4000);
    };

    const stopPolling = () => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopPolling();
      } else {
        void syncDashboardState();
        startPolling();
      }
    };

    startPolling();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncDashboardState, viewMode]);

  const handleToggleStar = (id: string) => {
    setStarredIds((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem('reachinbox_ui_stars', JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const handleSelectEmail = async (email: EmailRecord) => {
    setSelectedEmail(email);
    setViewMode('detail');
    try {
      const fullEmail = await fetchEmailById(email.id);
      setSelectedEmail(fullEmail);
    } catch {
      // Keep list preview if detail fetch fails
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const handleConnectSlack = () => {
    window.location.assign(getSlackConnectUrl());
  };

  const handleDisconnectSlack = async () => {
    setSlackBusy(true);
    try {
      await disconnectSlack();
      setSlackStatus((prev) =>
        prev ? { ...prev, connected: false, teamName: null, channelName: null } : null,
      );
      setToastMessage('Slack workspace disconnected.');
    } catch {
      setListError('Failed to disconnect Slack.');
    } finally {
      setSlackBusy(false);
    }
  };

  const handleReconnectSlack = async () => {
    setSlackBusy(true);
    try {
      const data = await reconnectSlack();
      if (data.redirectUrl) {
        window.location.assign(data.redirectUrl);
      } else {
        window.location.assign(getSlackConnectUrl());
      }
    } catch {
      setListError('Failed to initiate Slack reconnect.');
      setSlackBusy(false);
    }
  };

  const handleReindex = async () => {
    setReindexBusy(true);
    try {
      const result = await reindexEmails();
      setToastMessage(`Reindexed ${result.indexed} email(s) for search.`);
    } catch {
      setListError('Failed to reindex emails.');
    } finally {
      setReindexBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!emailPendingDelete) return;
    setDeletingEmail(true);
    setDeleteError(null);
    const targetId = emailPendingDelete.id;
    try {
      await deleteSentEmail(targetId);
      setEmails((prev) => prev.filter((item) => item.id !== targetId));
      setSentCount((prev) => Math.max(0, prev - 1));
      setPagination((prev) => ({
        ...prev,
        total: Math.max(0, prev.total - 1),
      }));
      if (selectedEmail?.id === targetId) {
        setSelectedEmail(null);
        setViewMode('list');
      }
      setEmailPendingDelete(null);
      setToastMessage('Email deleted from Sent history.');
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message ?? 'Failed to delete email. Please try again.';
      setDeleteError(message);
    } finally {
      setDeletingEmail(false);
    }
  };

  if (viewMode === 'compose') {
    return (
      <ComposeView
        user={user}
        onBack={() => setViewMode('list')}
        onScheduled={(count) => {
          setViewMode('list');
          setActiveTab('scheduled');
          setPage(1);
          setToastMessage(`Scheduled ${count} email(s) successfully.`);
          void loadCountsAndSlack();
        }}
      />
    );
  }

  if (viewMode === 'detail' && selectedEmail) {
    return (
      <EmailDetailView
        email={selectedEmail}
        user={user}
        isStarred={Boolean(starredIds[selectedEmail.id])}
        onToggleStar={handleToggleStar}
        onBack={() => {
          setViewMode('list');
          setSelectedEmail(null);
        }}
        onCancelled={() => {
          setViewMode('list');
          setSelectedEmail(null);
          setToastMessage('Scheduled email cancelled.');
          void loadCountsAndSlack();
          void loadEmails();
        }}
      />
    );
  }

  return (
    <div className="h-screen bg-white flex overflow-hidden">
      <Sidebar
        user={user}
        activeTab={activeTab}
        scheduledCount={scheduledCount}
        sentCount={sentCount}
        slackStatus={slackStatus}
        slackBusy={slackBusy}
        reindexBusy={reindexBusy}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setStatusFilter('');
          setPage(1);
          setMobileNavOpen(false);
        }}
        onCompose={() => {
          setMobileNavOpen(false);
          setViewMode('compose');
        }}
        onLogout={handleLogout}
        onConnectSlack={handleConnectSlack}
        onDisconnectSlack={handleDisconnectSlack}
        onReconnectSlack={handleReconnectSlack}
        onReindex={handleReindex}
      />

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 bg-white">
        {/* Top Search & Action Bar */}
        <header className="px-4 sm:px-6 py-4 border-b border-gray-100 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation"
            className="md:hidden p-2 rounded-lg text-gray-600 hover:bg-gray-100"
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
                d="M4 6h16M4 12h16M4 18h16"
              />
            </svg>
          </button>

          <div className="relative flex-1 max-w-xl">
            <svg
              className="h-4 w-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35" />
            </svg>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search emails"
              className="w-full bg-[#F4F5F7] rounded-full pl-10 pr-4 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00A838]/30"
            />
          </div>

          {/* Filter Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setFilterMenuOpen((prev) => !prev)}
              aria-label="Filter emails"
              className={`p-2 rounded-full transition-colors ${
                statusFilter
                  ? 'bg-[#EBF9F0] text-[#00A838]'
                  : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100'
              }`}
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
                />
              </svg>
            </button>

            {filterMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-44 bg-white rounded-xl border border-gray-200 shadow-lg z-20 py-1 text-xs">
                {STATUS_FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => {
                      setStatusFilter(opt.value);
                      setPage(1);
                      setFilterMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 hover:bg-gray-50 ${
                      statusFilter === opt.value
                        ? 'text-[#00A838] font-semibold bg-[#EBF9F0]/50'
                        : 'text-gray-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Refresh Button */}
          <button
            type="button"
            onClick={() => {
              void loadEmails();
              void loadCountsAndSlack();
            }}
            aria-label="Refresh emails"
            className="p-2 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
          </button>
        </header>

        {/* Success Toast */}
        {toastMessage && (
          <div className="mx-4 sm:mx-6 mt-3 flex items-center justify-between rounded-lg bg-[#EBF9F0] border border-[#00A838]/30 px-4 py-2.5 text-xs font-medium text-[#007A29]">
            <span>{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-[#007A29] hover:opacity-70 ml-4"
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}

        {/* Error Banner */}
        {listError && (
          <div className="mx-4 sm:mx-6 mt-3">
            <ErrorMessage
              title="Notice"
              message={listError}
              onRetry={() => void loadEmails()}
            />
          </div>
        )}

        {/* Email List Area */}
        <div className="flex-1 overflow-y-auto">
          {loadingList ? (
            <div className="py-16">
              <Loading message="Loading emails..." />
            </div>
          ) : emails.length === 0 ? (
            <div className="py-20 px-4 text-center">
              <p className="text-sm font-medium text-gray-700 mb-1">
                {debouncedQuery || statusFilter
                  ? 'No matching emails found'
                  : activeTab === 'scheduled'
                    ? 'No scheduled emails yet'
                    : 'No sent emails yet'}
              </p>
              <p className="text-xs text-gray-400 mb-5">
                {debouncedQuery || statusFilter
                  ? 'Try adjusting your search query or status filter.'
                  : 'Click Compose to schedule your next email campaign.'}
              </p>
              {!debouncedQuery && !statusFilter && (
                <button
                  type="button"
                  onClick={() => setViewMode('compose')}
                  className="rounded-full border border-[#00A838] text-[#00A838] hover:bg-[#EBF9F0] font-medium text-xs px-5 py-2 transition-colors"
                >
                  Compose Email
                </button>
              )}
            </div>
          ) : (
            <div>
              {emails.map((email) => (
                <EmailListItem
                  key={email.id}
                  email={email}
                  isStarred={Boolean(starredIds[email.id])}
                  onToggleStar={handleToggleStar}
                  onSelect={(item) => void handleSelectEmail(item)}
                  onDelete={(item) => {
                    setDeleteError(null);
                    setEmailPendingDelete(item);
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Pagination Footer */}
        {pagination.totalPages > 1 && (
          <footer className="px-4 sm:px-6 py-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </footer>
        )}
      </div>

      {/* Delete Sent Email Confirmation Dialog */}
      {emailPendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-email-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-gray-200 shadow-xl p-6">
            <h2
              id="delete-email-dialog-title"
              className="text-base font-semibold text-gray-900 mb-2"
            >
              Delete Email
            </h2>
            <p className="text-sm text-gray-600 mb-4">
              Delete{' '}
              <span className="font-medium text-gray-900">
                &ldquo;{emailPendingDelete.subject}&rdquo;
              </span>{' '}
              to{' '}
              <span className="font-medium text-gray-900">
                {emailPendingDelete.recipientEmail}
              </span>{' '}
              from your Sent history? This only removes the record in ReachInbox and does
              not recall the email from the recipient&apos;s inbox.
            </p>
            {deleteError && (
              <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={deletingEmail}
                onClick={() => {
                  setEmailPendingDelete(null);
                  setDeleteError(null);
                }}
                className="px-4 py-2 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingEmail}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
              >
                {deletingEmail ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
