import { useEffect, useState } from 'react';
import { api, isWeb } from '../api.js';
import { HELP } from '../help.js';
import { AutoField } from './Fields.jsx';
import InfoTip from './InfoTip.jsx';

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

const gb = (bytes) => `${(bytes / 1e9).toFixed(1)} GB`;

// One model on this computer: downloaded (use it) or not yet (download it).
function ModelRow({ model, inUse, forPictures, job, onUse, onDownload, onCancel }) {
  const downloading = job?.kind === 'download' && job.state === 'running';
  const loading = job?.kind === 'load' && job.state === 'running';
  return (
    <div className={`model-row ${inUse ? 'active' : ''}`}>
      <div className="grow">
        <div className="row wrap">
          <strong>{model.label}</strong>
          <span className={`model-state ${model.downloaded ? 'ok' : 'meta'}`}>{model.downloaded ? '✓ Downloaded' : 'Not downloaded'}</span>
        </div>
        <div className="meta">
          {model.vision ? '👁 Sees pictures' : 'Text only'} · {gb(model.size)}
          {model.loaded ? ' · loaded' : ''}
          {forPictures ? ' · used for pictures' : ''}
        </div>
        {model.note && <div className="small-text muted">{model.note}</div>}
        {downloading && <progress max="100" value={job.percent} />}
        {(downloading || loading || job?.state === 'error') && <div className={`small-text ${job.state === 'error' ? 'bad' : ''}`}>{job.message}</div>}
      </div>
      {downloading ? (
        <button className="btn btn-small" onClick={onCancel}>Stop</button>
      ) : !model.downloaded ? (
        <button className="btn btn-small" onClick={onDownload}>⬇ Download</button>
      ) : inUse ? (
        <span className="model-state ok">● In use</span>
      ) : (
        <button className="btn btn-small btn-primary" onClick={onUse}>Use</button>
      )}
    </div>
  );
}

