import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LandingPage from '../../src/pages/LandingPage';

describe('LandingPage', () => {
  it('should render the hero headline', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /Automate Your Email Outreach\. Never Miss a Follow-up\./i,
      }),
    ).toBeInTheDocument();
  });

  it('should render Google Login CTAs', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole('button', { name: /Continue with Google/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Login with Google/i }),
    ).toBeInTheDocument();
  });

  it('should render all four feature cards and three-step How It Works section', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );
    expect(screen.getByText('Smart Scheduling')).toBeInTheDocument();
    expect(screen.getByText('Bulk Email')).toBeInTheDocument();
    expect(screen.getByText('Rate Limiting')).toBeInTheDocument();
    expect(screen.getByText('Queue Management')).toBeInTheDocument();
    expect(screen.getByText('Connect Google Account')).toBeInTheDocument();
    expect(screen.getByText('Compose & Schedule')).toBeInTheDocument();
    expect(screen.getByText('Track Delivery Live')).toBeInTheDocument();
  });
});
