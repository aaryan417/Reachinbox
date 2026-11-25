import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ComposeView from '../../src/components/ComposeView';
import * as emailService from '../../src/services/emailService';

const mockUser = {
  id: 'u1',
  email: 'oliver.brown@domain.io',
  name: 'Oliver Brown',
  avatarUrl: null,
  createdAt: new Date().toISOString(),
};

describe('ComposeView', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('should add recipient pills, toggle Send Later popover, and schedule emails', async () => {
    const user = userEvent.setup();
    const onScheduled = vi.fn();
    const scheduleSpy = vi.spyOn(emailService, 'scheduleEmails').mockResolvedValue({
      success: true,
      message: 'Scheduled 1 email(s)',
      data: {
        campaign: { id: 'c1', name: 'Campaign' },
        scheduledEmails: [
          {
            id: 'e1',
            recipientEmail: 'tame@jmail.com',
            subject: 'Hello',
            bodyHtml: '<p>Hi there</p>',
            status: 'QUEUED',
            scheduledAt: new Date().toISOString(),
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });

    render(<ComposeView user={mockUser} onBack={vi.fn()} onScheduled={onScheduled} />);

    const toInput = screen.getByPlaceholderText('recipient@example.com');
    await user.type(toInput, 'tame@jmail.com{enter}');
    expect(screen.getByText('tame@jmail.com')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Subject'), 'Hello');

    const textbox = screen.getByRole('textbox', { name: 'Email body' });
    textbox.innerHTML = '<p>Hi there</p>';
    textbox.innerText = 'Hi there';

    // Open Send Later popover and pick Tomorrow, 10:00 AM
    await user.click(screen.getByRole('button', { name: 'Schedule send time' }));
    expect(screen.getByText('Send Later')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tomorrow, 10:00 AM' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    await user.click(screen.getByRole('button', { name: 'Send Later' }));

    await waitFor(() => {
      expect(scheduleSpy).toHaveBeenCalledTimes(1);
      expect(onScheduled).toHaveBeenCalledWith(1);
    });
  });

  it('should show validation error when submitting without recipients', async () => {
    const user = userEvent.setup();
    render(<ComposeView user={mockUser} onBack={vi.fn()} onScheduled={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(
      screen.getByText(/Please add at least one recipient email address/i),
    ).toBeInTheDocument();
  });

  it('should allow attaching valid files and reject unsupported file types', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ComposeView user={mockUser} onBack={vi.fn()} onScheduled={vi.fn()} />,
    );

    const fileInput = container.querySelector(
      'input[type="file"][multiple]',
    ) as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const validFile = new File(['hello'], 'resume.pdf', { type: 'application/pdf' });
    await user.upload(fileInput, validFile);
    expect(screen.getByText('resume.pdf')).toBeInTheDocument();

    const badFile = new File(['MZ'], 'virus.exe', { type: 'application/x-msdownload' });
    await user.upload(fileInput, badFile);
    expect(screen.getByText(/Unsupported file type \(virus\.exe\)/i)).toBeInTheDocument();
  });
});
