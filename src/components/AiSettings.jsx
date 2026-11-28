import { useEffect, useState } from 'react';
import { api, isWeb } from '../api.js';
import { HELP } from '../help.js';
import { AutoField } from './Fields.jsx';
import InfoTip from './InfoTip.jsx';

// Models that can look at pictures (needed for "Fill from Pictures").
const SEES = /llava|vision|-vl|vl:|gemma3|minicpm-v|moondream|llama4|mistral-small3|bakllava|granite3\.2-vision/i;
const SUGGESTED = [
  ['llama3.2-vision', 'Llama 3.2 Vision: writing and pictures (8 GB)'],
  ['gemma3', 'Gemma 3: writing and pictures, smaller (3 GB)'],
  ['qwen2.5vl', 'Qwen 2.5 VL: strong with pictures (6 GB)'],
  ['llama3.1', 'Llama 3.1: writing only (5 GB)'],
  ['qwen2.5', 'Qwen 2.5: writing only (5 GB)'],
];

function Switch({ checked, onChange, children, help }) {
  return (
    <label className="row">
      <label className="switch">
        <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="slider" />
      </label>
      <span>{children} {help && <InfoTip text={help} />}</span>
    </label>
  );
}

// Preferences → AI: on/off, how changes are saved, local or online, provider,
// API key, address and model, plus downloading and loading local models.
export default function AiSettings({ settings, onSettings, onOpenGuide }) {
  const providers = settings.aiProviders || {};
  const provider = providers[settings.aiProvider] || {};
  const local = settings.aiProvider === 'ollama';
  const savedKey = settings.aiKeys?.[settings.aiProvider];
  const [keyDraft, setKeyDraft] = useState('');
  const [status, setStatus] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [pullName, setPullName] = useState(SUGGESTED[0][0]);

  const check = () => {
    setStatus({ checking: true });
    api.aiStatus().then(setStatus).catch((err) => setStatus({ connected: false, models: [], error: err.message }));
  };
  useEffect(() => {
    setKeyDraft('');
    check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.aiProvider, settings.aiUrl, savedKey]);

  // Download/load progress, refreshed while something is running.
  const running = jobs.some((j) => j.state === 'running');
  useEffect(() => {
    if (!local) return undefined;
    let live = true;
    const tick = () => api.aiJobs().then((j) => live && setJobs(j)).catch(() => {});
    tick();
    const timer = running ? setInterval(tick, 1200) : null;
    return () => {
      live = false;
      if (timer) clearInterval(timer);
    };
  }, [local, running]);
  // a finished download shows up in the model list
  const doneCount = jobs.filter((j) => j.state === 'done' && j.kind === 'download').length;
  useEffect(() => {
    if (doneCount) check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneCount]);

  // Switching providers remembers each one's model and address.
  const choose = (key) => {
    if (key === settings.aiProvider) return;
    const p = providers[key];
    const saved = settings.aiProfiles?.[key] || {};
    onSettings({
      aiProfiles: { ...settings.aiProfiles, [settings.aiProvider]: { model: settings.aiModel, url: settings.aiUrl } },
      aiProvider: key,
      aiModel: saved.model || p.defaultModel || '',
      ...(p.needsUrl ? { aiUrl: saved.url || p.defaultUrl } : {}),
    });
  };
  const lastOnline = Object.keys(providers).find((k) => k !== 'ollama' && settings.aiProfiles?.[k]?.model) || 'anthropic';
  const saveKey = (value) => onSettings({ aiKeys: { [settings.aiProvider]: value } });
  const models = status?.models || [];
  const run = (fn) => fn().then(() => api.aiJobs().then(setJobs)).catch((err) => setStatus((s) => ({ ...s, error: err.message })));

  return (
    <>
      <section>
        <h3>AI Assistant <InfoTip text={HELP.ai} /></h3>
        <Switch checked={settings.aiEnabled} onChange={(aiEnabled) => onSettings({ aiEnabled })}>
          {settings.aiEnabled ? 'On: the assistant and ✨ buttons appear' : 'Off: nothing is sent to any AI'}
        </Switch>
        <Switch checked={settings.aiReview !== false} onChange={(aiReview) => onSettings({ aiReview })} help={HELP.aiReview}>
          Let me review every change before it is saved
        </Switch>
        <Switch checked={settings.aiSuggestions} onChange={(aiSuggestions) => onSettings({ aiSuggestions })} help={HELP.aiSuggestions}>
          Suggest card details when I add pictures
        </Switch>
      </section>

      <section>
        <h3>Where the AI runs</h3>
        <div className="section-switch">
          <button className={local ? 'active' : ''} onClick={() => choose('ollama')}>💻 On this computer (free)</button>
          <button className={!local ? 'active' : ''} onClick={() => choose(local ? lastOnline : settings.aiProvider)}>☁ Online (API key)</button>
        </div>

        {!local && (
          <label className="field">
            <span>Service <InfoTip text={HELP.aiProvider} /></span>
            <select value={settings.aiProvider} onChange={(e) => choose(e.target.value)}>
              {Object.entries(providers).filter(([key]) => key !== 'ollama').map(([key, p]) => (
                <option key={key} value={key}>{p.label}</option>
              ))}
            </select>
          </label>
        )}

        {provider.needsUrl && (
          <label className="field">
            <span>Address</span>
            <AutoField value={settings.aiUrl} placeholder={provider.defaultUrl} onSave={(aiUrl) => onSettings({ aiUrl })} />
          </label>
        )}

        {!local && (
          <div className="field">
            <span>API key {provider.needsKey ? '' : '(if the service needs one)'} <InfoTip text={isWeb ? HELP.aiKeyServer : HELP.aiKey} /></span>
            {savedKey ? (
              <div className="row">
                <span className="path-box grow">Saved {savedKey}</span>
                <button className="btn btn-small btn-ghost-danger" onClick={() => saveKey('')}>Remove</button>
              </div>
            ) : (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (keyDraft.trim()) saveKey(keyDraft);
                }}
              >
                <input className="grow" type="password" autoComplete="off" value={keyDraft} placeholder="Paste your API key" onChange={(e) => setKeyDraft(e.target.value)} />
                <button className="btn btn-primary btn-small" disabled={!keyDraft.trim()}>Save key</button>
              </form>
            )}
          </div>
        )}

        <label className="field">
          <span>
            Model{' '}
            {status?.checking ? <span className="meta">checking…</span> : status && (status.connected ? <span className="ok">● connected</span> : <span className="bad">● not connected</span>)}
          </span>
          {models.length ? (
            <select value={settings.aiModel} onChange={(e) => onSettings({ aiModel: e.target.value })}>
              {!models.includes(settings.aiModel) && <option value={settings.aiModel}>{settings.aiModel || 'Choose a model…'}</option>}
              {models.map((m) => (
                <option key={m} value={m}>{local && SEES.test(m) ? `👁 ${m}` : m}</option>
              ))}
            </select>
          ) : (
            <AutoField value={settings.aiModel} placeholder="Model name" onSave={(aiModel) => onSettings({ aiModel })} />
          )}
        </label>
        {status?.error && (
          <p className="bad small-text">
            {local && !status.connected ? 'Ollama isn’t running on this computer yet. Install it from ollama.com (see “How to set it up” below), then click Check connection.' : status.error}
          </p>
        )}
        {provider.needsKey && (
          <p className="muted small-text">Online: the cards (and pictures) you give the AI are sent to this company and billed to your account. Nothing else is sent.</p>
        )}
        <button className="btn btn-small" onClick={check}>↻ Check connection</button>
      </section>

      {local && (
        <section>
          <h3>Local models <InfoTip text={HELP.aiLocalModels} /></h3>
          <div className="row wrap">
            <select className="grow" value={SUGGESTED.some(([m]) => m === pullName) ? pullName : ''} onChange={(e) => setPullName(e.target.value)}>
              {SUGGESTED.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
              <option value="">Another model…</option>
            </select>
            {!SUGGESTED.some(([m]) => m === pullName) && (
              <input className="grow" value={pullName} placeholder="Model name from ollama.com/library" onChange={(e) => setPullName(e.target.value)} />
            )}
            <button className="btn btn-small" disabled={!pullName.trim()} onClick={() => run(() => api.aiPull(pullName.trim()))}>⬇ Download</button>
          </div>
          <div className="row wrap">
            <button className="btn btn-small" disabled={!settings.aiModel} onClick={() => run(() => api.aiLoad(settings.aiModel))}>⚡ Load {settings.aiModel || 'model'} now</button>
            <Switch checked={settings.aiPreload} onChange={(aiPreload) => onSettings({ aiPreload })} help={HELP.aiPreload}>Load it when the app opens</Switch>
          </div>
          {jobs.length > 0 && (
            <div className="ai-jobs">
              {jobs.map((j) => (
                <div key={j.model} className="ai-job">
                  <span className="small-text">{j.kind === 'download' ? '⬇' : '⚡'} <strong>{j.model}</strong>: <span className={j.state === 'error' ? 'bad' : j.state === 'done' ? 'ok' : ''}>{j.message}</span></span>
                  {j.state === 'running' && j.kind === 'download' && <progress max="100" value={j.percent} />}
                </div>
              ))}
              {running && <p className="meta">Keeps going in the background: you can close this window and keep writing.</p>}
            </div>
          )}
        </section>
      )}

      <section>
        <h3>How to set it up</h3>
        <details className="tutorial" open={!status?.connected && local}>
          <summary>💻 Free AI on this computer (Ollama)</summary>
          <ol>
            <li>Download Ollama from <strong>ollama.com/download</strong> and install it. It runs quietly in the background.</li>
            <li>Choose <strong>💻 On this computer</strong> above and click <strong>↻ Check connection</strong>. It should say connected.</li>
            <li>Under <strong>Local models</strong>, pick a model and click <strong>⬇ Download</strong>. Models marked 👁 can also read pictures to fill in cards.</li>
            <li>When it says <em>Downloaded</em>, choose it in <strong>Model</strong>, then switch the assistant on.</li>
          </ol>
        </details>
        <details className="tutorial" open={!status?.connected && !local && !savedKey}>
          <summary>☁ Online AI with an API key (Claude, ChatGPT, Gemini)</summary>
          <ol>
            <li>Sign in at the company’s website: <strong>console.anthropic.com</strong> (Claude), <strong>platform.openai.com</strong> (ChatGPT) or <strong>aistudio.google.com</strong> (Gemini).</li>
            <li>Add a payment method or credit (Gemini has a free allowance).</li>
            <li>Create an <strong>API key</strong> and copy it. It is only shown once.</li>
            <li>Choose <strong>☁ Online</strong> above, pick the service, paste the key and click <strong>Save key</strong>. It is stored encrypted and never shown again.</li>
            <li>Click <strong>↻ Check connection</strong>, pick a model, then switch the assistant on.</li>
          </ol>
        </details>
        {onOpenGuide && <button className="btn btn-small" onClick={onOpenGuide}>📘 Step-by-step guide with pictures (PDF)</button>}
      </section>
    </>
  );
}
