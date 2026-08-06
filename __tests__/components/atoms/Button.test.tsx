import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Star } from 'lucide-react';
import { Button } from '../../../components/atoms/Button';
import { ThemeColorsProvider } from '../../../hooks/useThemeColors';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('Button', () => {
	it('renders its children and defaults to type=button', () => {
		render(<Button>Start</Button>);
		const button = screen.getByRole('button', { name: 'Start' });
		expect(button).toBeInTheDocument();
		expect(button).toHaveAttribute('type', 'button');
	});

	it('calls onClick when pressed', () => {
		const onClick = jest.fn();
		render(<Button onClick={onClick}>Go</Button>);
		fireEvent.click(screen.getByRole('button'));
		expect(onClick).toHaveBeenCalledTimes(1);
	});

	it('does not call onClick when disabled', () => {
		const onClick = jest.fn();
		render(
			<Button onClick={onClick} disabled>
				Go
			</Button>
		);
		fireEvent.click(screen.getByRole('button'));
		expect(onClick).not.toHaveBeenCalled();
		expect(screen.getByRole('button')).toBeDisabled();
	});

	it('shows a spinner, sets aria-busy and blocks clicks while loading', () => {
		const onClick = jest.fn();
		render(
			<Button onClick={onClick} loading>
				Saving
			</Button>
		);
		const button = screen.getByRole('button');
		expect(button).toHaveAttribute('aria-busy', 'true');
		expect(button).toBeDisabled();
		expect(button.querySelector('.animate-spin')).toBeTruthy();
		fireEvent.click(button);
		expect(onClick).not.toHaveBeenCalled();
	});

	it.each([
		['primary', DEFAULT_THEME_COLORS.buttonPrimary],
		['secondary', DEFAULT_THEME_COLORS.buttonSecondary],
		['danger', DEFAULT_THEME_COLORS.danger],
	] as const)('applies the %s variant background from the theme', (variant, expected) => {
		render(<Button variant={variant}>X</Button>);
		expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: expected });
	});

	it('renders the ghost variant without a retro shadow', () => {
		render(<Button variant="ghost">X</Button>);
		expect(screen.getByRole('button').style.boxShadow).toBe('');
	});

	it('applies the retro shadow for elevated variants', () => {
		render(<Button shadow="lg">X</Button>);
		expect(screen.getByRole('button').style.boxShadow).toContain('12px 12px 0px');
	});

	it('renders an icon on either side', () => {
		const { container, rerender } = render(
			<Button icon={Star} iconPosition="left">
				Left
			</Button>
		);
		expect(container.querySelector('svg')).toBeTruthy();
		rerender(
			<Button icon={Star} iconPosition="right">
				Right
			</Button>
		);
		expect(container.querySelector('svg')).toBeTruthy();
	});

	it('stretches when fullWidth is set and forwards className', () => {
		render(<Button fullWidth className="custom-class" />);
		expect(screen.getByRole('button')).toHaveClass('w-full', 'custom-class');
	});

	it('forwards a ref to the underlying button', () => {
		const ref = React.createRef<HTMLButtonElement>();
		render(<Button ref={ref}>Ref</Button>);
		expect(ref.current?.tagName).toBe('BUTTON');
	});

	it('follows the palette provided by ThemeColorsProvider', () => {
		render(
			<ThemeColorsProvider initialColors={{ ...DEFAULT_THEME_COLORS, buttonPrimary: '#ff0000' }}>
				<Button>Themed</Button>
			</ThemeColorsProvider>
		);
		expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: '#ff0000' });
	});

	it('matches the snapshot', () => {
		const { container } = render(<Button icon={Star}>Snapshot</Button>);
		expect(container.firstChild).toMatchSnapshot();
	});
});
