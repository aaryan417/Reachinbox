import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import ErrorMessage from './ErrorMessage';
import { scheduleEmails } from '../services/emailService';
import type { User } from '../types/auth';
import { isValidEmailAddress, parseRecipientListText } from '../utils/emailHelpers';

interface ComposeViewProps {
  user: User | null;
  onBack: () => void;
  onScheduled: (count: number) => void;
}

interface AttachmentPreview {
  file: File;
  name: string;
  sizeLabel: string;
  previewUrl?: string;
}

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.xlsx',
]);

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getTomorrowAt(hour: number, minute = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(hour, minute, 0, 0);
  return d;
}

export default function ComposeView({ user, onBack, onScheduled }: ComposeViewProps) {
  const [recipients, setRecipients] = useState<string[]>([]);
  const [recipientInput, setRecipientInput] = useState('');
  const [showAllRecipients, setShowAllRecipients] = useState(false);
  const [subject, setSubject] = useState('');
  const [delaySeconds, setDelaySeconds] = useState('');
  const [hourlyLimit, setHourlyLimit] = useState('');
  const [bodyHtml, setBodyHtml] = useState('');
  const [bodyText, setBodyText] = useState('');

  const [sendLaterOpen, setSendLaterOpen] = useState(false);
  const [scheduledDateTime, setScheduledDateTime] = useState('');
  const [attachments, setAttachments] = useState<AttachmentPreview[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editorRef = useRef<HTMLDivElement>(null);
  const listFileInputRef = useRef<HTMLInputElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);

  const addRecipientEmails = (raw: string) => {
    const candidates = raw
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    if (candidates.length === 0) return;

    const invalid: string[] = [];
    setRecipients((prev) => {
      const next = [...prev];
      for (const email of candidates) {
        if (!isValidEmailAddress(email)) {
          invalid.push(email);
          continue;
        }
        if (!next.includes(email)) {
          next.push(email);
        }
      }
      return next;
    });

    if (invalid.length > 0) {
      setError(`Skipped invalid email(s): ${invalid.join(', ')}`);
    } else {
      setError(null);
    }
  };

  const handleRecipientKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === 'Tab') {
      if (recipientInput.trim()) {
        e.preventDefault();
        addRecipientEmails(recipientInput);
        setRecipientInput('');
      }
    } else if (e.key === 'Backspace' && !recipientInput && recipients.length > 0) {
      setRecipients((prev) => prev.slice(0, -1));
    }
  };

  const handleUploadList = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const extracted = parseRecipientListText(text);
      if (extracted.length === 0) {
        setError('No valid email addresses found in the uploaded file.');
      } else {
        setRecipients((prev) => Array.from(new Set([...prev, ...extracted])));
        setError(null);
      }
    } catch {
      setError('Failed to read uploaded recipient list.');
    } finally {
      e.target.value = '';
    }
  };

  const handleAttachFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    if (attachments.length + files.length > MAX_ATTACHMENTS) {
      setError(`You can attach at most ${MAX_ATTACHMENTS} files.`);
      e.target.value = '';
      return;
    }

    const validPreviews: AttachmentPreview[] = [];
    for (const file of files) {
      const dotIdx = file.name.lastIndexOf('.');
      const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        setError(
          `Unsupported file type (${file.name}). Allowed: PDF, PNG, JPG, GIF, WEBP, TXT, CSV, DOC, DOCX, XLSX.`,
        );
        e.target.value = '';
        return;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setError(`File "${file.name}" exceeds the 5 MB limit.`);
        e.target.value = '';
        return;
      }

      validPreviews.push({
        file,
        name: file.name,
        sizeLabel:
          file.size >= 1024 * 1024
            ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
            : `${Math.max(1, Math.round(file.size / 1024))} KB`,
        previewUrl: file.type.startsWith('image/')
          ? URL.createObjectURL(file)
          : undefined,
      });
    }

    setError(null);
    setAttachments((prev) => [...prev, ...validPreviews]);
    e.target.value = '';
  };

  const applyFormat = (command: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false);
    if (editorRef.current) {
      setBodyHtml(editorRef.current.innerHTML);
      setBodyText(editorRef.current.innerText);
    }
  };

  const handleScheduleSubmit = async () => {
    const pendingInput = recipientInput.trim();
    const finalRecipients = [...recipients];
    if (pendingInput) {
      if (isValidEmailAddress(pendingInput)) {
        if (!finalRecipients.includes(pendingInput.toLowerCase())) {
          finalRecipients.push(pendingInput.toLowerCase());
        }
        setRecipients(finalRecipients);
        setRecipientInput('');
      } else {
        setError(`Invalid recipient email address: ${pendingInput}`);
        return;
      }
    }

    if (finalRecipients.length === 0) {
      setError('Please add at least one recipient email address.');
      return;
    }
    if (!subject.trim()) {
      setError('Subject is required.');
      return;
    }

    const htmlContent = (editorRef.current?.innerHTML ?? bodyHtml).trim();
    const plainContent = (editorRef.current?.innerText ?? bodyText).trim();
    if (!plainContent && !htmlContent) {
      setError('Please enter an email message.');
      return;
    }

    const scheduledAtIso = scheduledDateTime
      ? new Date(scheduledDateTime).toISOString()
      : new Date(Date.now() + 5_000).toISOString();

    const parsedDelaySec = delaySeconds.trim() ? Number(delaySeconds) : undefined;
    const parsedHourly = hourlyLimit.trim() ? Number(hourlyLimit) : undefined;

    if (
      parsedDelaySec !== undefined &&
      (!Number.isFinite(parsedDelaySec) || parsedDelaySec < 0)
    ) {
      setError('Delay between 2 emails must be a non-negative number.');
      return;
    }
    if (
      parsedHourly !== undefined &&
      (!Number.isInteger(parsedHourly) || parsedHourly < 1)
    ) {
      setError('Hourly limit must be a positive integer.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const response = await scheduleEmails({
        recipients: finalRecipients.map((email) => ({ email })),
        subject: subject.trim(),
        bodyHtml: htmlContent || `<p>${plainContent}</p>`,
        bodyText: plainContent || undefined,
        scheduledAt: scheduledAtIso,
        delayBetweenEmailsMs:
          parsedDelaySec !== undefined ? Math.round(parsedDelaySec * 1000) : undefined,
        hourlyLimit: parsedHourly,
        attachments: attachments.map((att) => att.file),
      });

      onScheduled(response.data.scheduledEmails.length);
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message ?? 'Failed to schedule email(s). Please try again.';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const visibleRecipients = showAllRecipients ? recipients : recipients.slice(0, 3);
  const hiddenCount = Math.max(0, recipients.length - 3);

  return (
    <div className="min-h-screen bg-white flex flex-col relative">
      {/* Top Bar */}
      <header className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-gray-100">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to dashboard"
            className="p-1.5 rounded-lg text-gray-700 hover:bg-gray-100 transition-colors"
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
          <h1 className="text-lg font-semibold text-gray-900">Compose New Email</h1>
        </div>

        <div className="flex items-center gap-3">
          <input
            ref={attachmentInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleAttachFiles}
          />
          <button
            type="button"
            onClick={() => attachmentInputRef.current?.click()}
            aria-label="Attach files"
            title="Attach files (PDF, images, TXT, CSV, DOC, DOCX, XLSX; max 5 files, 5 MB each)"
            className="relative p-2 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors"
          >
            <svg
              className={`h-5 w-5 ${attachments.length > 0 ? 'text-[#00A838]' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"
              />
            </svg>
            {attachments.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 h-4 min-w-[16px] px-1 rounded-full bg-gray-200 text-[10px] font-semibold text-gray-700 flex items-center justify-center">
                {attachments.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSendLaterOpen((prev) => !prev)}
            aria-label="Schedule send time"
            className={`p-2 rounded-lg transition-colors ${
              sendLaterOpen || scheduledDateTime
                ? 'text-[#00A838] bg-[#EBF9F0]'
                : 'text-gray-500 hover:bg-gray-100'
            }`}
          >
            <svg
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <circle cx="12" cy="12" r="9" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
            </svg>
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleScheduleSubmit()}
            className="rounded-full border border-[#00A838] text-[#00A838] hover:bg-[#EBF9F0] font-medium text-sm px-5 py-1.5 transition-colors disabled:opacity-50"
          >
            {submitting ? 'Scheduling...' : scheduledDateTime ? 'Send Later' : 'Send'}
          </button>
        </div>
      </header>

      {/* Send Later Popover */}
      {sendLaterOpen && (
        <div className="absolute right-6 top-16 z-30 w-72 bg-white rounded-xl border border-gray-200 shadow-xl p-4">
          <h2 className="text-sm font-semibold text-gray-900 mb-3">Send Later</h2>

          <div className="border-b border-gray-200 pb-2 mb-3">
            <label htmlFor="send-later-datetime" className="sr-only">
              Pick date & time
            </label>
            <input
              id="send-later-datetime"
              type="datetime-local"
              value={scheduledDateTime}
              onChange={(e) => setScheduledDateTime(e.target.value)}
              className="w-full text-xs text-gray-700 focus:outline-none"
            />
          </div>

          <div className="space-y-1 text-xs text-gray-700 mb-4">
            {[
              { label: 'Tomorrow', date: getTomorrowAt(9, 0) },
              { label: 'Tomorrow, 10:00 AM', date: getTomorrowAt(10, 0) },
              { label: 'Tomorrow, 11:00 AM', date: getTomorrowAt(11, 0) },
              { label: 'Tomorrow, 3:00 PM', date: getTomorrowAt(15, 0) },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setScheduledDateTime(toLocalDateTimeInput(preset.date))}
                className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setScheduledDateTime('');
                setSendLaterOpen(false);
              }}
              className="px-3 py-1.5 text-xs font-medium text-gray-600 hover:text-gray-900"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setSendLaterOpen(false)}
              className="px-4 py-1.5 rounded-full border border-[#00A838] text-[#00A838] hover:bg-[#EBF9F0] text-xs font-medium"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Compose Form */}
      <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 flex-1">
        {error && (
          <div className="mb-4">
            <ErrorMessage title="Compose Error" message={error} />
          </div>
        )}

        {/* From */}
        <div className="flex items-center gap-4 py-2.5">
          <span className="w-20 text-sm text-gray-500 shrink-0">From</span>
          <div className="inline-flex items-center gap-2 bg-[#F4F5F7] text-gray-900 text-sm font-medium px-3.5 py-1.5 rounded-lg">
            <span>{user?.email ?? 'sender@domain.io'}</span>
            <svg
              className="h-3.5 w-3.5 text-gray-400"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fillRule="evenodd"
                d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                clipRule="evenodd"
              />
            </svg>
          </div>
        </div>

        {/* To */}
        <div className="flex flex-wrap items-center gap-3 py-2.5 border-b border-gray-100">
          <label htmlFor="compose-to" className="w-20 text-sm text-gray-500 shrink-0">
            To
          </label>
          <div className="flex-1 min-w-[200px] flex flex-wrap items-center gap-1.5">
            {visibleRecipients.map((email) => (
              <span
                key={email}
                className="inline-flex items-center gap-1 rounded-full border border-[#00A838] bg-[#EBF9F0] text-gray-800 text-xs px-2.5 py-0.5"
              >
                {email}
                <button
                  type="button"
                  aria-label={`Remove ${email}`}
                  onClick={() =>
                    setRecipients((prev) => prev.filter((item) => item !== email))
                  }
                  className="text-gray-500 hover:text-gray-800"
                >
                  ×
                </button>
              </span>
            ))}
            {hiddenCount > 0 && !showAllRecipients && (
              <button
                type="button"
                onClick={() => setShowAllRecipients(true)}
                className="rounded-full border border-[#00A838] bg-[#EBF9F0] text-gray-800 text-xs px-2.5 py-0.5 font-medium"
              >
                +{hiddenCount}
              </button>
            )}
            <input
              id="compose-to"
              type="text"
              value={recipientInput}
              onChange={(e) => setRecipientInput(e.target.value)}
              onKeyDown={handleRecipientKeyDown}
              onBlur={() => {
                if (recipientInput.trim()) {
                  addRecipientEmails(recipientInput);
                  setRecipientInput('');
                }
              }}
              placeholder={recipients.length === 0 ? 'recipient@example.com' : ''}
              className="flex-1 min-w-[140px] text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none py-1"
            />
          </div>

          <input
            ref={listFileInputRef}
            type="file"
            accept=".csv,.txt"
            className="hidden"
            onChange={(e) => void handleUploadList(e)}
          />
          <button
            type="button"
            onClick={() => listFileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#00A838] hover:text-[#009432] shrink-0"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M12 4v12m0-12l-4 4m4-4l4 4"
              />
            </svg>
            Upload List
          </button>
        </div>

        {/* Subject */}
        <div className="flex items-center gap-4 py-2.5 border-b border-gray-100">
          <label
            htmlFor="compose-subject"
            className="w-20 text-sm text-gray-500 shrink-0"
          >
            Subject
          </label>
          <input
            id="compose-subject"
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            className="flex-1 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none py-1"
          />
        </div>

        {/* Delay & Hourly Limit */}
        <div className="flex flex-wrap items-center gap-6 py-4">
          <div className="flex items-center gap-3">
            <label htmlFor="compose-delay" className="text-sm text-gray-700">
              Delay between 2 emails
            </label>
            <input
              id="compose-delay"
              type="number"
              min="0"
              value={delaySeconds}
              onChange={(e) => setDelaySeconds(e.target.value)}
              placeholder="00"
              className="w-16 border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm text-center text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00A838]/30"
            />
          </div>

          <div className="flex items-center gap-3">
            <label htmlFor="compose-hourly" className="text-sm text-gray-700">
              Hourly Limit
            </label>
            <input
              id="compose-hourly"
              type="number"
              min="1"
              value={hourlyLimit}
              onChange={(e) => setHourlyLimit(e.target.value)}
              placeholder="00"
              className="w-16 border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm text-center text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00A838]/30"
            />
          </div>
        </div>

        {/* Rich Text Editor */}
        <div className="bg-[#F9FAFB] rounded-xl p-4 mt-1">
          {/* Formatting Toolbar */}
          <div className="bg-white rounded-full border border-gray-100 shadow-sm px-3 py-1.5 inline-flex items-center gap-1 flex-wrap mb-3">
            {[
              { cmd: 'undo', label: '↶', title: 'Undo' },
              { cmd: 'redo', label: '↷', title: 'Redo' },
              { cmd: 'bold', label: 'B', title: 'Bold', bold: true },
              { cmd: 'italic', label: 'I', title: 'Italic', italic: true },
              { cmd: 'underline', label: 'U', title: 'Underline', underline: true },
              { cmd: 'strikeThrough', label: 'S', title: 'Strikethrough', strike: true },
              { cmd: 'insertOrderedList', label: '1.', title: 'Numbered List' },
              { cmd: 'insertUnorderedList', label: '•', title: 'Bullet List' },
              { cmd: 'formatBlock', label: '“', title: 'Quote' },
            ].map((btn) => (
              <button
                key={btn.cmd}
                type="button"
                title={btn.title}
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (btn.cmd === 'formatBlock') {
                    editorRef.current?.focus();
                    document.execCommand('formatBlock', false, 'blockquote');
                  } else {
                    applyFormat(btn.cmd);
                  }
                }}
                className={`px-2 py-1 rounded text-xs text-gray-600 hover:bg-gray-100 ${
                  btn.bold ? 'font-bold' : ''
                } ${btn.italic ? 'italic' : ''} ${btn.underline ? 'underline' : ''} ${
                  btn.strike ? 'line-through' : ''
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="relative">
            {!bodyText.trim() && (
              <span className="pointer-events-none absolute top-0 left-0 text-sm text-gray-400">
                Type Your Reply...
              </span>
            )}
            <div
              ref={editorRef}
              contentEditable
              role="textbox"
              aria-label="Email body"
              aria-multiline="true"
              onInput={(e) => {
                setBodyHtml(e.currentTarget.innerHTML);
                setBodyText(e.currentTarget.innerText);
              }}
              className="min-h-[240px] text-sm text-gray-800 focus:outline-none leading-relaxed"
            />
          </div>
        </div>

        {/* Attachment Previews */}
        {attachments.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-3">
            {attachments.map((file, idx) => (
              <div
                key={`${file.name}-${idx}`}
                className="relative w-40 rounded-xl border border-gray-200 overflow-hidden bg-gray-50"
              >
                <button
                  type="button"
                  aria-label={`Remove attachment ${file.name}`}
                  onClick={() =>
                    setAttachments((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="absolute top-1 right-1 h-5 w-5 rounded-full bg-white/90 text-gray-600 hover:text-red-600 text-xs flex items-center justify-center shadow-sm"
                >
                  ×
                </button>
                {file.previewUrl && (
                  <img
                    src={file.previewUrl}
                    alt={file.name}
                    className="h-24 w-full object-cover"
                  />
                )}
                <div className="p-2">
                  <p className="text-xs font-medium text-gray-800 truncate">
                    {file.name}
                  </p>
                  <p className="text-[11px] text-gray-400">{file.sizeLabel}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
