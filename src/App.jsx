import { useCallback, useEffect, useRef, useState } from 'react';
import { api, isWeb, onEvent } from './api.js';
import { useDialogs } from './components/Dialogs.jsx';
import Sidebar from './components/Sidebar.jsx';
import HomeView from './components/HomeView.jsx';
import Workspace from './components/Workspace.jsx';
import PreferencesModal from './components/PreferencesModal.jsx';
import AiPanel from './components/AiPanel.jsx';
import LoginView from './components/LoginView.jsx';
import Tour from './components/Tour.jsx';
import HelpMenu from './components/HelpMenu.jsx';
import { SettingsContext } from './settingsContext.js';

// theme null = leave the page's theme alone
function useTheme(theme) {
  useEffect(() => {
    if (theme === null) return undefined;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const chosen = theme || 'book';
      const resolved = chosen === 'system' ? (media.matches ? 'dark' : 'light') : chosen;
      document.documentElement.dataset.theme = resolved;
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}

// The web version asks for the server password first.
export default function App() {
  const [authed, setAuthed] = useState(isWeb ? null : true);
  useEffect(() => {
    if (!isWeb) return undefined;
    api.session().then((s) => setAuthed(!!s.authenticated)).catch(() => setAuthed(false));
    return onEvent('auth:required', () => setAuthed(false));
  }, []);
  useTheme(authed ? null : 'book');
  if (authed === null) return null;
  if (!authed) return <LoginView onSignedIn={() => setAuthed(true)} />;
  return <StoryApp onSignOut={() => api.logout().then(() => setAuthed(false))} />;
}

function StoryApp({ onSignOut }) {
  const dialogs = useDialogs();
  const [info, setInfo] = useState(null);
  const [projects, setProjects] = useState([]);
  const [series, setSeries] = useState([]);
  const [view, setView] = useState({ screen: 'home' });
  const [version, setVersion] = useState(0);
  const [showPrefs, setShowPrefs] = useState(false);
  const [touring, setTouring] = useState(false);
  const tourChecked = useRef(false);
  const [aiOpen, setAiOpen] = useState(true);
  const [openEntryId, setOpenEntryId] = useState(null);
  const [openStoryId, setOpenStoryId] = useState(null);
  const [openRequest, setOpenRequest] = useState(null);
  const [dataVersion, setDataVersion] = useState(0);
  const aiEnabled = !!info?.settings?.aiEnabled;
  const toggleAi = async () => {
    try {
      await api.setSettings({ aiEnabled: !aiEnabled });
      setAiOpen(true);
      loadInfo();
    } catch (err) {
      dialogs.error(err);
    }
  };

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  // Walkthrough: show a project's tabs, a card and the story. Uses the example
  // project (made the first time if the library has none), else the first project.
  const tourProject = useRef(null);
  const tourGo = useCallback(
    async (place) => {
      try {
        if (place === 'home') return setView({ screen: 'home' });
        const list = await api.listProjects();
        let project = list.find((p) => p.id === tourProject.current) || list.find((p) => p.name.startsWith('Example:')) || list[0];
        if (!project) {
          project = await api.createExampleProject();
          refresh();
        }
        tourProject.current = project.id;
        const request = { projectId: project.id, section: place === 'story' ? 'story' : 'cards', id: null, n: Date.now() };
        if (place === 'card') {
          const entries = await api.listEntries({ projectId: project.id });
          const people = entries.filter((e) => e.category_kind === 'characters');
          request.id = (people.find((e) => e.primary_image_id) || people[0] || entries[0])?.id ?? null;
        }
        if (place === 'story') {
          const { nodes } = await api.storyData(project.id);
          request.storyNodeId = (nodes.find((n) => n.plain && nodes.every((m) => m.parent_id !== n.id)) || nodes[0])?.id;
        }
        setView({ screen: 'workspace', projectId: project.id });
        setOpenRequest(request);
      } catch (err) {
        dialogs.error(err);
      }
    },
    [refresh, dialogs]
  );
  const loadInfo = useCallback(() => api.appInfo().then(setInfo).catch(dialogs.error), [dialogs]);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  useEffect(() => {
    api.listProjects().then(setProjects).catch(dialogs.error);
    api.listSeries().then(setSeries).catch(dialogs.error);
  }, [version, dialogs]);

  useTheme(info?.settings?.theme);
  // The tour opens by itself the first time the app is used.
  useEffect(() => {
    if (!info || tourChecked.current) return;
    tourChecked.current = true;
    if (!info.settings.tourDone) setTouring(true);
  }, [info]);
  useEffect(() => {
    document.documentElement.dataset.grid = info?.settings?.gridSize || 'medium';
  }, [info?.settings?.gridSize]);

  // seriesId given = adding a book to that series (it starts with the previous book's categories).
  const newProject = useCallback(async (arg) => {
    const seriesId = typeof arg === 'string' ? arg : null; // buttons pass a click event
    const inSeries = seriesId ? series.find((s) => s.id === seriesId) : null;
    let presets = [];
    try {
      presets = (await api.templates()).presets;
    } catch {
      presets = [];
    }
    const values = await dialogs.form({
      title: inSeries ? `New Book in “${inSeries.name}”` : 'New Project',
      okLabel: inSeries ? 'Create Book' : 'Create Project',
      message: inSeries ? 'It starts with the same categories as the previous book. Use “Bring from another book” to carry characters over.' : undefined,
      fields: [
        { name: 'name', label: inSeries ? 'Book title' : 'Project name', required: true, placeholder: 'e.g. The Lantern Keeper' },
        { name: 'description', label: 'Description (optional)', type: 'textarea', placeholder: 'Premise, genre, tone…' },
        ...(inSeries
          ? []
          : [
              {
                name: 'preset',
                label: 'Kind of story (sets the starting categories, change any time)',
                type: 'select',
                value: 'fantasy',
                options: presets.map((p) => ({ value: p.key, label: p.label })),
              },
            ]),
      ],
    });
    if (!values) return;
    try {
      const project = await api.createProject({ ...values, seriesId });
      refresh();
      setView({ screen: 'workspace', projectId: project.id });
    } catch (err) {
      dialogs.error(err);
    }
  }, [dialogs, refresh, series]);

  async function newSeries() {
    const values = await dialogs.form({
      title: 'New Series',
      okLabel: 'Create Series',
      message: 'A series holds books in order, like a trilogy. Add books with ＋ on the series, or move an existing project in with its ✏️ Edit button.',
      fields: [
        { name: 'name', label: 'Series name', required: true, placeholder: 'e.g. The Ember Cycle' },
        { name: 'description', label: 'Description (optional)', type: 'textarea' },
      ],
    });
    if (!values) return;
    try {
      await api.createSeries(values);
      refresh();
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function editSeries(s) {
    const values = await dialogs.form({
      title: 'Edit Series',
      okLabel: 'Save',
      fields: [
        { name: 'name', label: 'Series name', required: true, value: s.name },
        { name: 'description', label: 'Description', type: 'textarea', value: s.description },
      ],
    });
    if (!values) return;
    try {
      await api.updateSeries(s.id, values);
      refresh();
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function deleteSeries(s) {
    const ok = await dialogs.confirm({
      title: 'Delete Series',
      okLabel: 'Delete Series',
      message: `Delete the series “${s.name}”?\n\nIts books are kept and become standalone projects.`,
    });
    if (!ok) return;
    try {
      await api.deleteSeries(s.id);
      refresh();
    } catch (err) {
      dialogs.error(err);
    }
  }

  // Let other computers on the home network use this app's library in a browser.
  // The first time, choose the password (saved, encrypted, for next time).
  async function shareWeb() {
    let password = null;
    if (!info?.settings?.hasSharePassword) {
      const values = await dialogs.form({
        title: 'Share on My Network',
        okLabel: 'Start Sharing',
        message: 'Other devices on your home network will be able to open your stories in a web browser while this app is open. Choose the password they sign in with (at least 4 characters). You can change it in Preferences → Browser & Sharing.',
        fields: [
          { name: 'password', label: 'Password', required: true, type: 'password' },
          { name: 'again', label: 'Type it again', required: true, type: 'password' },
        ],
      });
      if (!values) return false;
      if (values.password !== values.again) {
        dialogs.error(new Error('The two passwords don’t match.'));
        return false;
      }
      password = values.password;
    }
    try {
      await api.shareWeb(password);
      loadInfo();
      return true;
    } catch (err) {
      dialogs.error(err);
      return false;
    }
  }

  async function connectServer() {
    const values = await dialogs.form({
      title: 'Connect to Server',
      okLabel: 'Connect',
      message: 'Show the library from your home server in this window. Your library on this computer stays as it is; switch back any time from Preferences → Disconnect.',
      fields: [{ name: 'url', label: 'Server address', required: true, placeholder: 'http://192.168.1.50:8080' }],
    });
    if (!values) return;
    try {
      await api.connectServer(values.url); // the window reloads from the server
    } catch (err) {
      dialogs.error(err);
    }
  }

  // Menu events from the main process; the ref keeps handlers current.
  const handlers = useRef({});
  handlers.current = {
    newProject,
    preferences: () => setShowPrefs(true),
    libraryChanged: (path) => {
      setView({ screen: 'home' });
      refresh();
      loadInfo();
      dialogs.toast(`Library now at ${path}`);
    },
    settingsChanged: () => loadInfo(),
    connectServer,
    shareWeb,
    showTour: () => {
      setShowPrefs(false);
      setView({ screen: 'home' });
      setTouring(true);
    },
    dataChanged: () => {
      setDataVersion((v) => v + 1);
      refresh();
    },
  };
  useEffect(() => {
    const offs = [
      onEvent('menu:newProject', () => handlers.current.newProject()),
      onEvent('menu:preferences', () => handlers.current.preferences()),
      onEvent('library:changed', (p) => handlers.current.libraryChanged(p)),
      onEvent('settings:changed', () => handlers.current.settingsChanged()),
      onEvent('menu:connectServer', () => handlers.current.connectServer()),
      onEvent('menu:shareWeb', () => handlers.current.shareWeb()),
      onEvent('menu:tour', () => handlers.current.showTour()),
      onEvent('menu:aiSetup', () => setShowPrefs('ai')),
      onEvent('data:changed', () => handlers.current.dataChanged()),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  const current = view.screen === 'workspace' ? view.projectId ?? null : undefined;

  const openGuide = () => Promise.resolve(api.openGuide()).catch(dialogs.error);

  return (
    <SettingsContext.Provider value={info?.settings || {}}>
    <div className="app">
      <Sidebar
        projects={projects}
        series={series}
        onNewSeries={newSeries}
        onEditSeries={editSeries}
        onDeleteSeries={deleteSeries}
        current={view.screen === 'home' ? 'home' : current}
        libraryPath={info?.libraryPath}
        onHome={() => setView({ screen: 'home' })}
        onGlobal={() => setView({ screen: 'workspace', projectId: null })}
        onProject={(id) => setView({ screen: 'workspace', projectId: id })}
        onNewProject={newProject}
        onPreferences={() => setShowPrefs(true)}
        aiEnabled={aiEnabled}
        onToggleAi={toggleAi}
      />
      <main className="main">
        {isWeb && ( // the desktop app has Help in its menu bar
        <div className="topbar">
          <HelpMenu
            version={info?.version}
            onTour={() => handlers.current.showTour()}
            onGuide={openGuide}
            onAiSetup={() => setShowPrefs('ai')}
          />
        </div>
        )}
        {view.screen === 'home' ? (
          <HomeView
            projects={projects}
            series={series}
            onOpen={(id) => setView({ screen: 'workspace', projectId: id })}
            onGlobal={() => setView({ screen: 'workspace', projectId: null })}
            onNewProject={newProject}
          />
        ) : (
          <Workspace
            key={view.projectId ?? 'global'}
            projectId={view.projectId ?? null}
            projects={projects}
            series={series}
            onProjectsChanged={refresh}
            onLeave={() => setView({ screen: 'home' })}
            onEntryChange={setOpenEntryId}
            onStoryChange={setOpenStoryId}
            openRequest={openRequest}
            dataVersion={dataVersion}
            onOpenProject={(id) => setView({ screen: 'workspace', projectId: id })}
          />
        )}
      </main>
      {aiEnabled && view.screen === 'workspace' && aiOpen && (
        <AiPanel
          key={view.projectId ?? 'global'}
          projectId={view.projectId ?? null}
          openEntryId={openEntryId}
          onOpenEntry={(id) => setOpenRequest({ id, n: Date.now() })}
          onClose={() => setAiOpen(false)}
          reviewOn={info?.settings?.aiReview !== false}
          cardsAccess={info?.settings?.aiCards || 'edit'}
          storyAccess={info?.settings?.aiStory || 'none'}
          storyNodeId={openStoryId}
        />
      )}
      {aiEnabled && view.screen === 'workspace' && !aiOpen && (
        <button className="ai-reopen" onClick={() => setAiOpen(true)} title="Show the AI assistant">✨</button>
      )}
      {touring && (
        <Tour
          onGo={tourGo}
          onDone={() => {
            setTouring(false);
            setOpenRequest(null);
            if (!info?.settings?.tourDone) api.setSettings({ tourDone: true }).then(loadInfo).catch(() => {});
          }}
        />
      )}
      {showPrefs && info && (
        <PreferencesModal
          info={info}
          onConnectServer={() => {
            setShowPrefs(false);
            connectServer();
          }}
          onSignOut={onSignOut}
          onShareWeb={shareWeb}
          onShowTour={() => handlers.current.showTour()}
          onOpenGuide={openGuide}
          initialTab={typeof showPrefs === 'string' ? showPrefs : 'general'}
          onClose={() => setShowPrefs(false)}
          onSettings={async (patch) => {
            try {
              await api.setSettings(patch);
              loadInfo();
            } catch (err) {
              dialogs.error(err);
            }
          }}
        />
      )}
    </div>
    </SettingsContext.Provider>
  );
}
