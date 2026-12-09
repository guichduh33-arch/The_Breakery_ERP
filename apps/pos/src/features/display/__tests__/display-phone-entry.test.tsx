// ADR-064 décision 6 — écran client local : pavé du téléphone, statuts, et
// accueil au prénom avec la prévision de points.
/// <reference types="@testing-library/jest-dom" />
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisplayPhoneEntry, PHONE_ENTRY_IDLE_MS } from '../components/DisplayPhoneEntry';
import type { CustomerPhoneStatusMessage } from '../phoneEntry';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function typeDigits(digits: string) {
  for (const d of digits) fireEvent.click(screen.getByRole('button', { name: d }));
}

describe('DisplayPhoneEntry', () => {
  it('opens a keypad; Submit stays disabled under 8 digits; Backspace and Clear edit the number', () => {
    const submitPhone = vi.fn().mockReturnValue('r1');
    render(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={submitPhone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Earn points — enter your phone number' }));
    expect(screen.getByTestId('display-phone-overlay')).toBeInTheDocument();
    typeDigits('0812345');
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Backspace' }));
    expect(screen.getByTestId('display-phone-digits')).toHaveTextContent('081234');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    typeDigits('081234567890');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(submitPhone).toHaveBeenCalledWith('081234567890');
    expect(screen.getByTestId('display-phone-status')).toHaveTextContent('Sending your number to the cashier…');
  });

  it('shows the statuses of its own request only, and offers Try again after not_found', () => {
    const submitPhone = vi.fn().mockReturnValue('r1');
    const status = (s: CustomerPhoneStatusMessage['status'], requestId = 'r1'): CustomerPhoneStatusMessage =>
      ({ type: 'customer_phone_status', requestId, status: s });
    const { rerender } = render(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={submitPhone} />);
    fireEvent.click(screen.getByTestId('display-phone-cta'));
    typeDigits('081234567890');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

    rerender(<DisplayPhoneEntry customer={null} phoneStatus={status('confirm_on_till', 'other')} submitPhone={submitPhone} />);
    expect(screen.getByTestId('display-phone-status')).toHaveAttribute('data-status', 'sent');
    rerender(<DisplayPhoneEntry customer={null} phoneStatus={status('looking_up')} submitPhone={submitPhone} />);
    expect(screen.getByTestId('display-phone-status')).toHaveTextContent('Looking up your number…');
    rerender(<DisplayPhoneEntry customer={null} phoneStatus={status('confirm_on_till')} submitPhone={submitPhone} />);
    expect(screen.getByTestId('display-phone-status')).toHaveTextContent('Please confirm your name with the cashier.');
    rerender(<DisplayPhoneEntry customer={null} phoneStatus={status('not_found')} submitPhone={submitPhone} />);
    expect(screen.getByTestId('display-phone-status')).toHaveTextContent('We could not find this number');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByTestId('display-phone-digits')).toHaveTextContent('08…');
  });

  it('auto-closes after 30 s without a touch', () => {
    render(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={vi.fn()} />);
    fireEvent.click(screen.getByTestId('display-phone-cta'));
    act(() => { vi.advanceTimersByTime(PHONE_ENTRY_IDLE_MS - 1000); });
    typeDigits('0');
    act(() => { vi.advanceTimersByTime(PHONE_ENTRY_IDLE_MS - 1000); });
    expect(screen.getByTestId('display-phone-overlay')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.queryByTestId('display-phone-overlay')).not.toBeInTheDocument();
  });

  it('Cancel closes the keypad without sending anything', () => {
    const submitPhone = vi.fn();
    render(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={submitPhone} />);
    fireEvent.click(screen.getByTestId('display-phone-cta'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('display-phone-overlay')).not.toBeInTheDocument();
    expect(submitPhone).not.toHaveBeenCalled();
  });

  it('closes when the cashier attaches a customer and greets by first name with the points preview', () => {
    const { rerender } = render(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={vi.fn()} />);
    fireEvent.click(screen.getByTestId('display-phone-cta'));
    rerender(<DisplayPhoneEntry customer={{ name: 'Dewi', loyalty: { points: 1, to_next: 15000 } }} phoneStatus={null} submitPhone={vi.fn()} />);
    expect(screen.queryByTestId('display-phone-overlay')).not.toBeInTheDocument();
    expect(screen.queryByTestId('display-phone-cta')).not.toBeInTheDocument();
    expect(screen.getByTestId('display-loyalty-greeting')).toHaveTextContent('Hi Dewi');
    expect(screen.getByTestId('display-loyalty-points')).toHaveTextContent('+1 point with this order');
    expect(screen.getByTestId('display-loyalty-next')).toHaveTextContent(/Rp 15[.,]000 more for your next point/);
  });

  it('greets without figures for a customer outside the programme', () => {
    render(<DisplayPhoneEntry customer={{ name: 'Budi', loyalty: null }} phoneStatus={null} submitPhone={vi.fn()} />);
    expect(screen.getByTestId('display-loyalty-greeting')).toHaveTextContent('Hi Budi');
    expect(screen.queryByTestId('display-loyalty-points')).not.toBeInTheDocument();
  });
});
