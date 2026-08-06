import React from 'react';
import { render, screen } from '@testing-library/react';
import { FormField } from '../../../components/molecules/FormField';
import { Input } from '../../../components/atoms/Input';

describe('FormField', () => {
	it('links the label to the control through the render prop', () => {
		render(
			<FormField label="API key">
				{({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} invalid={invalid} />}
			</FormField>
		);
		expect(screen.getByLabelText('API key')).toBeInTheDocument();
	});

	it('renders a hint and wires aria-describedby', () => {
		render(
			<FormField label="API key" hint="Starts with sk-">
				{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} />}
			</FormField>
		);
		const input = screen.getByLabelText('API key');
		const hint = screen.getByText('Starts with sk-');
		expect(input.getAttribute('aria-describedby')).toBe(hint.getAttribute('id'));
	});

	it('renders an error as an alert and marks the field invalid', () => {
		render(
			<FormField label="API key" error="Required" hint="Starts with sk-">
				{({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} invalid={invalid} />}
			</FormField>
		);
		const input = screen.getByLabelText('API key');
		expect(input).toHaveAttribute('aria-invalid', 'true');
		expect(screen.getByRole('alert')).toHaveTextContent('Required');
		expect(screen.queryByText('Starts with sk-')).not.toBeInTheDocument();
		// The hint is replaced by the error, so it must also drop out of the
		// description: `aria-describedby` may only name ids that exist.
		expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').getAttribute('id'));
	});

	// Regression: `hintId` used to be added to `aria-describedby` whenever a hint
	// was passed, even though the render is `error ? error : hint`, so with both
	// present the attribute pointed at an element that was never in the DOM.
	it.each([
		['error only', { error: 'Required' }],
		['hint only', { hint: 'Starts with sk-' }],
		['error and hint', { error: 'Required', hint: 'Starts with sk-' }],
	])('never points aria-describedby at a missing element (%s)', (_label, props) => {
		render(
			<FormField label="API key" {...props}>
				{({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} invalid={invalid} />}
			</FormField>
		);
		const ids = (screen.getByLabelText('API key').getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);

		expect(ids.length).toBeGreaterThan(0);
		expect(ids.filter((id) => document.getElementById(id) === null)).toEqual([]);
	});

	it('marks required fields', () => {
		render(
			<FormField label="Name" required htmlFor="name-field">
				<input id="name-field" />
			</FormField>
		);
		expect(screen.getByText('*')).toBeInTheDocument();
		expect(screen.getByLabelText(/Name/)).toHaveAttribute('id', 'name-field');
	});

	it('accepts a plain node child', () => {
		render(
			<FormField label="Name" htmlFor="plain">
				<input id="plain" />
			</FormField>
		);
		expect(screen.getByLabelText('Name')).toBeInTheDocument();
	});

	// Regression: this used to rely on Tailwind's `sr-only`, which arrives via CDN
	// here and is not guaranteed to be present — the label would then be visible.
	// The VisuallyHidden atom carries the clip-rect recipe inline for that reason.
	it('hides the label with inline styles instead of the CDN sr-only class', () => {
		render(
			<FormField label="Search" hideLabel htmlFor="search">
				<input id="search" />
			</FormField>
		);
		const label = screen.getByText('Search');

		expect(label.tagName.toLowerCase()).toBe('label');
		expect(label).toHaveAttribute('for', 'search');
		expect(label).not.toHaveClass('sr-only');
		expect(label).toHaveStyle({ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden' });
		expect(screen.getByLabelText('Search')).toHaveAttribute('id', 'search');
	});
});
