import { api } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';
import InfoTip from './InfoTip.jsx';
import { HELP } from '../help.js';
import AiSettings from './AiSettings.jsx';
import { useEffect, useState } from 'react';

export default function PreferencesModal({ info, onClose, onSettings, onConnectServer, onSignOut, onShareWeb }) {
  const dialogs = useDialogs();
  const { settings } = info;
  const web = info.host === 'web';
  const [webStatus, setWebStatus] = useState(null);
  useEffect(() => {
    if (!web) api.webStatus().then(setWebStatus).catch(() => {});
  }, [web]);
  const webAction = (fn) => fn().then(setWebStatus).catch(dialogs.error);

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
        {web ? (
          <section>
            <h3>Server <InfoTip text={HELP.server} /></h3>
            {info.local ? (
              <>
                <p className="muted small-text">Running as a web app on this computer, using the library in:</p>
                <div className="path-box" title={info.libraryPath}>{info.libraryPath}</div>
              </>
            ) : (
              <>
                <p className="muted small-text">Your library is stored on your story server and backed up there once a day.</p>
                <button className="btn" onClick={onSignOut}>Sign out</button>
              </>
            )}
          </section>
        ) : (
          <>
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
          <h3>Web browser <InfoTip text={HELP.webBrowser} /></h3>
          {webStatus?.running ? (
            <p className="small-text">
              <span className="ok">●</span> {webStatus.network ? 'Shared on your network at ' : 'Open on this computer at '}
              {(webStatus.network ? webStatus.addresses : [webStatus.url]).join(', ')}
            </p>
          ) : (
            <p className="muted small-text">Use this library in a web browser on this computer, or let other computers on your home network open it while this app is running.</p>
          )}
          <div className="row wrap">
            <button className="btn" onClick={() => webAction(api.openWeb)}>🌐 Open in Browser</button>
            <button className="btn" onClick={async () => (await onShareWeb()) && webAction(api.webStatus)}>📡 Share on My Network…</button>
            {webStatus?.running && <button className="btn btn-ghost-danger" onClick={() => webAction(api.stopWeb)}>Stop</button>}
          </div>
        </section>
        <section>
          <h3>Home server <InfoTip text={HELP.server} /></h3>
          <p className="muted small-text">Use the library on your own server instead of this computer, so the desktop app and web browser show the same stories.</p>
          <button className="btn" onClick={onConnectServer}>🖧 Connect to Server…</button>
        </section>
          </>
        )}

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

        <AiSettings settings={settings} onSettings={onSettings} />

        <p className="meta">AI Story Telling v{info.version}</p>
      </div>
    </Modal>
  );
}
