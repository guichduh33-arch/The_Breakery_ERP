import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LoyaltyBadge } from '../LoyaltyBadge.js';

describe('LoyaltyBadge', () => {
  it('renders the points balance with gold tokens', () => {
    render(<LoyaltyBadge points={2500} />);
    const badge = screen.getByText(/2[,.]?500 pts/).parentElement;
    expect(badge).toHaveClass('bg-gold-soft', 'text-gold');
  });

  it('shows no tier label (ADR-064 removes tiers)', () => {
    render(<LoyaltyBadge points={5100} />);
    for (const tier of ['Bronze', 'Silver', 'Gold', 'Platinum']) {
      expect(screen.queryByText(tier)).not.toBeInTheDocument();
    }
  });
});
