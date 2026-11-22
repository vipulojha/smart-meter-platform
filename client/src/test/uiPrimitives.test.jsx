// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import EmptyState from '../components/ui/EmptyState';
import DataTable from '../components/ui/DataTable';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import UploadProgress from '../components/upload/UploadProgress';

describe('EmptyState', () => {
  it('renders a supplied action node', () => {
    render(
      <EmptyState
        title="No datasets"
        description="Upload a file to begin."
        action={<a href="/upload">Upload dataset</a>}
      />,
    );

    expect(screen.getByText('No datasets')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Upload dataset' })).toHaveAttribute('href', '/upload');
  });

  it('runs onAction for the actionLabel shortcut', async () => {
    const onAction = vi.fn();
    render(<EmptyState title="Empty" description="Nothing here." actionLabel="Retry" onAction={onAction} />);

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});

describe('DataTable', () => {
  it('renders the empty state instead of crashing when rows is null', () => {
    render(<DataTable columns={[]} rows={null} emptyTitle="No rows returned" />);

    expect(screen.getByText('No rows returned')).toBeInTheDocument();
  });
});

describe('UploadProgress', () => {
  it('clamps progress above 100 and below 0', () => {
    const { container, rerender } = render(<UploadProgress progress={140} />);
    expect(container.querySelector('progress')).toHaveValue(100);

    rerender(<UploadProgress progress={-20} />);
    expect(container.querySelector('progress')).toHaveValue(0);
  });

  it('shows the clamped rounded percentage', () => {
    render(<UploadProgress progress={42.6} />);

    expect(screen.getByText('43%')).toBeInTheDocument();
  });
});

describe('ConfirmDialog', () => {
  it('confirms the action through an accessible dialog', async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Delete visual?"
        description="This cannot be undone."
        confirmLabel="Delete visual"
        destructive
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole('dialog')).toHaveAccessibleName('Delete visual?');
    await userEvent.click(screen.getByRole('button', { name: 'Delete visual' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
