import type { EmailRecord } from '../types/email';
import { formatScheduledPillTime, stripHtmlToPreview } from '../utils/emailHelpers';

interface EmailListItemProps {
  email: EmailRecord;
  isStarred: boolean;
  onToggleStar: (id: string) => void;
  onSelect: (email: EmailRecord) => void;
  onDelete?: (email: EmailRecord) => void;
}

export default function EmailListItem({
  email,
  isStarred,
  onToggleStar,
  onSelect,
  onDelete,
}: EmailListItemProps) {
  const recipientDisplay = email.recipientName?.trim() || email.recipientEmail;
  const bodyPreview = email.bodyText?.trim() || stripHtmlToPreview(email.bodyHtml, 85);

  const isSentTabStatus = email.status === 'SENT' || email.status === 'FAILED';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(email)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(email);
        }
      }}
      className="group flex items-center gap-3 sm:gap-4 px-4 sm:px-6 py-3.5 border-b border-gray-100 bg-white hover:bg-gray-50/70 transition-colors cursor-pointer"
    >
      {/* Recipient */}
      <div className="w-36 sm:w-44 shrink-0 truncate text-sm font-medium text-gray-900">
        To: {recipientDisplay}
      </div>

      {/* Status / Scheduled Time Pill */}
      <div className="shrink-0">
        {email.status === 'SENT' ? (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#F3F4F6] text-gray-700">
            Sent
          </span>
        ) : email.status === 'FAILED' ? (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700">
            Failed
          </span>
        ) : (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${
              email.status === 'RATE_LIMITED'
                ? 'bg-amber-100 text-amber-800'
                : 'bg-[#FFF4E5] text-[#C25E00]'
            }`}
          >
            <svg
              className="h-3 w-3 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
            </svg>
            {formatScheduledPillTime(email.scheduledAt)}
            {!isSentTabStatus && email.status === 'RATE_LIMITED' ? ' (Deferred)' : ''}
          </span>
        )}
      </div>

      {/* Subject + Body Preview */}
      <div className="flex-1 min-w-0 truncate text-sm">
        <span className="font-semibold text-gray-900">{email.subject}</span>
        {bodyPreview && (
          <span className="text-gray-400 font-normal"> - {bodyPreview}</span>
        )}
      </div>

      {/* Star Toggle (UI-only / browser local) */}
      <button
        type="button"
        aria-label={isStarred ? 'Unstar email (UI only)' : 'Star email (UI only)'}
        title="Starred locally in this browser (UI only)"
        onClick={(e) => {
          e.stopPropagation();
          onToggleStar(email.id);
        }}
        className={`p-1 rounded-full shrink-0 transition-colors ${
          isStarred
            ? 'text-amber-400 hover:text-amber-500'
            : 'text-gray-300 hover:text-gray-500'
        }`}
      >
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill={isStarred ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z"
          />
        </svg>
      </button>

      {isSentTabStatus && onDelete && (
        <button
          type="button"
          aria-label={`Delete email ${email.subject}`}
          title="Delete from Sent history"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(email);
          }}
          className="p-1.5 rounded-lg text-gray-300 hover:text-red-600 hover:bg-red-50 shrink-0 transition-colors"
        >
          <svg
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
            />
          </svg>
        </button>
      )}
    </div>
  );
}
