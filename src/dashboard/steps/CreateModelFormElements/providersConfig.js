import OpenAILogo from '../../../assets/img/openai-logo.svg';
import MistralAILogo from '../../../assets/img/mistral-ai-logo.png';
import GeminiLogo from '../../../assets/img/gemini-logo.png';
import DeepSeekLogo from '../../../assets/img/deepseek-logo.svg';
import ElevenLabsLogo from '../../../assets/img/elevenlabs-logo.svg';

// В зависимости от сборщика импорт SVG может быть URL-строкой или объектом
// asset-модуля с полем `src`/`default`.
const assetUrl = (asset) => asset?.src || asset?.default || asset;

/**
 * Единый список AI-провайдеров проекта.
 * Импортируйте AI_PROVIDERS или getProviderInfo везде, где нужны данные о провайдерах.
 */
export const AI_PROVIDERS = [
    {
        key: 'openai',
        name: 'OpenAI',
        logo: assetUrl(OpenAILogo),
        color: '#10a37f',
        description: 'ChatGPT, GPT-4, GPT-5',
    },
    {
        key: 'mistral',
        name: 'MistralAI',
        logo: assetUrl(MistralAILogo),
        color: '#f88500',
        description: 'Voxtral, Magistral, Mistral',
    },
    {
        key: 'google',
        name: 'Gemini',
        logo: assetUrl(GeminiLogo),
        color: '#1092ff',
        description: 'Gemini 3 Pro, Nano Banana',
    },
    {
        key: 'deepseek',
        name: 'DeepSeek',
        logo: assetUrl(DeepSeekLogo),
        color: '#4d6bfe',
        description: 'DeepSeek Chat, Reasoner',
    },
    {
        key: 'elevenlabs',
        name: 'ElevenLabs',
        logo: assetUrl(ElevenLabsLogo),
        color: '#000000',
        description: 'TTS, STT, Voice Clone, Music',
        // Голосовой провайдер: не создаёт LLM-модель, настраивается в разделе голоса.
        voiceOnly: true,
    },
];

/**
 * Возвращает данные провайдера по его ключу/названию.
 * Поддерживает алиасы: openai -> openai, mistralai -> mistral, gemini -> google, deepseek -> deepseek.
 * @param {string} providerName
 * @returns {{ key: string, name: string, logo: string|null, color: string, description: string }}
 */
export const getProviderInfo = (providerName) => {
    const key = providerName?.toLowerCase().replace(/\s+/g, '');
    const aliases = { openai: 'openai', mistralai: 'mistral', gemini: 'google', deepseek: 'deepseek', elevenlabs: 'elevenlabs' };
    const resolved = aliases[key] || key;
    return AI_PROVIDERS.find(p => p.key === resolved) || {
        key: resolved || 'unknown',
        name: providerName || 'Unknown provider',
        logo: null,
        color: '#666',
        description: '',
    };
};
