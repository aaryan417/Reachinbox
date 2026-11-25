import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import Loading from '../../src/components/Loading';

describe('Loading Component', () => {
  it('should render a spinner element', () => {
    render(<Loading />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('should show default loading message', () => {
    render(<Loading />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });

  it('should show custom message when provided', () => {
    render(<Loading message="Please wait" />);
    expect(screen.getByText('Please wait')).toBeInTheDocument();
  });

  it('should render fullScreen overlay when fullScreen=true', () => {
    const { container } = render(<Loading fullScreen />);
    expect(container.firstChild).toHaveClass('fixed');
  });
});
