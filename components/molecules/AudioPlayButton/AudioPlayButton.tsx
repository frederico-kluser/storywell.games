/**
 * @fileoverview AudioPlayButton molecule — the control the player presses to
 * hear a piece of narration.
 *
 * **Purely presentational, on purpose.** It does not synthesise audio, does not
 * touch the network and knows nothing about TTS providers, voices or audio
 * elements. It renders a state and emits intents; the owner (a hook or an
 * organism) holds the `HTMLAudioElement` / TTS session and feeds `state` back.
 *
 * State machine expected from the owner:
 *
 * ```text
 *   idle ──onPlay──▶ loading ──▶ playing ──onPause──▶ paused ──onPlay──▶ playing
 *     ▲                 │            │                                      │
 *     └────onStop───────┴────────────┴──────────────────────────────────────┘
 *                       └──▶ error ──onPlay──▶ loading   (retry)
 * ```
 *
 * Clicking the main control emits:
 * - `idle` / `paused` / `error` → `onPlay()`
 * - `loading`                   → nothing (the control is busy)
 * - `playing`                   → `onPause()` when provided, otherwise `onStop()`
 *
 * The `error` state is **rendered, not whispered**: the message appears on screen
 * inside a `role="alert"` element. A silent failure — the exact defect already
 * found and fixed in `components/VoiceInput.tsx` — is therefore impossible here,
 * even when the owner forgets to pass `errorMessage`.
 *
 * @module components/molecules/AudioPlayButton
 */

import React from 'react';
import { AlertCircle, Pause, Play, Square } from 'lucide-react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import {
	DISABLED_CLASS,
	FOCUS_RING_CLASS,
	ICON_SIZE_CLASS,
	IconSizeToken,
	RADIUS,
	retroShadow,
} from '../../../constants/tokens';
import { Spinner, Text, VisuallyHidden } from '../../atoms';

/** Explicit playback states. There is no implicit "maybe playing". */
export type AudioPlayState = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export type AudioPlayButtonSize = 'sm' | 'md' | 'lg';
export type AudioPlayButtonVariant = 'solid' | 'outline' | 'ghost';

export interface AudioPlayButtonProps {
	/** Current playback state, owned by the caller. */
	state: AudioPlayState;
	/** Requested when the user wants audio to start (or restart after an error). */
	onPlay: () => void;
	/** Requested when the user pauses. Omit it if the source cannot be paused. */
	onPause?: () => void;
	/** Requested when the user stops. Required when `showStop` is set. */
	onStop?: () => void;
	/** Renders a secondary stop control next to the main one. */
	showStop?: boolean;
	/** Control size. Defaults to `md`. */
	size?: AudioPlayButtonSize;
	/** Visual weight. Defaults to `outline`. */
	variant?: AudioPlayButtonVariant;
	/** Blocks interaction (e.g. no API key, voice disabled). */
	disabled?: boolean;
	/**
	 * Why the control is disabled. Surfaced as the `title` and appended to the
	 * accessible name, so the reason is never invisible to a screen reader.
	 */
	disabledReason?: string;
	/**
	 * Detail rendered visibly (and announced as an alert) when `state === 'error'`.
	 * Defaults to {@link DEFAULT_AUDIO_ERROR_MESSAGE} so the failure is never silent.
	 */
	errorMessage?: string;
	/** Optional visible caption next to the icon. */
	children?: React.ReactNode;
	/**
	 * Accessible names per state. Override to translate.
	 * Defaults to English labels.
	 */
	labels?: Partial<Record<AudioPlayState, string>>;
	/** Accessible name of the stop control. */
	stopLabel?: string;
	/** Rounds the control fully. Defaults to `true`. */
	rounded?: boolean;
	className?: string;
	/** Forwarded to the main control, for tests and analytics. */
	'data-testid'?: string;
}

/** Default, English accessible names per state. */
export const DEFAULT_AUDIO_PLAY_LABELS: Record<AudioPlayState, string> = {
	idle: 'Play audio',
	loading: 'Loading audio',
	playing: 'Pause audio',
	paused: 'Resume audio',
	error: 'Retry audio playback',
};

/**
 * Shown when the owner reports `error` without an `errorMessage`. Pass
 * `errorMessage` to translate it or to explain the actual cause.
 */
export const DEFAULT_AUDIO_ERROR_MESSAGE = 'Audio playback failed';

const ICON_FOR_SIZE: Record<AudioPlayButtonSize, IconSizeToken> = {
	sm: 'md',
	md: 'lg',
	lg: 'xl',
};

