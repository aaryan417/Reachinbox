interface ErrorMessageProps {
  message: string;
  title?: string;
  onRetry?: () => void;
}

export default function ErrorMessage({
  message,
  title = 'Something went wrong',
  onRetry,
}: ErrorMessageProps) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 p-4 flex gap-3"
    >
      <span className="text-red-500 mt-0.5 flex-shrink-0" aria-hidden="true">
        ⚠️
      </span>
      <div className="flex-1">
        <p className="text-sm font-medium text-red-800">{title}</p>
        <p className="text-sm text-red-700 mt-1">{message}</p>
        {onRetry && (
          <button
            onClick={onRetry}
            className="mt-2 text-sm text-red-700 underline hover:text-red-900 focus:outline-none"
          >
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
