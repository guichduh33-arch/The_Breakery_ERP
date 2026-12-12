// ADR-064 décision 6 — écran client local : pavé du téléphone, statuts, et
// accueil au prénom avec la prévision de points.
/// <reference types="@testing-library/jest-dom" />
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisplayPhoneEntry, PHONE_ENTRY_IDLE_MS, PHONE_REPLY_TIMEOUT_MS } from '../components/DisplayPhoneEntry';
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
    fireEvent.click(screen.getByRole('button', { name: 'Join now — enter your phone number' }));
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

  it('rejects a number with fewer than 8 national digits with a clear message', () => {
    render(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={vi.fn()} />);
    fireEvent.click(screen.getByTestId('display-phone-cta'));
    typeDigits('08123456');
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled();
    expect(screen.getByTestId('display-phone-hint')).toHaveTextContent('Number too short — enter at least 8 digits after the 0.');
    typeDigits('7');
    expect(screen.getByRole('button', { name: 'Submit' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    typeDigits('0062812345');
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled();
    typeDigits('67');
    expect(screen.getByRole('button', { name: 'Submit' })).toBeEnabled();
  });

  it('shows the statuses of its own request only, the same neutral answer found or not, and Try again', () => {
    const submitPhone = vi.fn().mockReturnValue('r1');
    const status = (s: CustomerPhoneStatusMessage['status'], requestId = 'r1'): CustomerPhoneStatusMessage =>
      ({ type: 'customer_phone_status', requestId, status: s });
    const { rerender } = render(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={submitPhone} />);
    fireEvent.click(screen.getByTestId('display-phone-cta'));
    typeDigits('081234567890');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

    rerender(<DisplayPhoneEntry customer={null} phoneStatus={status('see_cashier', 'other')} submitPhone={submitPhone} />);
    expect(screen.getByTestId('display-phone-status')).toHaveAttribute('data-status', 'sent');
    rerender(<DisplayPhoneEntry customer={null} phoneStatus={status('looking_up')} submitPhone={submitPhone} />);
    expect(screen.getByTestId('display-phone-status')).toHaveTextContent('Looking up your number…');
    rerender(<DisplayPhoneEntry customer={null} phoneStatus={status('see_cashier')} submitPhone={submitPhone} />);
    expect(screen.getByTestId('display-phone-status')).toHaveTextContent('Please check with the cashier.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByTestId('display-phone-digits')).toHaveTextContent('08…');
  });

  it('a silent till (cashier off the sale screen) ends the wait after 8 s with the neutral message', () => {
    render(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={vi.fn().mockReturnValue('r1')} />);
    fireEvent.click(screen.getByTestId('display-phone-cta'));
    typeDigits('081234567890');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    act(() => { vi.advanceTimersByTime(PHONE_REPLY_TIMEOUT_MS - 1); });
    expect(screen.getByTestId('display-phone-status')).toHaveTextContent('Sending your number to the cashier…');
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByTestId('display-phone-status')).toHaveTextContent('Please check with the cashier.');
    expect(screen.getByTestId('display-phone-status')).toHaveAttribute('data-status', 'timed_out');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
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

  it('invites a customer with no member attached to join, with the programme rules and a stamp card', () => {
    render(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={vi.fn()} />);
    const invite = screen.getByTestId('display-join-invite');
    expect(invite).toHaveTextContent('Not a member yet? Join for free');
    expect(screen.getByTestId('display-join-rules')).toHaveTextContent(/1 point every Rp 50[.,]000\. 10 points = a Rp 30[.,]000 voucher\./);
    expect(screen.getByTestId('display-join-stamps').children).toHaveLength(10);
    expect(invite).toHaveTextContent('Already a member? Enter your number to earn points.');
  });

  it('follows the programme settings sent by the till, and drops the drawn card when too long', () => {
    const { rerender } = render(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={vi.fn()}
      program={{ trancheAmount: 40000, pointsPerVoucher: 8, voucherValue: 25000 }} />);
    expect(screen.getByTestId('display-join-rules')).toHaveTextContent(/1 point every Rp 40[.,]000\. 8 points = a Rp 25[.,]000 voucher\./);
    expect(screen.getByTestId('display-join-stamps').children).toHaveLength(8);
    rerender(<DisplayPhoneEntry customer={null} phoneStatus={null} submitPhone={vi.fn()}
      program={{ trancheAmount: 40000, pointsPerVoucher: 20, voucherValue: 25000 }} />);
    expect(screen.queryByTestId('display-join-stamps')).not.toBeInTheDocument();
    expect(screen.getByTestId('display-phone-cta')).toBeInTheDocument();
  });

  it('never invites an attached member to join', () => {
    render(<DisplayPhoneEntry customer={{ name: 'Dewi', loyalty: { points: 0, to_next: 5000 } }} phoneStatus={null} submitPhone={vi.fn()} />);
    expect(screen.queryByTestId('display-join-invite')).not.toBeInTheDocument();
  });

  it('greets without figures for a customer outside the programme', () => {
    render(<DisplayPhoneEntry customer={{ name: 'Budi', loyalty: null }} phoneStatus={null} submitPhone={vi.fn()} />);
    expect(screen.getByTestId('display-loyalty-greeting')).toHaveTextContent('Hi Budi');
    expect(screen.queryByTestId('display-loyalty-points')).not.toBeInTheDocument();
  });
});
