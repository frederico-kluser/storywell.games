import React from 'react';
import { render, screen } from '@testing-library/react';
import { Heart } from 'lucide-react';
import { StatBar, deriveStatTone } from '../../../components/molecules/StatBar';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('deriveStatTone', () => {
	it('maps the fill ratio to a semantic tone', () => {
		expect(deriveStatTone(10, 100)).toBe('danger');
		expect(deriveStatTone(40, 100)).toBe('warning');
		expect(deriveStatTone(90, 100)).toBe('success');
	});

	it('treats a non-positive max as danger', () => {
		expect(deriveStatTone(10, 0)).toBe('danger');
	});
});

describe('StatBar', () => {
	it('renders the label, the readout and the bar', () => {
		render(<StatBar label="HP" value={30} max={50} />);
		expect(screen.getByText('HP')).toBeInTheDocument();
		expect(screen.getByText('30 / 50')).toBeInTheDocument();
		expect(screen.getByRole('progressbar', { name: 'HP' })).toHaveAttribute('aria-valuenow', '30');
	});

	it('appends a unit to the readout', () => {
		render(<StatBar label="Fuel" value={20} max={100} unit="%" />);
		expect(screen.getByText('20% / 100%')).toBeInTheDocument();
	});

	it('can hide the numbers', () => {
		render(<StatBar label="HP" value={30} max={50} showNumbers={false} />);
		expect(screen.queryByText('30 / 50')).not.toBeInTheDocument();
	});

	it('derives the danger tone when the value is low', () => {
		const { container } = render(<StatBar label="HP" value={5} max={100} />);
		const fill = container.querySelector('[role="progressbar"] > div') as HTMLElement;
		expect(fill).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.danger });
	});

	it('honours an explicit tone and renders an icon', () => {
		const { container } = render(<StatBar label="HP" value={5} max={100} tone="success" icon={Heart} />);
		const fill = container.querySelector('[role="progressbar"] > div') as HTMLElement;
		expect(fill).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.success });
		expect(container.querySelector('svg')).toBeTruthy();
	});
});
