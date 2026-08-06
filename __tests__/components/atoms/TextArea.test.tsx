import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { TextArea } from '../../../components/atoms/TextArea';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('TextArea', () => {
	it('renders with four rows by default and accepts input', () => {
		const onChange = jest.fn();
		render(<TextArea placeholder="Brief" onChange={onChange} />);
		const field = screen.getByPlaceholderText('Brief');
		expect(field).toHaveAttribute('rows', '4');
		fireEvent.change(field, { target: { value: 'A dark tale' } });
		expect(onChange).toHaveBeenCalled();
	});

	it('uses themed colours', () => {
		render(<TextArea placeholder="Brief" />);
		expect(screen.getByPlaceholderText('Brief')).toHaveStyle({ color: DEFAULT_THEME_COLORS.text });
	});

	it('signals invalid state', () => {
		render(<TextArea placeholder="Brief" invalid />);
		expect(screen.getByPlaceholderText('Brief')).toHaveAttribute('aria-invalid', 'true');
	});

	it('can disable manual resizing', () => {
		render(<TextArea placeholder="Brief" noResize />);
		expect(screen.getByPlaceholderText('Brief')).toHaveClass('resize-none');
	});

	it('forwards a ref', () => {
		const ref = React.createRef<HTMLTextAreaElement>();
		render(<TextArea ref={ref} />);
		expect(ref.current?.tagName).toBe('TEXTAREA');
	});
});
