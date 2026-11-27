import { api } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';
import InfoTip from './InfoTip.jsx';
import { HELP } from '../help.js';
import { AutoField } from './Fields.jsx';
import { useEffect, useState } from 'react';

export default function PreferencesModal({ info, onClose, onSettings }) {
  const dialogs = useDialogs();
  const { settings } = info;
  const [status, setStatus] = useState(null);
  const checkAi = () => api.aiStatus().then(setStatus).catch(() => setStatus({ connected: false, models: [] }));
  useEffect(() => {
    checkAi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.aiUrl]);

  async function changeLibrary() {
    try {
      const result = await api.changeLibrary();
      if (result.changed) onClose();
      else if (result.message) dialogs.toast(result.message);
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function backup() {
    try {
      const result = await api.backupLibrary();
      if (result.done) dialogs.toast(`Backup saved to ${result.path}`);
    } catch (err) {
      dialogs.error(err);
    }
  }

  return (
    <Modal title="Preferences" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <div className="prefs">
        <section>
          <h3>Storage folder <InfoTip text={HELP.storage} /></h3>
          <p className="muted small-text">
            All images and story data are saved here: the database (library.db), your images, thumbnails and automatic backups.
          </p>
          <div className="path-box" title={info.libraryPath}>{info.libraryPath}</div>
          <div className="row wrap">
            <button className="btn btn-primary" onClick={changeLibrary}>Change Location…</button>
            <button className="btn" onClick={() => api.openLibraryFolder().catch(dialogs.error)}>📂 Open Folder</button>
            <button className="btn" onClick={backup}>💾 Back Up Now…</button>
            <InfoTip text={HELP.backup} />
          </div>
        </section>

        <section>
          <h3>Appearance</h3>
          <label className="field">
            <span>Theme <InfoTip text={HELP.theme} /></span>
            <select value={settings.theme} onChange={(e) => onSettings({ theme: e.target.value })}>
              <option value="book">Old Book (default)</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="system">Match Windows (light/dark)</option>
            </select>
          </label>
          <label className="field">
            <span>Card size <InfoTip text={HELP.cardSize} /></span>
            <select value={settings.gridSize} onChange={(e) => onSettings({ gridSize: e.target.value })}>
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
            </select>
          </label>
        </section>

        <section>
          <h3>AI Assistant <InfoTip text={HELP.ai} /></h3>
          <label className="row">
            <label className="switch">
              <input type="checkbox" checked={!!settings.aiEnabled} onChange={(e) => onSettings({ aiEnabled: e.target.checked })} />
              <span className="slider" />
            </label>
            <span>{settings.aiEnabled ? 'On: the assistant panel appears in projects' : 'Off: nothing is sent to any AI'}</span>
          </label>
          <p className="muted small-text">
            Runs on your own computer with <strong>Ollama</strong> (free). Install it from ollama.com, then run{' '}
            <code>ollama pull {settings.aiModel || 'llama3.1'}</code> once. Vision AI for image descriptions comes next.
          </p>
          <label className="field">
            <span>Ollama address</span>
            <AutoField value={settings.aiUrl} onSave={(aiUrl) => onSettings({ aiUrl })} />
          </label>
          <label className="field">
            <span>Model {status && (status.connected ? <span className="ok">● connected</span> : <span className="bad">● not reachable</span>)}</span>
            {status?.models?.length ? (
              <select value={settings.aiModel} onChange={(e) => onSettings({ aiModel: e.target.value })}>
                {[...new Set([settings.aiModel, ...status.models])].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            ) : (
              <AutoField value={settings.aiModel} onSave={(aiModel) => onSettings({ aiModel })} />
            )}
          </label>
          <button className="btn btn-small" onClick={checkAi}>↻ Check connection</button>
        </section>

        <p className="meta">AI Story Telling v{info.version}</p>
      </div>
    </Modal>
  );
}
