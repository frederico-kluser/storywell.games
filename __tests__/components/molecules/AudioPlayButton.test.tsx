import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import {
	AudioPlayButton,
	AudioPlayState,
	DEFAULT_AUDIO_ERROR_MESSAGE,
	DEFAULT_AUDIO_PLAY_LABELS,
} from '../../../components/molecules/AudioPlayButton';

const getControl = () => screen.getAllByRole('button')[0];

describe('AudioPlayButton', () => {
	const noop = jest.fn();

	beforeEach(() => jest.clearAllMocks());

	describe('accessible naming per state', () => {
		it.each(['idle', 'loading', 'playing', 'paused', 'error'] as AudioPlayState[])(
			'labels the %s state',
			(state) => {
				render(<AudioPlayButton state={state} onPlay={noop} onPause={noop} />);
				expect(getControl()).toHaveAttribute('aria-label', DEFAULT_AUDIO_PLAY_LABELS[state]);
			}
		);

		it('accepts translated labels', () => {
			render(
				<AudioPlayButton state="idle" onPlay={noop} labels={{ idle: 'Ouvir narração' }} />
			);
			expect(screen.getByRole('button', { name: 'Ouvir narração' })).toBeInTheDocument();
		});

		it('exposes the state as a data attribute for styling and tests', () => {
			render(<AudioPlayButton state="playing" onPlay={noop} onPause={noop} />);
			expect(getControl()).toHaveAttribute('data-state', 'playing');
		});
	});

	describe('intents', () => {
		it.each(['idle', 'paused', 'error'] as AudioPlayState[])('emits onPlay from the %s state', (state) => {
			const onPlay = jest.fn();
			render(<AudioPlayButton state={state} onPlay={onPlay} />);
			fireEvent.click(getControl());
			expect(onPlay).toHaveBeenCalledTimes(1);
		});

		it('emits onPause while playing', () => {
			const onPlay = jest.fn();
			const onPause = jest.fn();
			render(<AudioPlayButton state="playing" onPlay={onPlay} onPause={onPause} />);
			fireEvent.click(getControl());
			expect(onPause).toHaveBeenCalledTimes(1);
			expect(onPlay).not.toHaveBeenCalled();
		});

		it('falls back to onStop while playing when the source cannot be paused', () => {
			const onStop = jest.fn();
			render(<AudioPlayButton state="playing" onPlay={noop} onStop={onStop} />);
			fireEvent.click(getControl());
			expect(onStop).toHaveBeenCalledTimes(1);
		});

		it('emits nothing while loading', () => {
			const onPlay = jest.fn();
			render(<AudioPlayButton state="loading" onPlay={onPlay} />);
			fireEvent.click(getControl());
			expect(onPlay).not.toHaveBeenCalled();
		});
	});

	describe('busy and disabled states', () => {
		it('marks itself busy and disabled while loading', () => {
			render(<AudioPlayButton state="loading" onPlay={noop} />);
			const control = getControl();
			expect(control).toHaveAttribute('aria-busy', 'true');
			expect(control).toBeDisabled();
		});

		it('renders a spinner while loading', () => {
			const { container } = render(<AudioPlayButton state="loading" onPlay={noop} />);
			expect(container.querySelector('.animate-spin')).toBeTruthy();
		});

		it('surfaces the disabled reason in the title and the accessible name', () => {
			render(
				<AudioPlayButton state="idle" onPlay={noop} disabled disabledReason="No API key configured" />
			);
			const control = getControl();
			expect(control).toBeDisabled();
			expect(control).toHaveAttribute('title', 'No API key configured');
			expect(control).toHaveAccessibleName('Play audio (No API key configured)');
		});

		it('does not emit onPlay when disabled', () => {
			const onPlay = jest.fn();
			render(<AudioPlayButton state="idle" onPlay={onPlay} disabled />);
			fireEvent.click(getControl());
			expect(onPlay).not.toHaveBeenCalled();
		});
	});

	describe('stop control', () => {
		it('is hidden by default', () => {
			render(<AudioPlayButton state="playing" onPlay={noop} onPause={noop} />);
			expect(screen.getAllByRole('button')).toHaveLength(1);
		});

		it('emits onStop when shown and pressed', () => {
			const onStop = jest.fn();
			render(<AudioPlayButton state="playing" onPlay={noop} onPause={noop} onStop={onStop} showStop />);
			fireEvent.click(screen.getByRole('button', { name: 'Stop audio' }));
			expect(onStop).toHaveBeenCalledTimes(1);
		});

		it('is disabled while there is nothing to stop', () => {
			render(<AudioPlayButton state="idle" onPlay={noop} onStop={noop} showStop />);
			expect(screen.getByRole('button', { name: 'Stop audio' })).toBeDisabled();
		});
	});

	describe('error state', () => {
		it('renders the error message visibly, as an alert', () => {
			render(
				<AudioPlayButton state="error" onPlay={noop} errorMessage="Voice synthesis failed" />
			);
			const alert = screen.getByRole('alert');
			expect(alert).toHaveTextContent('Voice synthesis failed');
			expect(alert).toBeVisible();
			expect(screen.getByText('Voice synthesis failed')).toBe(alert);
		});

		it('never fails silently: falls back to a default message', () => {
			render(<AudioPlayButton state="error" onPlay={noop} />);
			expect(screen.getByRole('alert')).toHaveTextContent(DEFAULT_AUDIO_ERROR_MESSAGE);
		});

		it.each(['idle', 'loading', 'playing', 'paused'] as AudioPlayState[])(
			'raises no alert in the %s state',
			(state) => {
				render(<AudioPlayButton state={state} onPlay={noop} onPause={noop} />);
				expect(screen.queryByRole('alert')).not.toBeInTheDocument();
			}
		);

		it('stays interactive so the user can retry', () => {
			const onPlay = jest.fn();
			render(<AudioPlayButton state="error" onPlay={onPlay} />);
			fireEvent.click(getControl());
			expect(onPlay).toHaveBeenCalledTimes(1);
		});
	});

	it('renders an optional caption', () => {
		render(
			<AudioPlayButton state="idle" onPlay={noop}>
				Listen
			</AudioPlayButton>
		);
		expect(screen.getByText('Listen')).toBeInTheDocument();
	});

	it('matches the snapshot for each interactive state', () => {
		const states: AudioPlayState[] = ['idle', 'loading', 'playing', 'paused', 'error'];
		states.forEach((state) => {
			const { container, unmount } = render(<AudioPlayButton state={state} onPlay={noop} onPause={noop} />);
			expect(container.firstChild).toMatchSnapshot(state);
			unmount();
		});
	});
});
