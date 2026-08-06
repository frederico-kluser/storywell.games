/**
 * @fileoverview Voz: transcrição de entrada e síntese de fala.
 *
 * A direção de tom é MONTADA aqui e enviada ao provedor, que a devolve em
 * `SpeechResponse.unsupportedDirectives`: `POST /audio/speech` do OpenRouter não
 * tem campo `instructions`. Ou seja, o tom é registrado, não aplicado — ver
 * `unsupportedSpeechDirectives` em `services/providers/openRouter.ts`.
 *
 * @module services/ai/voice
 */

import { Language } from '../../types';
import { languageInfo } from '../../i18n/locales';
import { generateSpeechWithTTS, transcribeAudioWithWhisper, type TTSVoice } from '../../utils/ai';

/**
 * Transcreve audio para texto pelo `TRANSCRIPTION_MODEL` do registry.
 * O nome `transcribeAudioWithWhisper` sobreviveu ao pivo; o Whisper, nao.
 * @param apiKey - Chave do OpenRouter (o provedor unico).
 * @param audioBlob - Raw audio blob.
 * @param language - Expected language hint.
 * @returns Transcribed text string.
 */
export const transcribeAudio = async (apiKey: string, audioBlob: Blob, language: Language): Promise<string> => {
	try {
		const text = await transcribeAudioWithWhisper(apiKey, audioBlob, language);
		return text;
	} catch (error) {
		console.error('Audio Transcription Failed:', error);
		throw error;
	}
};

/**
 * Default voice for TTS generation.
 * Users can configure their preferred voice in settings.
 * Available voices: alloy, ash, ballad, coral, echo, fable, nova, onyx, sage, shimmer, verse
 */
const DEFAULT_TTS_VOICE: TTSVoice = 'onyx';

/**
 * Builds TTS instructions based on voice tone and speaker context.
 * These instructions describe how the speech should be delivered.
 * ATENÇÃO: `POST /audio/speech` do OpenRouter NÃO tem campo `instructions` — o
 * provedor avisa em console.warn e devolve `unsupportedDirectives` quando descarta
 * esta direção. Ver services/providers/openRouter.ts (unsupportedSpeechDirectives).
 *
 * @param voiceTone - The emotional tone (e.g., 'excited', 'sad', 'angry').
 * @param voiceType - Type of speaker for context (narrator, player, npc).
 * @returns Instructions string for the TTS model.
 */
/**
 * Language-specific pronunciation instructions for TTS.
 * These detailed instructions help the TTS model produce more authentic accents.
 */
const languageSpecificInstructions: Partial<Record<Language, string>> = {
	pt: `[Brazilian Portuguese]
You MUST speak in Brazilian Portuguese (Português Brasileiro) with an authentic Brazilian accent.
IMPORTANT accent characteristics:
- Use Brazilian pronunciation, NOT European Portuguese
- Open vowels typical of Brazilian speech (e.g., "porta" with open 'o')
- Soft 's' sounds (not the 'sh' sound of European Portuguese)
- Natural Brazilian rhythm and intonation
- Pronounce final 'e' as 'i' (e.g., "leite" sounds like "leiti")
- Pronounce 'd' and 't' before 'i' as 'dj' and 'tch' (e.g., "dia" as "djia", "time" as "tchimi")
- Use the characteristic Brazilian 'r' sounds
Speak as a native Brazilian from São Paulo or Rio de Janeiro would speak.`,
};

const getLanguageDirective = (language: Language): string => {
	// Check for language-specific detailed instructions first
	if (languageSpecificInstructions[language]) {
		return languageSpecificInstructions[language]!;
	}

	const info = languageInfo[language];
	if (!info) {
		return 'Always speak in English with clear pronunciation.';
	}
	const nativeSuffix = info.nativeName && info.nativeName !== info.name ? ` (${info.nativeName})` : '';
	return `Always speak in ${info.name}${nativeSuffix} with authentic pronunciation.`;
};

