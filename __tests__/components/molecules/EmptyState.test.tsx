import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { BookOpen } from 'lucide-react';
import { EmptyState } from '../../../components/molecules/EmptyState';

describe('EmptyState', () => {
	it('renders as a status region with a heading', () => {
		render(<EmptyState title="No stories yet" description="Create your first adventure." />);
		expect(screen.getByRole('status')).toBeInTheDocument();
		expect(screen.getByRole('heading', { level: 3, name: 'No stories yet' })).toBeInTheDocument();
		expect(screen.getByText('Create your first adventure.')).toBeInTheDocument();
	});

	it('renders the call to action only when both label and handler are given', () => {
		const onAction = jest.fn();
		const { rerender } = render(<EmptyState title="Empty" actionLabel="Create" />);
		expect(screen.queryByRole('button')).not.toBeInTheDocument();

		rerender(<EmptyState title="Empty" actionLabel="Create" onAction={onAction} />);
		fireEvent.click(screen.getByRole('button', { name: 'Create' }));
		expect(onAction).toHaveBeenCalledTimes(1);
	});

	it('accepts a custom icon and custom children', () => {
		const { container } = render(
			<EmptyState title="Empty" icon={BookOpen}>
				<span>custom</span>
			</EmptyState>
		);
		expect(container.querySelector('svg')).toBeTruthy();
		expect(screen.getByText('custom')).toBeInTheDocument();
	});
});
