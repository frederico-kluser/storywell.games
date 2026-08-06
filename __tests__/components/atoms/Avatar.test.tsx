import React from 'react';
import { render, screen } from '@testing-library/react';
import { Avatar, resolveAvatarSrc } from '../../../components/atoms/Avatar';

describe('resolveAvatarSrc', () => {
	it('returns null for missing or blank values', () => {
		expect(resolveAvatarSrc(undefined)).toBeNull();
		expect(resolveAvatarSrc(null)).toBeNull();
		expect(resolveAvatarSrc('')).toBeNull();
		expect(resolveAvatarSrc('   ')).toBeNull();
	});

	it('passes through a complete data URL untouched', () => {
		const url = 'data:image/jpeg;base64,AAAA';
		expect(resolveAvatarSrc(url)).toBe(url);
	});

	// Regression: everything that was not a `data:` URL used to be treated as a
	// bare base64 payload, so the legacy `avatarUrl` field (DALL-E links, still
	// read by ChatBubble, StoryCard and App) came back as
	// `data:image/png;base64,https://…` — a broken image with no console error.
	it.each([
		['a data URL', 'data:image/jpeg;base64,AAAA'],
		['an https URL', 'https://cdn.example.com/a.png'],
		['an http URL', 'http://cdn.example.com/a.png'],
		['an object URL', 'blob:http://localhost:3000/9b1d-4c2f'],
	])('passes %s through untouched', (_label, value) => {
		expect(resolveAvatarSrc(value)).toBe(value);
	});

	it('matches the scheme case-insensitively', () => {
		expect(resolveAvatarSrc('HTTPS://cdn.example.com/a.png')).toBe('HTTPS://cdn.example.com/a.png');
	});

	it('prefixes a bare base64 payload with the png data URL header', () => {
		expect(resolveAvatarSrc('AAAA')).toBe('data:image/png;base64,AAAA');
	});

	it('honours a custom mime type', () => {
		expect(resolveAvatarSrc('AAAA', 'image/webp')).toBe('data:image/webp;base64,AAAA');
	});
});

describe('Avatar', () => {
	it('renders the portrait when a payload is provided', () => {
		render(<Avatar src="AAAA" name="Kael" />);
		const img = screen.getByRole('img', { name: 'Kael avatar' });
		expect(img).toHaveAttribute('src', 'data:image/png;base64,AAAA');
	});

	it('renders a remote portrait without mangling it', () => {
		render(<Avatar src="https://cdn.example.com/kael.png" name="Kael" />);
		expect(screen.getByRole('img', { name: 'Kael avatar' })).toHaveAttribute(
			'src',
			'https://cdn.example.com/kael.png'
		);
	});

	it('accepts the legacy url field explicitly and prefers src over it', () => {
		const { rerender } = render(<Avatar url="https://cdn.example.com/legacy.png" name="Kael" />);
		expect(screen.getByRole('img', { name: 'Kael avatar' })).toHaveAttribute(
			'src',
			'https://cdn.example.com/legacy.png'
		);

		rerender(<Avatar src="AAAA" url="https://cdn.example.com/legacy.png" name="Kael" />);
		expect(screen.getByRole('img', { name: 'Kael avatar' })).toHaveAttribute('src', 'data:image/png;base64,AAAA');
	});

	it('falls back to the url when src is empty', () => {
		render(<Avatar src="" url="https://cdn.example.com/legacy.png" name="Kael" />);
		expect(screen.getByRole('img', { name: 'Kael avatar' })).toHaveAttribute(
			'src',
			'https://cdn.example.com/legacy.png'
		);
	});

	it('prefers an explicit alt text', () => {
		render(<Avatar src="AAAA" alt="Portrait of the hero" />);
		expect(screen.getByAltText('Portrait of the hero')).toBeInTheDocument();
	});

	it('falls back to the User icon when there is no portrait', () => {
		render(<Avatar name="Kael" />);
		expect(screen.getByRole('img', { name: 'Kael avatar' })).toBeInTheDocument();
		expect(screen.queryByRole('img', { name: 'Kael avatar' })?.tagName.toLowerCase()).toBe('svg');
	});

	it('can show the initial instead of the icon', () => {
		render(<Avatar name="Kael" showInitial />);
		expect(screen.getByText('K')).toBeInTheDocument();
	});

	it('applies the requested size and shape', () => {
		const { container } = render(<Avatar size="xl" shape="circle" />);
		expect(container.firstChild).toHaveClass('w-20', 'h-20', 'rounded-full');
	});

	it('can drop the border', () => {
		const { container } = render(<Avatar bordered={false} />);
		expect(container.firstChild).toHaveStyle({ borderWidth: '0px' });
	});
});
