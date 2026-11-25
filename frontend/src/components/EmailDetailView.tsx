import { useState } from 'react';
import { cancelScheduledEmail } from '../services/emailService';
import type { User } from '../types/auth';
import type { EmailRecord } from '../types/email';
import { formatDetailTimestamp, sanitizeEmailHtml } from '../utils/emailHelpers';

interface EmailDetailViewProps {
  email: EmailRecord;
  user: User | null;
  isStarred: boolean;
  onToggleStar: (id: string) => void;
  onBack: () => void;
  onCancelled: (id: string) => void;
}

export default function EmailDetailView({
  email,
  user,
  isStarred,
  onToggleStar,
  onBack,
  onCancelled,
}: EmailDetailViewProps) {
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canCancel =
    email.status === 'PENDING' ||
    email.status === 'QUEUED' ||
    email.status === 'RATE_LIMITED';

  const senderEmail =
    email.senderAccount?.email ?? email.senderEmail ?? user?.email ?? 'sender@domain.io';
  const senderName =
    email.senderAccount?.displayName ?? user?.name ?? senderEmail.split('@')[0];
  const senderInitial = (senderName[0] ?? 'S').toUpperCase();
  const userInitial = (user?.name?.[0] ?? user?.email?.[0] ?? 'U').toUpperCase();

  const handleCancel = async () => {
    setCancelling(true);
    setError(null);
    try {
      await cancelScheduledEmail(email.id);
      onCancelled(email.id);
    } catch {
      setError('Failed to cancel scheduled email.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* Top Subject & Action Bar */}
      <header className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-gray-100">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to emails"
            className="p-1.5 rounded-lg text-gray-700 hover:bg-gray-100 shrink-0"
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
                d="M19 12H5m0 0l7 7m-7-7l7-7"
              />
            </svg>
          </button>
          <h1 className="text-base sm:text-lg font-medium text-gray-900 truncate">
            {email.subject}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-label={isStarred ? 'Unstar email (UI only)' : 'Star email (UI only)'}
            title="Starred locally in this browser (UI only)"
            onClick={() => onToggleStar(email.id)}
            className={`p-1.5 rounded-lg hover:bg-gray-100 ${
              isStarred ? 'text-amber-400' : 'text-gray-400'
            }`}
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill={isStarred ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z"
              />
            </svg>
          </button>

          {canCancel && (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => void handleCancel()}
              title="Cancel scheduled email"
              aria-label="Cancel scheduled email"
              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-50"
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
                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                />
              </svg>
            </button>
          )}

          <div className="h-5 w-px bg-gray-200 mx-1" />

          {user?.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.name ?? user.email}
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded-full object-cover border border-gray-200"
            />
          ) : (
            <span className="h-7 w-7 rounded-full bg-[#E6F7EC] text-[#00A838] text-xs font-semibold flex items-center justify-center">
              {userInitial}
            </span>
          )}
        </div>
      </header>

      {/* Email Content */}
      <div className="w-full max-w-4xl mx-auto px-4 sm:px-8 py-8 flex-1">
        {error && (
          <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Sender Header */}
        <div className="flex items-start justify-between gap-4 mb-8">
          <div className="flex items-center gap-3.5">
            <div className="h-10 w-10 rounded-full bg-[#00A838] text-white font-semibold flex items-center justify-center shrink-0">
              {senderInitial}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-semibold text-gray-900">{senderName}</span>
                <span className="text-xs text-gray-400">&lt;{senderEmail}&gt;</span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                to{' '}
                {email.recipientName
                  ? `${email.recipientName} <${email.recipientEmail}>`
                  : email.recipientEmail}
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <p className="text-xs text-gray-400">
              {formatDetailTimestamp(email.sentAt ?? email.scheduledAt)}
            </p>
            <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-gray-600">
              {email.status}
            </span>
          </div>
        </div>

        {/* Error notice if failed */}
        {email.errorMessage && (
          <div className="mb-6 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
            <span className="font-semibold">Delivery Error:</span> {email.errorMessage}
          </div>
        )}

        {/* Body */}
        <div
          className="prose prose-sm max-w-none text-gray-800 leading-relaxed"
          dangerouslySetInnerHTML={{
            __html: sanitizeEmailHtml(email.bodyHtml),
          }}
        />

        {/* Persisted Attachments */}
        {email.campaign?.attachments && email.campaign.attachments.length > 0 && (
          <div className="mt-8 pt-6 border-t border-gray-100">
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-3">
              Attachments ({email.campaign.attachments.length})
            </p>
            <div className="flex flex-wrap gap-3">
              {email.campaign.attachments.map((att) => (
                <div
                  key={att.id}
                  className="rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 min-w-[180px]"
                >
                  <p className="text-xs font-medium text-gray-800 truncate">
                    {att.originalName}
                  </p>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    {att.sizeBytes >= 1024 * 1024
                      ? `${(att.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                      : `${Math.max(1, Math.round(att.sizeBytes / 1024))} KB`}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