const PADDING_CLASS: Record<AudioPlayButtonSize, string> = {
	sm: 'p-1.5',
	md: 'p-2',
	lg: 'p-3',
};

export const AudioPlayButton: React.FC<AudioPlayButtonProps> = ({
	state,
	onPlay,
	onPause,
	onStop,
	showStop = false,
	size = 'md',
	variant = 'outline',
	disabled = false,
	disabledReason,
	errorMessage,
	children,
	labels,
	stopLabel = 'Stop audio',
	rounded = true,
	className = '',
	'data-testid': dataTestId,
}: AudioPlayButtonProps) => {
	const colors = useColorsSafe();

	const isLoading = state === 'loading';
	const isError = state === 'error';
	const isPlaying = state === 'playing';
	const isDisabled = disabled || isLoading;

	const baseLabel = labels?.[state] ?? DEFAULT_AUDIO_PLAY_LABELS[state];
	const accessibleName = [baseLabel, disabled && disabledReason ? `(${disabledReason})` : '']
		.filter(Boolean)
		.join(' ');

	const iconSize = ICON_SIZE_CLASS[ICON_FOR_SIZE[size]];
	const accent = isError ? colors.danger : isPlaying ? colors.success : colors.textAccent;

	const variantStyle: React.CSSProperties = (() => {
		switch (variant) {
			case 'solid':
				return {
					backgroundColor: accent,
					color: colors.background,
					borderColor: colors.borderStrong,
					borderWidth: 2,
					borderStyle: 'solid',
				};
			case 'ghost':
				return { backgroundColor: 'transparent', color: accent, borderWidth: 0 };
			case 'outline':
			default:
				return {
					backgroundColor: 'transparent',
					color: accent,
					borderColor: accent,
					borderWidth: 2,
					borderStyle: 'solid',
				};
		}
	})();

	const handleClick = () => {
		if (isDisabled) return;

		if (isPlaying) {
			if (onPause) {
				onPause();
			} else {
				onStop?.();
			}
			return;
		}

		// idle, paused and error all mean "the user wants to hear it".
		onPlay();
	};

	const renderIcon = () => {
		if (isLoading) {
			return <Spinner size={ICON_FOR_SIZE[size]} color={variantStyle.color as string} decorative />;
		}
		if (isError) {
			return <AlertCircle className={iconSize} aria-hidden="true" />;
		}
		if (isPlaying) {
			return <Pause className={iconSize} aria-hidden="true" />;
		}
		return <Play className={iconSize} aria-hidden="true" />;
	};

	const controlClasses = [
		'inline-flex items-center justify-center gap-2 transition-all hover:opacity-80',
		PADDING_CLASS[size],
		rounded ? 'rounded-full' : '',
		DISABLED_CLASS,
		FOCUS_RING_CLASS,
	]
		.filter(Boolean)
		.join(' ');

	return (
		<span className={`inline-flex items-center gap-2 ${className}`.trim()}>
			<button
				type="button"
				onClick={handleClick}
				disabled={isDisabled}
				aria-label={accessibleName}
				aria-busy={isLoading || undefined}
				aria-disabled={isDisabled || undefined}
				title={disabled && disabledReason ? disabledReason : baseLabel}
				data-state={state}
				data-testid={dataTestId}
				className={controlClasses}
				style={{
					...variantStyle,
					borderRadius: rounded ? RADIUS.full : RADIUS.none,
					boxShadow: isDisabled || variant === 'ghost' ? undefined : retroShadow(colors.shadow, 'sm'),
				}}
			>
				{renderIcon()}
				{children}
			</button>

			{showStop && (
				<button
					type="button"
					onClick={() => onStop?.()}
					disabled={disabled || state === 'idle' || state === 'error'}
					aria-label={stopLabel}
					title={stopLabel}
					className={controlClasses}
					style={{
						...variantStyle,
						borderRadius: rounded ? RADIUS.full : RADIUS.none,
						boxShadow: undefined,
					}}
				>
					<Square className={iconSize} aria-hidden="true" />
				</button>
			)}

			{/* Errors are shown, never swallowed — sighted users see them too. */}
			{isError && (
				<Text as="span" role="alert" tone="danger" size="xs" weight="bold" className="min-w-0">
					{errorMessage ?? DEFAULT_AUDIO_ERROR_MESSAGE}
				</Text>
			)}

			{/* State changes announced without taking layout space. */}
			<VisuallyHidden aria-live="polite">{baseLabel}</VisuallyHidden>
		</span>
	);
};
