/**
 * @fileoverview Avatar atom — character portrait with base64 resolution built in.
 *
 * The expression
 * `avatarBase64.startsWith('data:') ? avatarBase64 : \`data:image/png;base64,${avatarBase64}\``
 * was duplicated four times (ChatBubble.view, StoryCard.view, GridMap, App.tsx).
 * It now lives once, in {@link resolveAvatarSrc}, and the component falls back
 * to the `User` icon whenever there is no portrait, so no caller has to write
 * the conditional either.
 *
 * Three of those four sites also branch on the legacy `avatarUrl` field, so the
 * atom takes `src` (base64) and `url` (remote) separately and
 * {@link resolveAvatarSrc} forwards complete URLs untouched.
 *
 * @module components/atoms/Avatar
 */

import React from 'react';
import { User } from 'lucide-react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import {
	AVATAR_SIZE_CLASS,
	AvatarSizeToken,
	ICON_SIZE_CLASS,
	IconComponent,
	IconSizeToken,
} from '../../../constants/tokens';

/** Default MIME type for AI-generated portraits. */
const DEFAULT_IMAGE_MIME = 'image/png';

/**
 * Schemes that are already a usable `src` and must be forwarded verbatim.
 *
 * `avatarUrl` — the legacy field documented in `types.ts` and still read by
 * ChatBubble, StoryCard and App — holds `https://` links, and object URLs
 * arrive as `blob:`. Treating anything that is not `data:` as bare base64 made
 * `https://cdn…/a.png` come back as `data:image/png;base64,https://cdn…/a.png`:
 * a broken image, and no error anywhere.
 */
const PASSTHROUGH_SCHEMES = ['data:', 'http://', 'https://', 'blob:'];

/**
 * Normalises a stored portrait into a usable `src`.
 *
 * Accepts a complete URL (`data:`, `http://`, `https://`, `blob:`) or a bare
 * base64 payload, and returns `null` when there is nothing to show.
 *
 * @param raw - Value stored on the character (`avatarBase64` or `avatarUrl`).
 * @param mimeType - MIME type assumed for bare base64. Defaults to `image/png`.
 */
export const resolveAvatarSrc = (raw?: string | null, mimeType: string = DEFAULT_IMAGE_MIME): string | null => {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;
	// Schemes are case-insensitive; the value itself is returned unchanged.
	const lowered = trimmed.toLowerCase();
	if (PASSTHROUGH_SCHEMES.some((scheme) => lowered.startsWith(scheme))) return trimmed;
	return `data:${mimeType};base64,${trimmed}`;
};

export interface AvatarProps {
	/** Portrait, as a data URL or a bare base64 payload (`avatarBase64`). */
	src?: string | null;
	/**
	 * Remote portrait (`avatarUrl`, the legacy DALL-E field), used when `src` is
	 * empty. Declared apart from `src` so a call site holding both fields states
	 * which is which instead of leaving the atom to guess from the string.
	 */
	url?: string | null;
	/** Alternative text. Falls back to `name`, then to a generic label. */
	alt?: string;
	/** Character name — used for the alt text and the initials fallback. */
	name?: string;
	/** Size token. Defaults to `md`. */
	size?: AvatarSizeToken;
	/** Defaults to `square`, matching the retro portraits already in the app. */
	shape?: 'circle' | 'square';
	/** Draws a 2px themed border. Defaults to `true`. */
	bordered?: boolean;
	/** Border colour override; defaults to the theme's strong border. */
	borderColor?: string;
	/** Icon used when there is no portrait. Defaults to lucide's `User`. */
	fallbackIcon?: IconComponent;
	/** Shows the first letter of `name` instead of the fallback icon. */
	showInitial?: boolean;
	/** MIME type assumed for bare base64 payloads. */
	mimeType?: string;
	className?: string;
}

const FALLBACK_ICON_FOR_SIZE: Record<AvatarSizeToken, IconSizeToken> = {
	xs: 'xs',
	sm: 'md',
	md: 'lg',
	lg: 'xl',
	xl: 'xl',
};

export const Avatar: React.FC<AvatarProps> = ({
	src,
	url,
	alt,
	name,
	size = 'md',
	shape = 'square',
	bordered = true,
	borderColor,
	fallbackIcon: FallbackIcon = User,
	showInitial = false,
	mimeType,
	className = '',
}: AvatarProps) => {
	const colors = useColorsSafe();
	const resolved = resolveAvatarSrc(src, mimeType) ?? resolveAvatarSrc(url, mimeType);
	const accessibleName = alt ?? (name ? `${name} avatar` : 'Avatar');

	const containerStyle: React.CSSProperties = {
		backgroundColor: colors.backgroundAccent,
		color: colors.textSecondary,
		borderColor: bordered ? (borderColor ?? colors.borderStrong) : undefined,
		borderWidth: bordered ? 2 : 0,
		borderStyle: bordered ? 'solid' : undefined,
	};

	const shapeClass = shape === 'circle' ? 'rounded-full' : '';

	return (
		<span
			className={[
				'inline-flex items-center justify-center overflow-hidden flex-shrink-0',
				AVATAR_SIZE_CLASS[size],
				shapeClass,
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={containerStyle}
		>
			{resolved ? (
				<img src={resolved} alt={accessibleName} className="w-full h-full object-cover" />
			) : showInitial && name ? (
				<span aria-label={accessibleName} className="font-black uppercase">
					{name.charAt(0)}
				</span>
			) : (
				<FallbackIcon
					className={ICON_SIZE_CLASS[FALLBACK_ICON_FOR_SIZE[size]]}
					aria-label={accessibleName}
					role="img"
				/>
			)}
		</span>
	);
};
