/// <reference types="@testing-library/jest-dom" />
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CustomerAttachModal } from '../CustomerAttachModal';

afterEach(cleanup);
const props = { open: true, onClose: vi.fn(), onSelect: vi.fn() };

describe('CustomerAttachModal — failures are visible', () => {
  it('a failed search shows an error and never offers to create a duplicate', async () => {
    const searchFn = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue([]);
    render(<CustomerAttachModal {...props} searchFn={searchFn} createFn={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Search customer'), { target: { value: 'Ayu' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Customer search failed');
    expect(screen.queryByText(/as new customer/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/as new customer/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('typing again or re-rendering after a failure does not bring the create button back', async () => {
    const view = (searchFn: () => Promise<never>) => <CustomerAttachModal {...props} searchFn={searchFn} createFn={vi.fn()} />;
    const { rerender } = render(view(() => Promise.reject(new Error('down'))));
    fireEvent.change(screen.getByLabelText('Search customer'), { target: { value: 'Ayu' } });
    await screen.findByRole('alert');
    rerender(view(() => Promise.reject(new Error('down'))));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search customer'), { target: { value: 'Ayun' } });
    expect(screen.queryByText(/as new customer/)).not.toBeInTheDocument();
  });

  it('a failed creation tells the cashier to search first', async () => {
    render(<CustomerAttachModal {...props} initialPhone="0812" searchFn={vi.fn()} createFn={vi.fn().mockRejectedValue(new Error('x'))} />);
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Ayu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Customer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('may already exist');
    expect(props.onSelect).not.toHaveBeenCalled();
  });
});
