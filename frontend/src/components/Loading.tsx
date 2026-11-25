interface LoadingProps {
  size?: 'sm' | 'md' | 'lg';
  message?: string;
  fullScreen?: boolean;
}

const sizeMap = {
  sm: 'h-5 w-5',
  md: 'h-8 w-8',
  lg: 'h-12 w-12',
};

export default function Loading({
  size = 'md',
  message = 'Loading...',
  fullScreen = false,
}: LoadingProps) {
  const content = (
    <div className="flex flex-col items-center justify-center gap-3">
      <span
        className={[
          sizeMap[size],
          'animate-spin rounded-full border-4 border-gray-200 border-t-primary-600',
        ].join(' ')}
        role="status"
        aria-label={message}
      />
      {message && <span className="text-sm text-gray-500">{message}</span>}
    </div>
  );

  if (fullScreen) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-white bg-opacity-80 z-50">
        {content}
      </div>
    );
  }

  return <div className="flex items-center justify-center p-6">{content}</div>;
}
