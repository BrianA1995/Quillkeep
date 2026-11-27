import { api } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';
import InfoTip from './InfoTip.jsx';
import { HELP } from '../help.js';

export default function PreferencesModal({ info, onClose, onSettings }) {
  const dialogs = useDialogs();
  const { settings } = info;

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
          <h3>AI</h3>
          <p className="muted small-text">
            Vision AI (automatic image descriptions) and story AI will be added in the next stage. The database already has
            space set aside for AI descriptions.
          </p>
        </section>

        <p className="meta">AI Story Telling v{info.version}</p>
      </div>
    </Modal>
  );
}
