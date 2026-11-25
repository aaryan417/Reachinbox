import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import App from '../src/App';
import * as authService from '../src/services/authService';

describe('App - Root Component', () => {
  it('should render without crashing', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValueOnce(null);
    render(<App />);
    await waitFor(() => {
      expect(document.body).toBeDefined();
    });
  });

  it('should render the ReachInbox brand in the navigation header', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValueOnce(null);
    render(<App />);
    await waitFor(() => {
      expect(screen.getAllByText('ReachInbox').length).toBeGreaterThanOrEqual(1);
    });
  });
});
