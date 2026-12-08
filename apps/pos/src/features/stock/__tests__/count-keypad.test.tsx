// Clavier de comptage posé à côté de la liste (demande de Mamat du 2026-12-08).
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CountKeypad, useCountCursor, type CountField } from '../components/CountKeypad';

const ORDER: CountField[] = [
  { key: 'a:remaining', label: 'Croissant — remaining' },
  { key: 'a:waste', label: 'Croissant — waste', skip: true },
  { key: 'b:remaining', label: 'Baguette — remaining' },
  { key: 'b:waste', label: 'Baguette — waste', skip: true },
];

function Harness() {
  const [values, setValues] = useState<Record<string, string>>({ 'a:waste': '0', 'b:waste': '0' });
  const cursor = useCountCursor(ORDER);
  const value = cursor.activeKey === null ? '' : values[cursor.activeKey] ?? '';
  return (
    <>
      {ORDER.map((field) => (
        <input key={field.key} ref={cursor.register(field.key)} aria-label={field.label} inputMode="none"
          value={values[field.key] ?? ''} onFocus={() => cursor.onFocus(field.key)}
          onChange={(event) => setValues((v) => ({ ...v, [field.key]: event.target.value }))} />
      ))}
      <CountKeypad label={cursor.active?.label} value={value} nextLabel={cursor.next?.label}
        onChange={(next) => {
          const key = cursor.activeKey;
          if (key !== null) setValues((v) => ({ ...v, [key]: cursor.typed(value, next) }));
        }}
        onNext={() => { if (cursor.next) cursor.activate(cursor.next.key); }} />
    </>
  );
}

describe('Count keypad beside the list', () => {
  it('stays disabled until a box is tapped', () => {
    render(<Harness />);
    expect(screen.getByText('Tap a product to count it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '5' })).toBeDisabled();
  });

  it('types into the tapped box, then Next jumps to the next product and skips waste', () => {
    render(<Harness />);
    fireEvent.focus(screen.getByLabelText('Croissant — remaining'));
    fireEvent.click(screen.getByRole('button', { name: '1' }));
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(screen.getByLabelText('Croissant — remaining')).toHaveValue('12');
    expect(screen.getByText('Next: Baguette — remaining')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByLabelText('Baguette — remaining')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: '7' }));
    expect(screen.getByLabelText('Baguette — remaining')).toHaveValue('7');
    expect(screen.getByLabelText('Croissant — remaining')).toHaveValue('12');
    expect(screen.getByRole('button', { name: 'Last product' })).toBeDisabled();
  });

  it('replaces a prefilled 0 on the first key instead of writing 05', () => {
    render(<Harness />);
    fireEvent.focus(screen.getByLabelText('Croissant — waste'));
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    expect(screen.getByLabelText('Croissant — waste')).toHaveValue('5');
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(screen.getByLabelText('Croissant — waste')).toHaveValue('52');
  });
});
