// AI providers. Each one turns the shared chat messages ({role: system|user|assistant},
// optionally with images: [{data: base64, mediaType}]) into a JSON reply, and can
// list the models an account can use. Requests run in
// the desktop app's main process or on the server, so API keys never reach a browser.
const Anthropic = require('@anthropic-ai/sdk');
const localModels = require('./local-models.cjs');

const AnthropicClient = Anthropic.default || Anthropic;

const PROVIDERS = {
  local: { label: 'On this computer (llama.cpp, free)', needsKey: false },
  anthropic: { label: 'Anthropic (Claude)', needsKey: true, defaultModel: 'claude-opus-5-5', keyUrl: 'https://console.anthropic.com/settings/keys' },
  openai: { label: 'OpenAI', needsKey: true, keyUrl: 'https://platform.openai.com/api-keys' },
  gemini: { label: 'Google Gemini', needsKey: true, keyUrl: 'https://aistudio.google.com/apikey' },
  compatible: { label: 'Other OpenAI-compatible service (OpenRouter, LM Studio, Ollama, …)', needsKey: false, needsUrl: true, defaultUrl: 'http://localhost:1234/v1' },
};

const trimUrl = (u) => String(u || '').replace(/\/+$/, '');
const keyFor = (s, provider) => (s.aiKeys || {})[provider] || '';

async function fetchJson(url, options = {}, timeoutMs = 300000) {
  let res;
  try {
    res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err.name === 'TimeoutError') throw new Error('The AI took too long to answer');
    throw new Error(`Could not reach the AI service at ${new URL(url).host}. Check the address in Preferences → AI.`);
  }
  const text = await res.text();
  if (!res.ok) {
    if (/exceed[\w ]*context|context (size|length|window)/i.test(text)) {
      throw new Error('That is more than this model can hold at once. Start a new chat, or give the AI fewer cards or story parts.');
    }
    if (res.status === 401 || res.status === 403) throw new Error('The AI service rejected the API key. Check it in Preferences → AI.');
    throw new Error(`AI service error ${res.status}: ${text.slice(0, 300)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The AI service sent an unreadable response');
  }
}

const json = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const split = (messages) => ({
  system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n'),
  turns: messages.filter((m) => m.role !== 'system'),
});

// OpenAI and OpenAI-compatible services share one request shape.
// capKey: OpenAI's own newer models refuse `max_tokens` and want `max_completion_tokens`.
function openAiStyle(base, key, extra = {}, capKey = 'max_tokens') {
  const headers = key ? { Authorization: `Bearer ${key}` } : {};
  return {
    async chat(model, messages, { json: asJson = true, maxTokens } = {}) {
      const msgs = messages.map(({ role, content, images }) => ({
        role,
        content: images?.length
          ? [{ type: 'text', text: content }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mediaType};base64,${i.data}` } }))]
          : content,
      }));
      const res = await fetchJson(`${base}/chat/completions`, json({ model, messages: msgs, ...(asJson ? { response_format: { type: 'json_object' } } : {}), // a model that never stops (story models do) is cut off
      [capKey]: maxTokens || (asJson ? 4096 : 3000), ...extra }, headers));
      return res.choices && res.choices[0] && res.choices[0].message && res.choices[0].message.content;
    },
    async models() {
      const res = await fetchJson(`${base}/models`, { headers }, 8000);
      return (res.data || []).map((m) => m.id).sort();
    },
  };
}

// Only one local model is in memory at a time, so requests wait for each other:
// switching models would otherwise stop one in the middle of its answer.
let last = Promise.resolve();
function inTurn(work) {
  const next = last.then(work, work);
  last = next.catch(() => {});
  return next;
}