// Preferences → AI: on/off, how changes are saved, and either the models on
// this computer or an online service with its key and model.
export default function AiSettings({ settings, onSettings, onOpenGuide }) {
  const providers = settings.aiProviders || {};
  const provider = providers[settings.aiProvider] || {};
  const local = settings.aiProvider === 'local';
  const savedKey = settings.aiKeys?.[settings.aiProvider];
  const [keyDraft, setKeyDraft] = useState('');
  const [status, setStatus] = useState(null);
  const [jobs, setJobs] = useState([]);

  const check = () => {
    setStatus((s) => ({ ...s, checking: true }));
    api.aiStatus().then(setStatus).catch((err) => setStatus({ connected: false, models: [], error: err.message }));
  };
  useEffect(() => {
    setKeyDraft('');
    setStatus(null);
    check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.aiProvider, settings.aiUrl, settings.aiModel, settings.aiVisionModel, settings.modelsDir, settings.enginePath, savedKey]);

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
  // a finished download or load changes the model list
  const doneCount = jobs.filter((j) => j.state !== 'running').length;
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
      aiProfiles: { ...settings.aiProfiles, [settings.aiProvider]: { model: settings.aiModel, visionModel: settings.aiVisionModel, url: settings.aiUrl } },
      aiProvider: key,
      aiModel: saved.model || p.defaultModel || '',
      aiVisionModel: saved.visionModel || '',
      ...(p.needsUrl ? { aiUrl: saved.url || p.defaultUrl } : {}),
    });
  };
  const lastOnline = Object.keys(providers).find((k) => k !== 'local' && settings.aiProfiles?.[k]?.model) || 'anthropic';
  const saveKey = (value) => onSettings({ aiKeys: { [settings.aiProvider]: value } });
  const models = status?.models || [];
  const fail = (err) => setStatus((s) => ({ ...s, error: err.message }));
  const run = (fn) => fn().then(() => api.aiJobs().then(setJobs)).catch(fail);
  const list = status?.local?.list || [];
  const engine = status?.local?.engine;
  const engineDownload = status?.local?.engineDownload;
  const engineJob = jobs.find((j) => j.model === 'engine');
  const gettingEngine = engineJob?.state === 'running';
  const current = list.find((m) => m.id === settings.aiModel && m.downloaded);
  const canPick = local && !isWeb; // folders and files can only be chosen in the desktop app
  const seeing = local ? list.filter((m) => m.downloaded && m.vision).map((m) => m.id) : models;
  const pictureModel = (
    <label className="field">
      <span>Model for looking at pictures (optional) <InfoTip text={HELP.aiVisionModel} /></span>
      {local || models.length ? (
        <select value={settings.aiVisionModel || ''} onChange={(e) => onSettings({ aiVisionModel: e.target.value })}>
          <option value="">Same model for pictures and writing</option>
          {settings.aiVisionModel && !seeing.includes(settings.aiVisionModel) && <option value={settings.aiVisionModel}>{settings.aiVisionModel}</option>}
          {seeing.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      ) : (
        <AutoField value={settings.aiVisionModel} placeholder="Same model for pictures and writing" onSave={(aiVisionModel) => onSettings({ aiVisionModel })} />
      )}
    </label>
  );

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
        {[
          ['aiStory', 'Story (the section you have open)', 'none', HELP.aiStoryAccess],
          ['aiCards', 'Story cards (the ones in its context)', 'edit', HELP.aiCardsAccess],
        ].map(([key, label, fallback, help]) => (
          <label key={key} className="field">
            <span>{label} <InfoTip text={help} /></span>
            <select value={settings[key] || fallback} onChange={(e) => onSettings({ [key]: e.target.value })}>
              <option value="none">No access</option>
              <option value="read">Can see</option>
              <option value="edit">Can see and edit</option>
            </select>
          </label>
        ))}
      </section>

      <section>
        <h3>Where the AI runs</h3>
        <div className="section-switch">
          <button className={local ? 'active' : ''} onClick={() => choose('local')}>💻 On this computer (free)</button>
          <button className={!local ? 'active' : ''} onClick={() => choose(local ? lastOnline : settings.aiProvider)}>☁ Online (API key)</button>
        </div>

        {!local && (
          <label className="field">
            <span>Service <InfoTip text={HELP.aiProvider} /></span>
            <select value={settings.aiProvider} onChange={(e) => choose(e.target.value)}>
              {Object.entries(providers).filter(([key]) => key !== 'local').map(([key, p]) => (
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

        {!local && (
          <>
            <label className="field">
              <span>
                Model{' '}
                {status?.checking ? <span className="meta">checking…</span> : status && (status.connected ? <span className="ok">● connected</span> : <span className="bad">● not connected</span>)}
              </span>
              {models.length ? (
                <select value={settings.aiModel} onChange={(e) => onSettings({ aiModel: e.target.value })}>
                  {!models.includes(settings.aiModel) && <option value={settings.aiModel}>{settings.aiModel || 'Choose a model…'}</option>}
                  {models.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              ) : (
                <AutoField value={settings.aiModel} placeholder="Model name" onSave={(aiModel) => onSettings({ aiModel })} />
              )}
            </label>
            {pictureModel}
            {status?.error && <p className="bad small-text">{status.error}</p>}
            {provider.needsKey && (
              <p className="muted small-text">Online: the cards (and pictures) you give the AI are sent to this company and billed to your account. Nothing else is sent.</p>
            )}
            <button className="btn btn-small" onClick={check}>↻ Check connection</button>
          </>
        )}
        {local && (
          <p className="small-text">
            {!status?.local ? <span className="meta">checking…</span> : status.connected ? <span className="ok">● Ready: {current?.label}</span> : <span className="bad">● {status.error}</span>}
          </p>
        )}
      </section>

      {local && status?.local && (
        <>
          <section>
            <h3>Models <InfoTip text={HELP.aiLocalModels} /></h3>
            <p className="small-text muted">
              You can use two models: one that writes and chats, and one that only looks at pictures. Only one is in memory at a time, so the
              computer swaps them when needed (a few seconds).
            </p>
            <label className="field">
              <span>Model for writing and chatting</span>
              <select value={settings.aiModel || ''} onChange={(e) => onSettings({ aiModel: e.target.value })}>
                {!list.some((m) => m.downloaded && m.id === settings.aiModel) && <option value="" disabled>Choose a model…</option>}
                {list.filter((m) => m.downloaded).map((m) => <option key={m.id} value={m.id}>{m.label}{m.vision ? ' (also sees pictures)' : ' (text only)'}</option>)}
              </select>
            </label>
            {pictureModel}
            <div className="model-list">
              {list.map((m) => (
                <ModelRow
                  key={m.id}
                  model={m}
                  inUse={m.downloaded && m.id === settings.aiModel}
                  forPictures={m.id === settings.aiVisionModel}
                  job={jobs.find((j) => j.model === m.id)}
                  onUse={() => onSettings({ aiModel: m.id })}
                  onDownload={() => run(() => api.aiDownload(m.id))}
                  onCancel={() => run(() => api.aiCancel(m.id))}
                />
              ))}
            </div>
            {running && <p className="meta">Keeps going in the background: you can close this window and keep writing.</p>}
            <div className="field">
              <span>Models folder</span>
              <div className="path-box">{status.local.dir}</div>
            </div>
            <div className="row wrap">
              {canPick && <button className="btn btn-small" onClick={() => api.openModelsDir().catch(fail)}>Open folder</button>}
              {canPick && <button className="btn btn-small" onClick={() => api.chooseModelsDir().then(check).catch(fail)}>Change folder…</button>}
              <button className="btn btn-small" onClick={check}>↻ Refresh list</button>
            </div>
            <div className="row wrap">
              <button className="btn btn-small" disabled={!current || !engine} onClick={() => run(() => api.aiLoad(current.id))}>⚡ Load now</button>
              <Switch checked={settings.aiPreload} onChange={(aiPreload) => onSettings({ aiPreload })} help={HELP.aiPreload}>Load it when the app opens</Switch>
            </div>
          </section>

          <section>
            <h3>Engine (llama-server)</h3>
            {engine ? (
              <>
                <p className="small-text"><span className="ok">✓ Found</span></p>
                <div className="path-box">{engine}</div>
              </>
            ) : (
              <>
                <p className="small-text">
                  {engineDownload
                    ? `Not found. One click downloads llama.cpp from github.com/ggml-org (${gb(engineDownload.size)}, ${engineDownload.nvidia ? 'the NVIDIA version' : 'the version for any graphics card'}) and sets it up in your models folder.`
                    : 'Not found. Download llama.cpp from github.com/ggml-org/llama.cpp/releases and unzip it into a folder named llama.cpp inside your models folder.'}
                </p>
                {gettingEngine && <progress max="100" value={engineJob.percent} />}
                {(gettingEngine || engineJob?.state === 'error') && <div className={`small-text ${engineJob.state === 'error' ? 'bad' : ''}`}>{engineJob.message}</div>}
              </>
            )}
            <div className="row wrap">
              {!engine && engineDownload && (gettingEngine ? (
                <button className="btn btn-small" onClick={() => run(() => api.aiCancel('engine'))}>Stop</button>
              ) : (
                <button className="btn btn-small btn-primary" onClick={() => run(() => api.aiDownload('engine'))}>⬇ Download engine</button>
              ))}
              {canPick && <button className="btn btn-small" onClick={() => api.chooseEngine().then(check).catch(fail)}>Choose llama-server.exe…</button>}
              {engine ? null : <button className="btn btn-small" onClick={check}>↻ Check again</button>}
            </div>
          </section>
        </>
      )}

      <section>
        <h3>How to set it up</h3>
        <details className="tutorial" open={!!status && !status.connected && local}>
          <summary>💻 Free AI on this computer</summary>
          <ol>
            <li>Choose <strong>💻 On this computer</strong> above.</li>
            <li>Check that the <strong>Engine</strong> says found. If not, click <strong>⬇ Download engine</strong> there (once only).</li>
            <li>Under <strong>Models</strong>, click <strong>⬇ Download</strong> on one, or copy your own .gguf model into a new folder inside the models folder. Add its mmproj file too if it should see pictures.</li>
            <li>Click <strong>Use</strong> on the model you want, then switch the assistant on.</li>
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
