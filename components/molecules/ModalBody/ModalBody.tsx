/**
 * @fileoverview ModalBody molecule — scrollable content region of a dialog.
 *
 * @module components/molecules/ModalBody
 */

import React from 'react';

export interface ModalBodyProps extends React.HTMLAttributes<HTMLDivElement> {
	/** Padding utility class. Defaults to `p-6`; pass `''` to opt out. */
	padding?: string;
	/** Vertical rhythm between children. Defaults to `space-y-4`. */
	spacing?: string;
	/** Allows the body to scroll when the content overflows. Defaults to `true`. */
	scrollable?: boolean;
	className?: string;
	children?: React.ReactNode;
}

export const ModalBody: React.FC<ModalBodyProps> = ({
	padding = 'p-6',
	spacing = 'space-y-4',
	scrollable = true,
	className = '',
	children,
	...rest
}: ModalBodyProps) => (
	<div
		className={[padding, spacing, scrollable ? 'overflow-y-auto flex-1 min-h-0' : '', className]
			.filter(Boolean)
			.join(' ')}
		{...rest}
	>
		{children}
	</div>
);