function client(settings) {
  const provider = settings.aiProvider;
  const key = keyFor(settings, provider);
  if (PROVIDERS[provider]?.needsKey && !key) throw new Error(`Add your ${PROVIDERS[provider].label} API key in Preferences → AI.`);

  // A model file from the models folder, run by llama-server on this computer.
  if (provider === 'local') {
    return {
      chat: (model, messages, options) =>
        inTurn(async () => {
          // If llama-server died (out of graphics memory, closed by hand), start it again once.
          for (let attempt = 1; ; attempt += 1) {
            const server = await localModels.ensure(settings, model);
            if (!server.vision && messages.some((m) => m.images?.length)) throw new Error('This model can’t see pictures. Choose one marked 👁 in Preferences → AI.');
            try {
              // "thinking" is off: it is much slower and these tasks don't need it
              return await openAiStyle(`${server.url}/v1`, server.apiKey, { chat_template_kwargs: { enable_thinking: false } }).chat(model, messages, options);
            } catch (err) {
              if (!/Could not reach the AI service/.test(err.message)) throw err;
              localModels.stop();
              if (attempt >= 2) throw new Error('The AI on this computer stopped answering. It may have run out of graphics memory: close other programs that use the graphics card, or choose a smaller model in Preferences → AI.');
            }
          }
        }),
    };
  }

  if (provider === 'anthropic') {
    const sdk = new AnthropicClient({ apiKey: key });
    return {
      async chat(model, messages) {
        const { system, turns } = split(messages);
        let res;
        try {
          res = await sdk.beta.messages.create({
            model,
            max_tokens: 16000,
            system,
            messages: turns.map(({ role, content, images }) => ({
              role,
              content: images?.length
                ? [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.data } })), { type: 'text', text: content }]
                : content,
            })),
            output_config: { effort: 'medium' },
            // If Claude declines a request, Anthropic retries it on a suitable fallback model.
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
          });
        } catch (err) {
          if (err instanceof AnthropicClient.AuthenticationError) throw new Error('Anthropic rejected the API key. Check it in Preferences → AI.');
          if (err instanceof AnthropicClient.RateLimitError) throw new Error('Anthropic rate limit reached. Wait a moment and try again.');
          if (err instanceof AnthropicClient.APIError) throw new Error(`Anthropic error ${err.status ?? ''}: ${err.message}`);
          throw err;
        }
        if (res.stop_reason === 'refusal') {
          throw new Error(`Claude declined this request${res.stop_details?.explanation ? `: ${res.stop_details.explanation}` : '.'}`);
        }
        return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      },
      async models() {
        const ids = [];
        for await (const m of sdk.models.list()) ids.push(m.id);
        return ids;
      },
    };
  }

  if (provider === 'openai') return openAiStyle('https://api.openai.com/v1', key, {}, 'max_completion_tokens');
  if (provider === 'compatible') return openAiStyle(trimUrl(settings.aiUrl || PROVIDERS.compatible.defaultUrl), key);

  if (provider === 'gemini') {
    const base = 'https://generativelanguage.googleapis.com/v1beta';
    const headers = { 'x-goog-api-key': key };
    return {
      async chat(model, messages, { json: asJson = true } = {}) {
        const { system, turns } = split(messages);
        const res = await fetchJson(
          `${base}/models/${encodeURIComponent(model)}:generateContent`,
          json({
            systemInstruction: { parts: [{ text: system }] },
            contents: turns.map((m) => ({
              role: m.role === 'assistant' ? 'model' : 'user',
              parts: [...(m.images || []).map((i) => ({ inlineData: { mimeType: i.mediaType, data: i.data } })), { text: m.content }],
            })),
            ...(asJson ? { generationConfig: { responseMimeType: 'application/json' } } : {}),
          }, headers)
        );
        const parts = res.candidates?.[0]?.content?.parts || [];
        return parts.map((p) => p.text || '').join('');
      },
      async models() {
        const res = await fetchJson(`${base}/models?pageSize=200`, { headers }, 8000);
        return (res.models || [])
          .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
          .map((m) => m.name.replace(/^models\//, ''));
      },
    };
  }
  throw new Error('Choose an AI provider in Preferences → AI.');
}

const modelFor = (settings) => settings.aiModel || PROVIDERS[settings.aiProvider]?.defaultModel || '';

// A second model may be chosen just for looking at pictures; without one, the
// main model does both.
const visionFor = (settings) => settings.aiVisionModel || modelFor(settings);
const separateVision = (settings) => visionFor(settings) !== modelFor(settings);

async function chat(settings, messages, options) {
  const model = messages.some((m) => m.images?.length) ? visionFor(settings) : modelFor(settings);
  if (!model) throw new Error('Choose a model in Preferences → AI.');
  return client(settings).chat(model, messages, options);
}

async function status(settings) {
  if (settings.aiProvider === 'local') return localModels.status(settings);
  try {
    return { connected: true, models: await client(settings).models() };
  } catch (err) {
    return { connected: false, models: [], error: err.message };
  }
}

module.exports = { PROVIDERS, chat, status, visionFor, separateVision };
