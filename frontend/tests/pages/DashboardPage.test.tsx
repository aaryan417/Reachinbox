import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import DashboardPage from '../../src/pages/DashboardPage';
import { AuthContext, type AuthContextValue } from '../../src/context/authContextDef';
import * as emailService from '../../src/services/emailService';
import * as slackService from '../../src/services/slackService';

const sampleScheduled = {
  id: 'e1',
  recipientEmail: 'john@example.com',
  recipientName: 'John Smith',
  subject: 'Meeting follow-up - Scheduled',
  bodyHtml: '<p>Hi John, just wanted to follow up on our meeting</p>',
  bodyText: 'Hi John, just wanted to follow up on our meeting',
  status: 'QUEUED' as const,
  scheduledAt: '2026-11-26T09:15:12.000Z',
  createdAt: '2026-11-25T08:00:00.000Z',
};

const sampleSent = {
  id: 'e2',
  recipientEmail: 'sarah@example.com',
  recipientName: 'Sarah Wilson',
  subject: 'Re: Project Update',
  bodyHtml: '<p>Thanks for the update, Sarah. Looks good!</p>',
  bodyText: 'Thanks for the update, Sarah. Looks good!',
  status: 'SENT' as const,
  scheduledAt: '2026-11-24T09:00:00.000Z',
  sentAt: '2026-11-24T09:00:05.000Z',
  createdAt: '2026-11-24T08:00:00.000Z',
};

function renderDashboard() {
  const authValue: AuthContextValue = {
    user: {
      id: 'u1',
      email: 'alex@example.com',
      name: 'Alex Rivera',
      avatarUrl: 'https://lh3.googleusercontent.com/a/alex',
      createdAt: new Date().toISOString(),
    },
    isLoading: false,
    isAuthenticated: true,
    error: null,
    refreshUser: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    clearError: vi.fn(),
  };

  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(emailService, 'fetchScheduledEmails').mockResolvedValue({
      success: true,
      data: [sampleScheduled],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.spyOn(emailService, 'fetchSentEmails').mockResolvedValue({
      success: true,
      data: [sampleSent],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.spyOn(slackService, 'fetchSlackStatus').mockResolvedValue({
      configured: true,
      connected: true,
      teamName: 'ReachInbox Workspace',
      channelName: 'alerts',
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
  });

  it('should display authenticated user name, email, avatar, and sidebar navigation', async () => {
    renderDashboard();

    expect(screen.getByText('Alex Rivera')).toBeInTheDocument();
    expect(screen.getByText('alex@example.com')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Alex Rivera' })).toHaveAttribute(
      'src',
      'https://lh3.googleusercontent.com/a/alex',
    );
    expect(screen.getByRole('button', { name: 'Compose' })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Meeting follow-up - Scheduled')).toBeInTheDocument();
    });
  });

  it('should switch to Sent tab and load sent emails', async () => {
    const user = userEvent.setup();
    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText('To: John Smith')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Sent/i }));

    await waitFor(() => {
      expect(screen.getByText('To: Sarah Wilson')).toBeInTheDocument();
      expect(screen.getByText('Re: Project Update')).toBeInTheDocument();
    });
  });

  it('should open Compose New Email view when Compose is clicked', async () => {
    const user = userEvent.setup();
    renderDashboard();

    await user.click(screen.getByRole('button', { name: 'Compose' }));

    expect(
      screen.getByRole('heading', { name: 'Compose New Email' }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Subject')).toBeInTheDocument();
  });

  it('should open Email Detail view when an email row is clicked', async () => {
    const user = userEvent.setup();
    vi.spyOn(emailService, 'fetchEmailById').mockResolvedValue(sampleScheduled);

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText('Meeting follow-up - Scheduled')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Meeting follow-up - Scheduled'));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Meeting follow-up - Scheduled' }),
      ).toBeInTheDocument();
    });
  });

  it('should automatically synchronize Scheduled and Sent lists and counts via polling', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchSchedSpy = vi
      .spyOn(emailService, 'fetchScheduledEmails')
      .mockResolvedValueOnce({
        success: true,
        data: [sampleScheduled],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      })
      .mockResolvedValueOnce({
        success: true,
        data: [sampleScheduled],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      })
      .mockResolvedValue({
        success: true,
        data: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
      });

    vi.spyOn(emailService, 'fetchSentEmails')
      .mockResolvedValueOnce({
        success: true,
        data: [sampleSent],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      })
      .mockResolvedValue({
        success: true,
        data: [sampleSent, { ...sampleScheduled, status: 'SENT' }],
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      });

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText('Meeting follow-up - Scheduled')).toBeInTheDocument();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4100);
    });

    await waitFor(() => {
      expect(screen.queryByText('Meeting follow-up - Scheduled')).not.toBeInTheDocument();
      expect(screen.getByText('No scheduled emails yet')).toBeInTheDocument();
    });

    expect(fetchSchedSpy.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('should pause polling when tab is hidden and resume when visible', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchSchedSpy = vi
      .spyOn(emailService, 'fetchScheduledEmails')
      .mockResolvedValue({
        success: true,
        data: [sampleScheduled],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });

    const { unmount } = renderDashboard();

    await waitFor(() => {
      expect(screen.getByText('Meeting follow-up - Scheduled')).toBeInTheDocument();
    });

    const callsAfterMount = fetchSchedSpy.mock.calls.length;

    // Hide tab -> polling must pause
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(8500);
    });
    expect(fetchSchedSpy.mock.calls.length).toBe(callsAfterMount);

    // Show tab -> immediate sync + resume
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(fetchSchedSpy.mock.calls.length).toBeGreaterThan(callsAfterMount);
    });

    unmount();
  });

  it('should confirm and delete a Sent email and update list state immediately', async () => {
    const user = userEvent.setup();
    const deleteSpy = vi
      .spyOn(emailService, 'deleteSentEmail')
      .mockResolvedValueOnce(undefined);

    renderDashboard();

    await user.click(screen.getByRole('button', { name: /Sent/i }));
    await waitFor(() => {
      expect(screen.getByText('Re: Project Update')).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: 'Delete email Re: Project Update' }),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByText(/does not recall the email from the recipient/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('e2');
      expect(screen.queryByText('Re: Project Update')).not.toBeInTheDocument();
      expect(screen.getByText('Email deleted from Sent history.')).toBeInTheDocument();
    });
  });

  it('should show error inside confirmation dialog if deletion fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(emailService, 'deleteSentEmail').mockRejectedValueOnce({
      response: { data: { message: 'Server error deleting email' } },
    });

    renderDashboard();

    await user.click(screen.getByRole('button', { name: /Sent/i }));
    await waitFor(() => {
      expect(screen.getByText('Re: Project Update')).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: 'Delete email Re: Project Update' }),
    );
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(screen.getByText('Server error deleting email')).toBeInTheDocument();
      expect(screen.getByText('Re: Project Update')).toBeInTheDocument();
    });
  });
});
