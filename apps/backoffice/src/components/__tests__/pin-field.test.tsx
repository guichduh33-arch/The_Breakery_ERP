// Lot F8-07 (audit Finance 2026-11-30) — le champ PIN commun des dialogues Finance.
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PIN_LENGTH, PinField } from '../PinField.js';

function Harness() {
  const [pin, setPin] = useState('');
  return (
    <label>
      Manager PIN
      <PinField value={pin} onValueChange={setPin} data-testid="pin" />
    </label>
  );
}

describe('PinField', () => {
  it('masks the input, asks for a numeric keypad and disables autofill', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Manager PIN');
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveAttribute('autocomplete', 'off');
  });

  it('caps the length at the six digits the server requires, without a minimum', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Manager PIN');
    expect(PIN_LENGTH).toBe(6);
    fireEvent.change(input, { target: { value: '12345678' } });
    expect(input).toHaveValue('123456');
    // Pas de minimum côté navigateur : la vérification appartient au serveur.
    expect(input).not.toHaveAttribute('minlength');
  });

  it('cuts to six AFTER dropping separators, so a pasted "123 456" stays whole', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Manager PIN');
    fireEvent.change(input, { target: { value: '123 456' } });
    expect(input).toHaveValue('123456');
    fireEvent.change(input, { target: { value: '123-456' } });
    expect(input).toHaveValue('123456');
  });

  it('keeps digits only', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Manager PIN');
    fireEvent.change(input, { target: { value: '12a4 5-6' } });
    expect(input).toHaveValue('12456');
  });

  it('forwards id, data-testid and aria attributes', () => {
    render(<PinField id="x-pin" value="" onValueChange={vi.fn()} data-testid="x" aria-invalid />);
    const input = screen.getByTestId('x');
    expect(input).toHaveAttribute('id', 'x-pin');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });
});
