import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Edit3 } from 'lucide-react';
import { OptionCard } from '../../../components/molecules/OptionCard';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('OptionCard', () => {
	it('renders the title and description', () => {
		render(<OptionCard title="Edit narrative style" description="Adjust tone presets" />);
		expect(screen.getByText('Edit narrative style')).toBeInTheDocument();
		expect(screen.getByText('Adjust tone presets')).toBeInTheDocument();
	});

	it('emits onSelect', () => {
		const onSelect = jest.fn();
		render(<OptionCard title="Pick" onSelect={onSelect} />);
		fireEvent.click(screen.getByRole('button'));
		expect(onSelect).toHaveBeenCalledTimes(1);
	});

	it('reports selection through aria-pressed and shows a check', () => {
		const { container } = render(<OptionCard title="Pick" selected />);
		expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
		expect(container.querySelectorAll('svg').length).toBeGreaterThan(0);
	});

	it('can hide the check mark', () => {
		const { container } = render(<OptionCard title="Pick" selected showCheck={false} />);
		expect(container.querySelectorAll('svg')).toHaveLength(0);
	});

	it('highlights the selected card with the accent background', () => {
		render(<OptionCard title="Pick" selected />);
		expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.backgroundAccent });
	});

	it('explains why it is disabled', () => {
		const onSelect = jest.fn();
		render(<OptionCard title="Pick" onSelect={onSelect} disabled disabledReason="Story already started" />);
		const button = screen.getByRole('button');
		expect(button).toBeDisabled();
		expect(button).toHaveAttribute('title', 'Story already started');
		fireEvent.click(button);
		expect(onSelect).not.toHaveBeenCalled();
	});

	it('renders an icon, trailing content and children', () => {
		render(
			<OptionCard title="Pick" icon={Edit3} trailing={<span>trail</span>}>
				<span>extra</span>
			</OptionCard>
		);
		expect(screen.getByText('trail')).toBeInTheDocument();
		expect(screen.getByText('extra')).toBeInTheDocument();
	});
});