const buildTTSInstructions = (
	language: Language,
	voiceTone: string | undefined,
	voiceType: 'narrator' | 'player' | 'npc'
): string => {
	// Base context for each speaker type
	const speakerContexts: Record<string, string> = {
		narrator: 'You are a game narrator telling an interactive story.',
		player: 'You are voicing a player character in an RPG game.',
		npc: 'You are voicing a non-player character in an RPG game.',
	};

	const speakerContext = speakerContexts[voiceType] || speakerContexts.npc;
	const languageDirective = getLanguageDirective(language);
	const baseInstruction = `${speakerContext}\n${languageDirective}`;

	// If no tone specified, return just the speaker context
	if (!voiceTone || voiceTone === 'neutral') {
		return `${baseInstruction}\nSpeak naturally and clearly.`;
	}

	// Detailed tone instructions (ver aviso em buildTTSInstructions)
	const toneInstructions: Record<string, string> = {
		// Positive/Energetic tones
		excited: 'Speak with high energy and enthusiasm. Your voice should convey excitement and anticipation.',
		playful: 'Speak in a light, fun, and playful manner. Add a sense of mischief to your delivery.',
		cheerful: 'Speak with a bright, happy tone. Let joy come through in your voice.',
		enthusiastic: 'Speak with passionate enthusiasm. Show genuine excitement about what you are saying.',
		joyful: 'Speak with pure happiness and delight. Let the joy shine through every word.',

		// Warm/Friendly tones
		warm: 'Speak with warmth and kindness. Your voice should feel comforting and welcoming.',
		friendly: 'Speak in a casual, approachable manner. Be conversational and easygoing.',
		gentle: 'Speak softly and gently. Be tender and careful with your words.',
		kind: 'Speak with genuine kindness and compassion. Show care in your delivery.',
		comforting: 'Speak in a soothing, reassuring way. Your voice should bring comfort.',

		// Calm/Peaceful tones
		calm: 'Speak slowly and calmly. Maintain a peaceful, measured pace.',
		peaceful: 'Speak with tranquility. Your voice should evoke serenity.',
		serene: 'Speak with absolute calm and peace. Be meditative in your delivery.',
		relaxed: 'Speak in a laid-back, unhurried manner. Be completely at ease.',

		// Sad/Melancholic tones
		sad: 'Speak with sadness in your voice. Let sorrow color your words.',
		melancholic: 'Speak with deep melancholy. Your voice should carry a weight of sadness.',
		mournful: 'Speak as if in grief. Let profound sorrow be heard.',
		sorrowful: 'Speak with deep sorrow and regret. Be heavy with emotion.',
		wistful: 'Speak with longing and gentle sadness. Be nostalgic and slightly melancholy.',

		// Dramatic/Mysterious tones
		mysterious: 'Speak with mystery and intrigue. Leave things unspoken, hint at secrets.',
		dramatic: 'Speak with theatrical drama. Emphasize for maximum impact.',
		ominous: 'Speak with dark foreboding. Your voice should carry a warning of danger.',
		foreboding: 'Speak as if something terrible is coming. Create tension and dread.',
		suspenseful: 'Speak to build tension. Keep the listener on edge.',
		cryptic: 'Speak in riddles and hints. Be enigmatic and mysterious.',

		// Authoritative/Serious tones
		serious: 'Speak with gravity and seriousness. This is no laughing matter.',
		solemn: 'Speak with deep solemnity. Be grave and respectful.',
		grave: 'Speak with utmost seriousness. The situation is dire.',
		formal: 'Speak formally and professionally. Maintain proper decorum.',
		commanding: 'Speak with authority and command. Your word is law.',
		confident: 'Speak with unwavering confidence. Show certainty in every word.',

		// Angry/Aggressive tones
		angry: 'Speak with anger in your voice. Let frustration and rage come through.',
		furious: 'Speak with intense fury. You are absolutely livid.',
		hostile: 'Speak with hostility and aggression. Be confrontational.',
		aggressive: 'Speak aggressively. Be forceful and intimidating.',
		bitter: 'Speak with bitterness and resentment. Let old wounds show.',

		// Fear/Anxiety tones
		fearful: 'Speak with fear in your voice. You are scared and it shows.',
		anxious: 'Speak with anxiety and worry. You are nervous and unsettled.',
		nervous: 'Speak nervously. Your voice should tremble slightly with unease.',
		worried: 'Speak with concern and worry. Something troubles you deeply.',
		terrified: 'Speak with absolute terror. You are paralyzed with fear.',
		panicked: 'Speak in a panic. You are losing control to fear.',

		// Urgent/Intense tones
		urgent: 'Speak with urgency. Time is running out, this is critical.',
		intense: 'Speak with fierce intensity. Every word matters.',
		desperate: 'Speak with desperation. You are at the end of your rope.',

		// Sarcastic/Mocking tones
		sarcastic: 'Speak with obvious sarcasm. Your words say one thing, your tone another.',
		mocking: 'Speak in a mocking, derisive way. You are making fun of something.',
		sardonic: 'Speak with dark, cynical humor. Be bitterly sarcastic.',
		ironic: 'Speak with irony. There is a disconnect between words and meaning.',

		// Special speaking styles
		whispering: 'Speak in a quiet whisper. As if sharing a secret.',
		shouting: 'Speak loudly and forcefully. You need to be heard!',
		muttering: 'Speak in a low mutter. Almost to yourself, barely audible.',
		booming: 'Speak with a deep, booming voice. Fill the room with your presence.',

		// Threatening/Menacing tones
		threatening: 'Speak with menace and threat. Make them fear what comes next.',
		menacing: 'Speak in a menacing way. You are dangerous and they should know it.',
		sinister: 'Speak with sinister intent. There is evil in your words.',
		intimidating: 'Speak to intimidate. Make them feel small and afraid.',

		// Cold/Detached tones
		cold: 'Speak coldly, without warmth. Be emotionally distant.',
		detached: 'Speak with complete detachment. You feel nothing.',
		aloof: 'Speak in an aloof, distant manner. You are above this.',
		indifferent: 'Speak with indifference. You simply do not care.',

		// Confused/Uncertain tones
		confused: 'Speak with confusion. You do not understand what is happening.',
		uncertain: 'Speak with uncertainty. You are not sure about anything.',
		hesitant: 'Speak hesitantly. You are unsure if you should say this.',
		doubtful: 'Speak with doubt. You question what you are saying.',

		// Curious/Inquisitive tones
		curious: 'Speak with curiosity. You want to know more.',
		inquisitive: 'Speak inquisitively. You are asking questions with your tone.',
		wondering: 'Speak with wonder and amazement. This is fascinating.',
	};

	const normalizedTone = voiceTone.toLowerCase().trim();
	const toneInstruction = toneInstructions[normalizedTone];

	if (toneInstruction) {
		return `${baseInstruction}\n${toneInstruction}`;
	}

	// For unknown tones, create a generic instruction
	return `${baseInstruction}\nTone: Speak in a ${normalizedTone} manner. Convey the emotion of "${normalizedTone}" in your delivery.`;
};

