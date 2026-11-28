import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';
import InfoTip from './InfoTip.jsx';
import { HELP } from '../help.js';
import AiSettings from './AiSettings.jsx';

// Preferences in three tabs. What appears depends on where the app runs:
//   desktop "personal" edition: no passwords or sharing at all
//   desktop "network"/"full":   sharing on the home network and connecting to a server
//   web (browser):              server info and sign out
export default function PreferencesModal({ info, onClose, onSettings, onConnectServer, onSignOut, onShareWeb, onShowTour, onOpenGuide, initialTab = 'general' }) {
  const dialogs = useDialogs();
  const { settings } = info;
  const web = info.host === 'web';
  const network = !web && info.edition !== 'personal';
  const [tab, setTab] = useState(initialTab);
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

  async function setPassword() {
    const values = await dialogs.form({
      title: settings.hasSharePassword ? 'Change Sharing Password' : 'Set Sharing Password',
      okLabel: 'Save',
      message: 'People on your home network type this password to open your stories in their browser. Use at least 4 characters.',
      fields: [
        { name: 'password', label: 'New password', type: 'password', required: true },
        { name: 'again', label: 'Type it again', type: 'password', required: true },
      ],
    });
    if (!values) return;
    if (values.password !== values.again) return dialogs.error(new Error('The two passwords don’t match.'));
    await onSettings({ sharePassword: values.password });
    api.webStatus().then(setWebStatus).catch(() => {});
    dialogs.toast('Sharing password saved');
  }

  const tabs = [
    ['general', 'General'],
    ...(web ? [] : [['sharing', 'Browser & Sharing']]),
    ['ai', 'AI'],
  ];

  return (
    <Modal title="Preferences" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <div className="section-switch prefs-tabs">
        {tabs.map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      <div className="prefs">
        {tab === 'general' && (
          <>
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

            <section>
              <h3>Help</h3>
              <div className="row wrap">
                <button className="btn" onClick={onShowTour}>🧭 Show the Tour Again</button>
                <button className="btn" onClick={onOpenGuide}>📘 Open the User Guide</button>
              </div>
            </section>
          </>
        )}

        {tab === 'sharing' && (
          <>
            <section>
              <h3>Web browser on this computer <InfoTip text={HELP.webBrowser} /></h3>
              <p className="muted small-text">Open your library in a web browser on this computer only. Nothing is shared and no password is needed.</p>
              <div className="row wrap">
                <button className="btn" onClick={() => webAction(api.openWeb)}>🌐 Open in Browser</button>
                {webStatus?.running && !webStatus.network && (
                  <>
                    <span className="small-text"><span className="ok">●</span> Open at {webStatus.url}</span>
                    <button className="btn btn-small btn-ghost-danger" onClick={() => webAction(api.stopWeb)}>Stop</button>
                  </>
                )}
              </div>
            </section>

            {network ? (
              <>
                <section>
                  <h3>Network sharing <InfoTip text={HELP.sharing} /></h3>
                  <p className="muted small-text">
                    Let phones, tablets and other computers on your home network open your stories in a web browser while this app is open.
                  </p>
                  <div className="row wrap">
                    <span className="small-text">Password: {settings.hasSharePassword ? <strong>set ✓</strong> : <span className="bad">not set yet</span>}</span>
                    <button className="btn btn-small" onClick={setPassword}>{settings.hasSharePassword ? 'Change Password…' : 'Set Password…'}</button>
                  </div>
                  <label className="row">
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={!!settings.shareOnStart}
                        disabled={!settings.hasSharePassword}
                        onChange={(e) => onSettings({ shareOnStart: e.target.checked })}
                      />
                      <span className="slider" />
                    </label>
                    <span>Start sharing automatically when the app opens</span>
                  </label>
                  {webStatus?.running && webStatus.network ? (
                    <div className="share-status">
                      <p className="small-text"><span className="ok">●</span> Sharing now. On another device, open:</p>
                      {webStatus.addresses.map((a) => <div key={a} className="path-box">{a}</div>)}
                      <button className="btn btn-ghost-danger" onClick={() => webAction(api.stopWeb)}>Stop Sharing</button>
                    </div>
                  ) : (
                    <button className="btn btn-primary" onClick={async () => (await onShareWeb()) && webAction(api.webStatus)}>📡 Start Sharing</button>
                  )}
                </section>
                <section>
                  <h3>Home server <InfoTip text={HELP.server} /></h3>
                  <p className="muted small-text">Use the library on your own server (e.g. on Proxmox) instead of this computer.</p>
                  <button className="btn" onClick={onConnectServer}>🖧 Connect to Server…</button>
                </section>
              </>
            ) : (
              <section>
                <h3>Sharing</h3>
                <p className="muted small-text">
                  This is the single-person version: everything stays on this computer, so there are no passwords to set. Sharing with
                  other devices at home will come in a separate network version.
                </p>
              </section>
            )}
          </>
        )}

        {tab === 'ai' && <AiSettings settings={settings} onSettings={onSettings} onOpenGuide={onOpenGuide} />}

        <p className="meta">
          AI Story Telling v{info.version}
          {info.edition === 'personal' ? ' · single-person version' : info.edition === 'network' ? ' · network version' : ''}
        </p>
      </div>
    </Modal>
  );
}
