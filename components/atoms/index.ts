/**
 * @fileoverview Atoms barrel — the indivisible building blocks of the UI.
 *
 * Layering rule: an atom may import design tokens, `lucide-react` icons and the
 * theme hook. An atom must never import a molecule, an organism, a service or a
 * domain hook. If a component needs two atoms, it is a molecule.
 *
 * @module components/atoms
 */

export * from './Avatar';
export * from './Badge';
export * from './Button';
export * from './CloseButton';
export * from './Divider';
export * from './Heading';
export * from './IconButton';
export * from './Input';
export * from './ProgressBar';
export * from './Spinner';
export * from './Surface';
export * from './Text';
export * from './TextArea';
export * from './VisuallyHidden';
