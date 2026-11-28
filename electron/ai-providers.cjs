// AI providers. Each one turns the shared chat messages ({role: system|user|assistant},
// optionally with images: [{data: base64, mediaType}]) into a JSON reply, and can
// list the models an account can use. Requests run in
// the desktop app's main process or on the server, so API keys never reach a browser.
const Anthropic = require('@anthropic-ai/sdk');

const AnthropicClient = Anthropic.default || Anthropic;

const PROVIDERS = {
  ollama: { label: 'Ollama (runs on your own computer or server, free)', needsKey: false, needsUrl: true, defaultUrl: 'http://localhost:11434', defaultModel: 'llama3.1' },
  anthropic: { label: 'Anthropic (Claude)', needsKey: true, defaultModel: 'claude-opus-5-5', keyUrl: 'https://console.anthropic.com/settings/keys' },
  openai: { label: 'OpenAI', needsKey: true, keyUrl: 'https://platform.openai.com/api-keys' },
  gemini: { label: 'Google Gemini', needsKey: true, keyUrl: 'https://aistudio.google.com/apikey' },
  compatible: { label: 'Other OpenAI-compatible service (OpenRouter, LM Studio, …)', needsKey: false, needsUrl: true, defaultUrl: 'http://localhost:1234/v1' },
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
function openAiStyle(base, key) {
  const headers = key ? { Authorization: `Bearer ${key}` } : {};
  return {
    async chat(model, messages) {
      const msgs = messages.map(({ role, content, images }) => ({
        role,
        content: images?.length
          ? [{ type: 'text', text: content }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mediaType};base64,${i.data}` } }))]
          : content,
      }));
      const res = await fetchJson(`${base}/chat/completions`, json({ model, messages: msgs, response_format: { type: 'json_object' } }, headers));
      return res.choices && res.choices[0] && res.choices[0].message && res.choices[0].message.content;
    },
    async models() {
      const res = await fetchJson(`${base}/models`, { headers }, 8000);
      return (res.data || []).map((m) => m.id).sort();
    },
  };
}

function client(settings) {
  const provider = settings.aiProvider;
  const key = keyFor(settings, provider);
  if (PROVIDERS[provider]?.needsKey && !key) throw new Error(`Add your ${PROVIDERS[provider].label} API key in Preferences → AI.`);

  if (provider === 'ollama') {
    const base = trimUrl(settings.aiUrl || PROVIDERS.ollama.defaultUrl);
    return {
      async chat(model, messages) {
        const msgs = messages.map(({ images, ...m }) => (images?.length ? { ...m, images: images.map((i) => i.data) } : m));
        const res = await fetchJson(`${base}/api/chat`, json({ model, messages: msgs, stream: false, format: 'json', keep_alive: '30m', options: { num_ctx: 16384 } }));
        return res.message && res.message.content;
      },
      async models() {
        const res = await fetchJson(`${base}/api/tags`, {}, 5000);
        return (res.models || []).map((m) => m.name);
      },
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

  if (provider === 'openai') return openAiStyle('https://api.openai.com/v1', key);
  if (provider === 'compatible') return openAiStyle(trimUrl(settings.aiUrl || PROVIDERS.compatible.defaultUrl), key);

  if (provider === 'gemini') {
    const base = 'https://generativelanguage.googleapis.com/v1beta';
    const headers = { 'x-goog-api-key': key };
    return {
      async chat(model, messages) {
        const { system, turns } = split(messages);
        const res = await fetchJson(
          `${base}/models/${encodeURIComponent(model)}:generateContent`,
          json({
            systemInstruction: { parts: [{ text: system }] },
            contents: turns.map((m) => ({
              role: m.role === 'assistant' ? 'model' : 'user',
              parts: [...(m.images || []).map((i) => ({ inlineData: { mimeType: i.mediaType, data: i.data } })), { text: m.content }],
            })),
            generationConfig: { responseMimeType: 'application/json' },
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

async function chat(settings, messages) {
  const model = modelFor(settings);
  if (!model) throw new Error('Choose a model in Preferences → AI.');
  return client(settings).chat(model, messages);
}

async function status(settings) {
  try {
    return { connected: true, models: await client(settings).models() };
  } catch (err) {
    return { connected: false, models: [], error: err.message };
  }
}

// ---------- Local models (Ollama): download and load in the background ----------
// One job per model; the UI polls jobs() to show progress. Jobs live in this
// process, so they keep going while the Preferences window is closed.
const jobs = new Map(); // model -> { model, kind: 'download'|'load', state: 'running'|'done'|'error', percent, message }

const ollamaBase = (settings) => trimUrl(settings.aiUrl || PROVIDERS.ollama.defaultUrl);

function startJob(model, kind, work) {
  const current = jobs.get(model);
  if (current && current.state === 'running') return current;
  const job = { model, kind, state: 'running', percent: 0, message: kind === 'download' ? 'Starting download…' : 'Loading into memory…' };
  jobs.set(model, job);
  work(job)
    .then(() => Object.assign(job, { state: 'done', percent: 100, message: kind === 'download' ? 'Downloaded' : 'Loaded and ready' }))
    .catch((err) => Object.assign(job, { state: 'error', message: err.message }));
  return job;
}

// Download a model (`ollama pull`), reading Ollama's progress lines as they arrive.
function pullModel(settings, model) {
  if (!/^[\w.:/-]{1,120}$/.test(model || '')) throw new Error('Type a model name, e.g. llama3.2-vision');
  return startJob(model, 'download', async (job) => {
    let res;
    try {
      res = await fetch(`${ollamaBase(settings)}/api/pull`, json({ model, stream: true }));
    } catch {
      throw new Error('Ollama is not running. Install it from ollama.com and start it.');
    }
    if (!res.ok) throw new Error(`Ollama error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const p = JSON.parse(line);
        if (p.error) throw new Error(p.error);
        if (p.total) job.percent = Math.floor(((p.completed || 0) / p.total) * 100);
        job.message = p.status === 'success' ? 'Downloaded' : `${p.status}${p.total ? ` (${job.percent}%)` : ''}`;
      }
    }
  });
}

// Load a model into memory so the first question is answered quickly.
function loadModel(settings, model) {
  if (!model) throw new Error('Choose a model first');
  return startJob(model, 'load', async () => {
    await fetchJson(`${ollamaBase(settings)}/api/generate`, json({ model, keep_alive: '30m' }), 600000);
  });
}

const jobList = () => [...jobs.values()];

module.exports = { PROVIDERS, chat, status, modelFor, pullModel, loadModel, jobList };
