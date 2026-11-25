import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ErrorMessage from '../../src/components/ErrorMessage';

describe('ErrorMessage Component', () => {
  it('should display the supplied error message', () => {
    render(<ErrorMessage message="Network error occurred" />);
    expect(screen.getByText('Network error occurred')).toBeInTheDocument();
  });

  it('should use the default title when none is supplied', () => {
    render(<ErrorMessage message="Error detail" />);
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
  });

  it('should display a custom title', () => {
    render(<ErrorMessage message="detail" title="Custom Error Title" />);
    expect(screen.getByText('Custom Error Title')).toBeInTheDocument();
  });

  it('should have role=alert for accessibility', () => {
    render(<ErrorMessage message="Alert message" />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('should show retry button when onRetry is provided', async () => {
    const user = userEvent.setup();
    let retried = false;
    render(
      <ErrorMessage
        message="Error"
        onRetry={() => {
          retried = true;
        }}
      />,
    );
    const retryBtn = screen.getByText('Try again');
    expect(retryBtn).toBeInTheDocument();
    await user.click(retryBtn);
    expect(retried).toBe(true);
  });

  it('should not show retry button when onRetry is not provided', () => {
    render(<ErrorMessage message="Error" />);
    expect(screen.queryByText('Try again')).not.toBeInTheDocument();
  });
});
