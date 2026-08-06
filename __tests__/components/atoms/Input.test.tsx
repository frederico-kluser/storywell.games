import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Search } from 'lucide-react';
import { Input } from '../../../components/atoms/Input';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('Input', () => {
	it('renders and forwards typing', () => {
		const onChange = jest.fn();
		render(<Input placeholder="Name" onChange={onChange} />);
		fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Kael' } });
		expect(onChange).toHaveBeenCalled();
	});

	it('uses the themed surface and border', () => {
		render(<Input placeholder="Name" />);
		expect(screen.getByPlaceholderText('Name')).toHaveStyle({
			backgroundColor: DEFAULT_THEME_COLORS.backgroundSecondary,
			borderColor: DEFAULT_THEME_COLORS.borderStrong,
		});
	});

	it('marks itself invalid with the danger colour', () => {
		render(<Input placeholder="Name" invalid />);
		const input = screen.getByPlaceholderText('Name');
		expect(input).toHaveAttribute('aria-invalid', 'true');
		expect(input).toHaveStyle({ borderColor: DEFAULT_THEME_COLORS.danger });
	});

	it('drops the retro shadow when disabled', () => {
		render(<Input placeholder="Name" disabled />);
		const input = screen.getByPlaceholderText('Name');
		expect(input).toBeDisabled();
		expect(input.style.boxShadow).toBe('');
	});

	it('renders a leading icon and reserves room for it', () => {
		const { container } = render(<Input placeholder="Search" icon={Search} />);
		expect(container.querySelector('svg')).toBeTruthy();
		expect(screen.getByPlaceholderText('Search')).toHaveClass('pl-9');
	});

	it('forwards a ref', () => {
		const ref = React.createRef<HTMLInputElement>();
		render(<Input ref={ref} />);
		expect(ref.current?.tagName).toBe('INPUT');
	});
});
