/**
 * @fileoverview Molecules barrel — small compositions of atoms with one job each.
 *
 * Layering rule: a molecule may import atoms, design tokens, icons and the theme
 * hook. A molecule must never import an organism, a service, or a domain hook —
 * it receives everything it needs through props and reports back via callbacks.
 * `AudioPlayButton` is the canonical example: it renders playback state and
 * emits intents, but knows nothing about TTS.
 *
 * @module components/molecules
 */

export * from './AudioPlayButton';
export * from './ConfirmDialog';
export * from './EmptyState';
export * from './FormField';
export * from './Modal';
export * from './ModalBody';
export * from './ModalFooter';
export * from './ModalHeader';
export * from './OptionCard';
export * from './StatBar';
export * from './Toast';
export * from './ToggleRow';
