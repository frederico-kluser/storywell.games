/**
 * @fileoverview FormField molecule — label + control + hint + error, correctly wired.
 *
 * Every hand-rolled field in the app pairs a `<label>` with an input without an
 * `htmlFor`/`id` link and renders errors as loose text. This molecule generates
 * the ids, wires `aria-describedby` / `aria-invalid`, and announces errors via a
 * live region.
 *
 * @module components/molecules/FormField
 */

import React, { useId } from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { Text, VisuallyHidden } from '../../atoms';

export interface FormFieldRenderProps {
	/** `id` to put on the control. */
	id: string;
	/** Value for the control's `aria-describedby`. */
	describedBy?: string;
	/** Whether the field is currently invalid. */
	invalid: boolean;
}

export interface FormFieldProps {
	/** Visible label text. */
	label: string;
	/**
	 * The control. Either a plain node (the ids are then applied by the caller)
	 * or a render function that receives the generated wiring.
	 */
	children: React.ReactNode | ((props: FormFieldRenderProps) => React.ReactNode);
	/** Helper text shown below the control while there is no error. */
	hint?: string;
	/** Error message. Its presence marks the field invalid. */
	error?: string;
	/** Marks the field as required and renders the asterisk. */
	required?: boolean;
	/** Explicit control id. Generated when omitted. */
	htmlFor?: string;
	/** Hides the label visually while keeping it for assistive tech. */
	hideLabel?: boolean;
	className?: string;
}

export const FormField: React.FC<FormFieldProps> = ({
	label,
	children,
	hint,
	error,
	required = false,
	htmlFor,
	hideLabel = false,
	className = '',
}: FormFieldProps) => {
	const colors = useColorsSafe();
	const generatedId = useId();
	const fieldId = htmlFor ?? `field-${generatedId}`;
	// The error replaces the hint below, so the hint only owns an id while it is
	// actually rendered. Listing an id with no element makes `aria-describedby`
	// point at nothing and the description silently disappears.
	const showHint = Boolean(hint) && !error;
	const hintId = showHint ? `${fieldId}-hint` : undefined;
	const errorId = error ? `${fieldId}-error` : undefined;
	const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
	const invalid = Boolean(error);

	const labelContent = (
		<>
			{label}
			{required && (
				<span aria-hidden="true" style={{ color: colors.danger }}>
					{' *'}
				</span>
			)}
		</>
	);

	return (
		<div className={`flex flex-col gap-1.5 ${className}`.trim()}>
			{hideLabel ? (
				// Not `sr-only`: Tailwind is loaded from a CDN here, so the class is
				// not guaranteed to exist and the label would show. VisuallyHidden
				// carries the clip-rect recipe inline for exactly this case.
				<VisuallyHidden as="label" htmlFor={fieldId}>
					{labelContent}
				</VisuallyHidden>
			) : (
				<label
					htmlFor={fieldId}
					className="text-xs font-bold uppercase tracking-widest"
					style={{ color: colors.textSecondary }}
				>
					{labelContent}
				</label>
			)}

			{typeof children === 'function' ? children({ id: fieldId, describedBy, invalid }) : children}

			{error ? (
				<Text id={errorId} role="alert" tone="danger" size="xs" as="span">
					{error}
				</Text>
			) : showHint ? (
				<Text id={hintId} tone="secondary" size="xs" as="span">
					{hint}
				</Text>
			) : null}
		</div>
	);
};
