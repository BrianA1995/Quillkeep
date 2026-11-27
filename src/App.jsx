import { useCallback, useEffect, useRef, useState } from 'react';
import { api, onEvent } from './api.js';
import { useDialogs } from './components/Dialogs.jsx';
import Sidebar from './components/Sidebar.jsx';
import HomeView from './components/HomeView.jsx';
import Workspace from './components/Workspace.jsx';
import PreferencesModal from './components/PreferencesModal.jsx';
import AiPanel from './components/AiPanel.jsx';

function useTheme(theme) {
  useEffect(() => {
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

export default function App() {
  const dialogs = useDialogs();
  const [info, setInfo] = useState(null);
  const [projects, setProjects] = useState([]);
  const [view, setView] = useState({ screen: 'home' });
  const [version, setVersion] = useState(0);
  const [showPrefs, setShowPrefs] = useState(false);
  const [aiOpen, setAiOpen] = useState(true);
  const [openEntryId, setOpenEntryId] = useState(null);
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
  const loadInfo = useCallback(() => api.appInfo().then(setInfo).catch(dialogs.error), [dialogs]);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  useEffect(() => {
    api.listProjects().then(setProjects).catch(dialogs.error);
  }, [version, dialogs]);

  useTheme(info?.settings?.theme);
  useEffect(() => {
    document.documentElement.dataset.grid = info?.settings?.gridSize || 'medium';
  }, [info?.settings?.gridSize]);

  const newProject = useCallback(async () => {
    let presets = [];
    try {
      presets = (await api.templates()).presets;
    } catch {
      presets = [];
    }
    const values = await dialogs.form({
      title: 'New Project',
      okLabel: 'Create Project',
      fields: [
        { name: 'name', label: 'Project name', required: true, placeholder: 'e.g. The Lantern Keeper' },
        { name: 'description', label: 'Description (optional)', type: 'textarea', placeholder: 'Premise, genre, tone…' },
        {
          name: 'preset',
          label: 'Kind of story (sets the starting categories, change any time)',
          type: 'select',
          value: 'fantasy',
          options: presets.map((p) => ({ value: p.key, label: p.label })),
        },
      ],
    });
    if (!values) return;
    try {
      const project = await api.createProject(values);
      refresh();
      setView({ screen: 'workspace', projectId: project.id });
    } catch (err) {
      dialogs.error(err);
    }
  }, [dialogs, refresh]);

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
      onEvent('data:changed', () => handlers.current.dataChanged()),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  const current = view.screen === 'workspace' ? view.projectId ?? null : undefined;

  return (
    <div className="app">
      <Sidebar
        projects={projects}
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
        {view.screen === 'home' ? (
          <HomeView
            projects={projects}
            onOpen={(id) => setView({ screen: 'workspace', projectId: id })}
            onGlobal={() => setView({ screen: 'workspace', projectId: null })}
            onNewProject={newProject}
          />
        ) : (
          <Workspace
            key={view.projectId ?? 'global'}
            projectId={view.projectId ?? null}
            projects={projects}
            onProjectsChanged={refresh}
            onLeave={() => setView({ screen: 'home' })}
            onEntryChange={setOpenEntryId}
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
        />
      )}
      {aiEnabled && view.screen === 'workspace' && !aiOpen && (
        <button className="ai-reopen" onClick={() => setAiOpen(true)} title="Show the AI assistant">✨</button>
      )}
      {showPrefs && info && (
        <PreferencesModal
          info={info}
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
  );
}