/**
 * Gera fala (TTS) percorrendo `SPEECH_MODEL_CHAIN` no OpenRouter.
 *
 * `useTone` NÃO troca de modelo — a cadeia é a mesma nos dois casos. `gpt-4o-mini-tts`
 * e `tts-1`, que este comentário citava, não existem mais em lugar nenhum do app.
 * O que `useTone` faz hoje: com ele ligado, a direção de tom é MONTADA e enviada
 * ao provedor, que a devolve em `SpeechResponse.unsupportedDirectives` porque
 * `POST /audio/speech` não tem campo `instructions`. Ou seja, a direção é
 * registrada e não aplicada — ver `unsupportedSpeechDirectives` em
 * `services/providers/openRouter.ts`.
 *
 * @param apiKey - Chave do OpenRouter.
 * @param text - Texto a falar.
 * @param voiceType - Quem fala (narrator, player, npc).
 * @param voiceTone - Tom emocional pedido (ex.: 'excited', 'sad', 'angry').
 * @param voice - Voz específica. Ausente = `DEFAULT_TTS_VOICE`.
 * @param useTone - Se monta e envia a direção de tom (padrão true).
 * @param language - Idioma do áudio (padrão 'en').
 * @returns MP3 em base64, ou undefined se falhou.
 */
export const generateSpeech = async (
	apiKey: string,
	text: string,
	voiceType: 'narrator' | 'player' | 'npc' = 'npc',
	voiceTone?: string,
	voice?: TTSVoice,
	useTone: boolean = true,
	language: Language = 'en'
): Promise<string | undefined> => {
	const selectedVoice = voice || DEFAULT_TTS_VOICE;

	// Only build tone instructions if useTone is enabled (language directive is embedded inside)
	const instructions = useTone ? buildTTSInstructions(language, voiceTone, voiceType) : undefined;

	console.log(
		`[TTS] Generating speech - type: ${voiceType}, tone requested: ${
			useTone ? voiceTone || 'neutral' : 'disabled'
		} (não aplicado — a rota /audio/speech não tem campo de tom), voice: ${selectedVoice}, language: ${language}`
	);

	try {
		const base64Audio = await generateSpeechWithTTS(apiKey, text, selectedVoice, instructions, useTone);
		return base64Audio;
	} catch (e) {
		console.error('TTS Generation Failed:', e);
		return undefined;
	}
};
