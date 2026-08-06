import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Volume2 } from 'lucide-react';
import { ToggleRow } from '../../../components/molecules/ToggleRow';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('ToggleRow', () => {
	it('exposes a switch role with the label as its accessible name', () => {
		render(<ToggleRow label="Voice tone" checked={false} onChange={jest.fn()} />);
		const toggle = screen.getByRole('switch', { name: 'Voice tone' });
		expect(toggle).toHaveAttribute('aria-checked', 'false');
	});

	it('reflects the checked state', () => {
		render(<ToggleRow label="Voice tone" checked onChange={jest.fn()} />);
		expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
	});

	it('emits the next value on click', () => {
		const onChange = jest.fn();
		const { rerender } = render(<ToggleRow label="Voice tone" checked={false} onChange={onChange} />);
		fireEvent.click(screen.getByRole('switch'));
		expect(onChange).toHaveBeenCalledWith(true);

		rerender(<ToggleRow label="Voice tone" checked onChange={onChange} />);
		fireEvent.click(screen.getByRole('switch'));
		expect(onChange).toHaveBeenLastCalledWith(false);
	});

	it('describes itself with the description line', () => {
		render(
			<ToggleRow
				label="Voice tone"
				description="Expressive voice with emotional tones"
				checked={false}
				onChange={jest.fn()}
			/>
		);
		expect(screen.getByRole('switch')).toHaveAccessibleDescription('Expressive voice with emotional tones');
	});

	// Same class as the FormField defect: an `aria-*` id naming no element makes
	// the description vanish silently. The id must only exist while the line does.
	it('never points aria-describedby at a missing element', () => {
		const { rerender } = render(<ToggleRow label="Voice tone" checked={false} onChange={jest.fn()} />);
		expect(screen.getByRole('switch')).not.toHaveAttribute('aria-describedby');

		rerender(<ToggleRow label="Voice tone" description="Emotional tones" checked={false} onChange={jest.fn()} />);
		const ids = (screen.getByRole('switch').getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);

		expect(ids).toHaveLength(1);
		expect(ids.filter((id) => document.getElementById(id) === null)).toEqual([]);
	});

	it('renders an optional icon', () => {
		const { container } = render(
			<ToggleRow label="Voice tone" icon={Volume2} checked={false} onChange={jest.fn()} />
		);
		expect(container.querySelector('svg')).toBeTruthy();
	});

	it('blocks interaction and explains why when disabled', () => {
		const onChange = jest.fn();
		render(
			<ToggleRow
				label="Voice tone"
				checked={false}
				onChange={onChange}
				disabled
				disabledReason="Requires an API key"
			/>
		);
		const toggle = screen.getByRole('switch');
		expect(toggle).toBeDisabled();
		expect(toggle).toHaveAttribute('title', 'Requires an API key');
		fireEvent.click(toggle);
		expect(onChange).not.toHaveBeenCalled();
	});

	it('uses the theme colour for the active track', () => {
		render(<ToggleRow label="Voice tone" checked onChange={jest.fn()} />);
		expect(screen.getByRole('switch')).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.buttonPrimary });
	});
});
