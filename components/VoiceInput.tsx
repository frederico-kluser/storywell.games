
import React, { useState, useRef, useEffect, useId } from 'react';
import { Mic, Square } from 'lucide-react';
import { transcribeAudio } from '../services/ai/openaiClient';
import { Language } from '../types';
import { useWakeLock } from '../hooks/useWakeLock';
import { useColorsSafe } from '../hooks/useThemeColors';
import { useApiKey } from '../contexts';
import { DISABLED_CLASS, FOCUS_RING_CLASS, ICON_SIZE_CLASS, Z_INDEX_CLASS } from '../constants/tokens';
import { Spinner } from './atoms';

interface VoiceInputProps {
  onTranscription: (text: string) => void;
  language: Language;
  className?: string;
  disabled?: boolean;
}

export const VoiceInput: React.FC<VoiceInputProps> = ({
  onTranscription,
  language,
  className = "",
  disabled = false
}) => {
  // A chave vem do contexto: este botão aparece dentro de quatro telas
  // diferentes e nenhuma delas precisa mais repassá-la.
  const apiKey = useApiKey();
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorId = useId();
  const { requestWakeLock, releaseWakeLock } = useWakeLock();
  const colors = useColorsSafe();

  // Cleanup on unmount: stop any active recording and release the microphone
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      chunksRef.current = [];
    };
  }, []);

  // Auto-dismiss the visible error banner; the timer id lives in a ref so it is
  // always cleared before a new one is scheduled and on unmount.
  useEffect(() => {
    if (!error) {
      return;
    }

    if (errorTimerRef.current) {
      clearTimeout(errorTimerRef.current);
    }

    errorTimerRef.current = setTimeout(() => {
      errorTimerRef.current = null;
      setError(null);
    }, 4000);

    return () => {
      if (errorTimerRef.current) {
        clearTimeout(errorTimerRef.current);
        errorTimerRef.current = null;
      }
    };
  }, [error]);

  // Manage wake lock based on recording state
  useEffect(() => {
    if (isRecording) {
      requestWakeLock();
    } else {
      releaseWakeLock();
    }
  }, [isRecording, requestWakeLock, releaseWakeLock]);

  const startRecording = async () => {
    if (!apiKey) {
      console.error("VoiceInput: KEY_MISSING");
      setError("KEY_MISSING");
      return;
    }

    setError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(chunksRef.current, { type: 'audio/webm' });
        chunksRef.current = [];
        await processAudio(audioBlob);

        // Stop all tracks to release microphone
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch (err) {
      console.error("AUDIO_IO_ERROR:", err);
      setError("AUDIO HARDWARE NOT DETECTED");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      setIsProcessing(true);
    }
  };

  const processAudio = async (blob: Blob) => {
    try {
      // Send the blob directly to Whisper API
      const text = await transcribeAudio(apiKey, blob, language);
      if (text) {
        onTranscription(text.trim());
      }
      setIsProcessing(false);
    } catch (e) {
      console.error(e);
      setIsProcessing(false);
    }
  };

  const toggleRecording = () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  return (
    <button
      onClick={toggleRecording}
      disabled={disabled || isProcessing}
      className={`p-2 transition-all flex-shrink-0 relative border ${isRecording ? 'animate-pulse' : ''} ${DISABLED_CLASS} ${FOCUS_RING_CLASS} ${className}`}
      style={{
        backgroundColor: isRecording ? `${colors.danger}55` : error ? `${colors.danger}33` : 'transparent',
        color: isRecording || error ? colors.danger : colors.success,
        borderColor: isRecording || error ? colors.danger : 'transparent',
      }}
      title="VOICE_INPUT_MODULE"
      aria-label="VOICE_INPUT_MODULE"
      data-error={error ?? undefined}
      aria-invalid={error ? true : undefined}
      aria-errormessage={error ? errorId : undefined}
    >
      {error && (
        <span
          id={errorId}
          role="alert"
          className={`absolute bottom-full left-1/2 -translate-x-1/2 mb-1 ${Z_INDEX_CLASS.tooltip} px-2 py-0.5 pointer-events-none whitespace-nowrap border font-mono text-[10px] leading-tight tracking-wider`}
          style={{ borderColor: colors.danger, backgroundColor: colors.text, color: colors.danger }}
        >
          {error}
        </span>
      )}
      {isProcessing ? (
        <Spinner size="lg" color={colors.success} label="Transcribing" />
      ) : isRecording ? (
        <>
          <Square className={`${ICON_SIZE_CLASS.lg} fill-current`} aria-hidden="true" />
          <span
            data-testid="voice-recording-indicator"
            className="absolute -top-1 -right-1 w-2 h-2"
            style={{ backgroundColor: colors.danger }}
          ></span>
        </>
      ) : (
        <Mic className={ICON_SIZE_CLASS.lg} aria-hidden="true" />
      )}
    </button>
  );
};
