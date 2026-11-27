import { useEffect, useState } from 'react';
import { api, isWeb } from '../api.js';
import { HELP } from '../help.js';
import { AutoField } from './Fields.jsx';
import InfoTip from './InfoTip.jsx';

// Preferences → AI: on/off, provider, API key, address and model.
export default function AiSettings({ settings, onSettings }) {
  const providers = settings.aiProviders || {};
  const provider = providers[settings.aiProvider] || {};
  const savedKey = settings.aiKeys?.[settings.aiProvider];
  const [keyDraft, setKeyDraft] = useState('');
  const [status, setStatus] = useState(null);

  const check = () => {
    setStatus({ checking: true });
    api.aiStatus().then(setStatus).catch((err) => setStatus({ connected: false, models: [], error: err.message }));
  };
  useEffect(() => {
    setKeyDraft('');
    check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.aiProvider, settings.aiUrl, savedKey]);

  const choose = (key) => {
    const p = providers[key];
    onSettings({ aiProvider: key, aiModel: p.defaultModel || '', ...(p.defaultUrl ? { aiUrl: p.defaultUrl } : {}) });
  };
  const saveKey = (value) => onSettings({ aiKeys: { [settings.aiProvider]: value } });
  const models = status?.models || [];

  return (
    <section>
      <h3>AI Assistant <InfoTip text={HELP.ai} /></h3>
      <label className="row">
        <label className="switch">
          <input type="checkbox" checked={!!settings.aiEnabled} onChange={(e) => onSettings({ aiEnabled: e.target.checked })} />
          <span className="slider" />
        </label>
        <span>{settings.aiEnabled ? 'On: the assistant panel appears in projects' : 'Off: nothing is sent to any AI'}</span>
      </label>

      <label className="field">
        <span>Provider <InfoTip text={HELP.aiProvider} /></span>
        <select value={settings.aiProvider} onChange={(e) => choose(e.target.value)}>
          {Object.entries(providers).map(([key, p]) => (
            <option key={key} value={key}>{p.label}</option>
          ))}
        </select>
      </label>

      {provider.needsUrl && (
        <label className="field">
          <span>Address</span>
          <AutoField value={settings.aiUrl} placeholder={provider.defaultUrl} onSave={(aiUrl) => onSettings({ aiUrl })} />
        </label>
      )}

      {settings.aiProvider !== 'ollama' && (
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
          {provider.keyUrl && <span className="meta">Get one at {provider.keyUrl}</span>}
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
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        ) : (
          <AutoField value={settings.aiModel} placeholder="Model name" onSave={(aiModel) => onSettings({ aiModel })} />
        )}
      </label>
      {status?.error && <p className="bad small-text">{status.error}</p>}
      {settings.aiProvider === 'ollama' && (
        <p className="muted small-text">
          Free and private: install Ollama from ollama.com on this computer or your server, then run <code>ollama pull {settings.aiModel || 'llama3.1'}</code> once.
        </p>
      )}
      {provider.needsKey && (
        <p className="muted small-text">Online provider: the entries you put in the AI’s context are sent to this company and billed to your account.</p>
      )}
      <button className="btn btn-small" onClick={check}>↻ Check connection</button>
    </section>
  );
}
