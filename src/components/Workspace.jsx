import { useCallback, useEffect, useState } from 'react';
import { api, imgUrl } from '../api.js';
import { useDialogs } from './Dialogs.jsx';
import EntryDetail from './EntryDetail.jsx';
import AddGlobalModal from './AddGlobalModal.jsx';

const ICON_CHOICES = ['📁', '⚔️', '🐉', '🛡️', '🚀', '🏛️', '🧪', '🎭', '🗺️', '🌿', '🐾', '🔮', '👑', '🎵', '🏴'];

export default function Workspace({ projectId, projects, onProjectsChanged, onLeave }) {
  const dialogs = useDialogs();
  const isGlobal = projectId === null;
  const [project, setProject] = useState(null);
  const [categories, setCategories] = useState([]);
  const [categoryId, setCategoryId] = useState(null); // null = all categories
  const [entries, setEntries] = useState([]);
  const [search, setSearch] = useState('');
  const [entryId, setEntryId] = useState(null);
  const [showAddGlobal, setShowAddGlobal] = useState(false);
  const [tick, setTick] = useState(0);

  const reload = useCallback(() => {
    setTick((t) => t + 1);
    onProjectsChanged();
  }, [onProjectsChanged]);

  useEffect(() => {
    (async () => {
      try {
        if (!isGlobal) setProject(await api.getProject(projectId));
        const cats = await api.listCategories(projectId);
        setCategories(cats);
        setCategoryId((cur) => (cur && !cats.some((c) => c.id === cur) ? null : cur));
      } catch (err) {
        dialogs.error(err);
      }
    })();
  }, [projectId, isGlobal, tick, dialogs]);

  useEffect(() => {
    const handle = setTimeout(() => {
      api.listEntries({ projectId, categoryId, search }).then(setEntries).catch(dialogs.error);
    }, search ? 200 : 0);
    return () => clearTimeout(handle);
  }, [projectId, categoryId, search, tick, dialogs]);

  const category = categories.find((c) => c.id === categoryId) || null;
  const title = isGlobal ? 'Global Library' : project?.name || '';

  async function editProject() {
    const values = await dialogs.form({
      title: 'Edit Project',
      okLabel: 'Save',
      fields: [
        { name: 'name', label: 'Project name', value: project.name, required: true },
        { name: 'description', label: 'Description', type: 'textarea', value: project.description },
      ],
    });
    if (!values) return;
    try {
      await api.updateProject(projectId, values);
      reload();
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function deleteProject() {
    const ok = await dialogs.confirm({
      title: 'Delete Project',
      danger: true,
      okLabel: 'Delete Project',
      message: `Delete "${project.name}" and everything that belongs only to it?\n\nGlobal Library entries used in this project are kept. This cannot be undone.`,
    });
    if (!ok) return;
    try {
      await api.deleteProject(projectId);
      onProjectsChanged();
      onLeave();
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function newCategory() {
    const fields = [
      { name: 'name', label: 'Category name', required: true, placeholder: 'e.g. Factions, Creatures, Vehicles' },
      { name: 'icon', label: 'Icon', type: 'select', options: ICON_CHOICES.map((i) => ({ value: i, label: i })) },
    ];
    if (!isGlobal) {
      fields.push({
        name: 'scope',
        label: 'Available in',
        type: 'select',
        options: [
          { value: 'project', label: 'This project only' },
          { value: 'shared', label: 'All projects and the Global Library' },
        ],
      });
    }
    const values = await dialogs.form({ title: 'New Category', okLabel: 'Create', fields });
    if (!values) return;
    try {
      const cat = await api.createCategory({
        projectId: !isGlobal && values.scope === 'project' ? projectId : null,
        name: values.name,
        icon: values.icon,
      });
      reload();
      setCategoryId(cat.id);
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function editCategory() {
    const values = await dialogs.form({
      title: 'Edit Category',
      okLabel: 'Save',
      fields: [
        { name: 'name', label: 'Category name', value: category.name, required: true },
        {
          name: 'icon',
          label: 'Icon',
          type: 'select',
          value: category.icon,
          options: [...new Set([category.icon, ...ICON_CHOICES])].map((i) => ({ value: i, label: i })),
        },
      ],
    });
    if (!values) return;
    try {
      await api.updateCategory(category.id, values);
      reload();
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function deleteCategory() {
    const ok = await dialogs.confirm({
      title: 'Delete Category',
      danger: true,
      okLabel: 'Delete',
      message: `Delete the category "${category.name}"? It must be empty.`,
    });
    if (!ok) return;
    try {
      await api.deleteCategory(category.id);
      setCategoryId(null);
      reload();
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function newEntry() {
    const values = await dialogs.form({
      title: isGlobal ? 'New Global Entry' : 'New Entry',
      okLabel: 'Create',
      message: isGlobal ? 'Global entries can be added to any project.' : undefined,
      fields: [
        {
          name: 'categoryId',
          label: 'Category',
          type: 'select',
          value: categoryId || categories[0]?.id,
          options: categories.map((c) => ({ value: c.id, label: `${c.icon} ${c.name}` })),
        },
        { name: 'name', label: 'Name', required: true, placeholder: 'e.g. Captain Mira Vale' },
      ],
    });
    if (!values) return;
    try {
      const entry = await api.createEntry({ projectId, categoryId: values.categoryId, name: values.name });
      reload();
      setEntryId(entry.id);
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function move(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= entries.length) return;
    const ids = entries.map((e) => e.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    try {
      await api.reorderEntries(ids);
      reload();
    } catch (err) {
      dialogs.error(err);
    }
  }

  if (entryId) {
    return (
      <EntryDetail
        key={entryId}
        entryId={entryId}
        projectId={projectId}
        categories={categories}
        projects={projects}
        onBack={() => setEntryId(null)}
        onOpenEntry={setEntryId}
        onChanged={reload}
      />
    );
  }

  const canReorder = !!categoryId && !search.trim();
  const isScenes = category?.kind === 'scenes';

  return (
    <div className="page">
      <header className="page-header">
        <div className="min-w-0">
          <h1 className="truncate">{isGlobal ? '🌐 ' : ''}{title}</h1>
          <p className="muted clamp-2">
            {isGlobal
              ? 'Characters, places and things shared across all of your projects. Edit them once, and every project sees the change.'
              : project?.description || 'No description yet.'}
          </p>
        </div>
        <div className="header-actions">
          {!isGlobal && project && (
            <>
              <button className="btn" onClick={editProject}>✏️ Edit</button>
              <button className="btn btn-ghost-danger" onClick={deleteProject}>🗑 Delete</button>
            </>
          )}
        </div>
      </header>

      <div className="tabs">
        <button className={`tab ${categoryId === null ? 'active' : ''}`} onClick={() => setCategoryId(null)}>
          ✦ All
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            className={`tab ${categoryId === c.id ? 'active' : ''}`}
            onClick={() => setCategoryId(c.id)}
            title={c.project_id ? 'Project-only category' : 'Shared category'}
          >
            {c.icon} {c.name} <span className="count">{c.entry_count}</span>
          </button>
        ))}
        <button className="tab tab-add" onClick={newCategory} title="Add a category">＋ Category</button>
      </div>

      <div className="toolbar">
        <input
          className="search"
          type="search"
          placeholder={`Search ${category ? category.name.toLowerCase() : 'everything'}… (names, descriptions, tags, captions)`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="toolbar-actions">
          {category && !category.builtin && (
            <>
              <button className="btn" onClick={editCategory}>Edit Category</button>
              <button className="btn btn-ghost-danger" onClick={deleteCategory}>Delete Category</button>
            </>
          )}
          {!isGlobal && (
            <button className="btn" onClick={() => setShowAddGlobal(true)}>🌐 Add from Global</button>
          )}
          <button className="btn btn-primary" onClick={newEntry}>
            ＋ New {category ? category.name.replace(/s$/, '').replace(/ & .*/, '') : 'Entry'}
          </button>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="empty-state small">
          <div className="empty-icon">{category?.icon || '✦'}</div>
          <p className="muted">
            {search ? 'Nothing matches your search.' : `Nothing here yet. Create your first ${category ? category.name.toLowerCase() : 'entry'}.`}
          </p>
        </div>
      ) : (
        <div className="entry-grid">
          {entries.map((e, i) => (
            <div key={e.id} className="entry-card" onClick={() => setEntryId(e.id)}>
              <div className="entry-cover">
                {e.cover_thumb || e.cover_file ? (
                  <img src={imgUrl(e.cover_thumb || e.cover_file)} alt="" loading="lazy" />
                ) : (
                  <span className="cover-placeholder">{e.category_icon}</span>
                )}
                {isScenes && canReorder && <span className="scene-number">{i + 1}</span>}
                {e.image_count > 0 && <span className="badge badge-count">🖼 {e.image_count}</span>}
                {e.is_global && !isGlobal && <span className="badge badge-global" title="From the Global Library">🌐</span>}
              </div>
              <div className="entry-info">
                <h3 className="truncate">{e.name}</h3>
                <div className="meta truncate">{categoryId ? e.summary || ' ' : `${e.category_icon} ${e.category_name}`}</div>
              </div>
              {canReorder && (
                <div className="reorder" onClick={(ev) => ev.stopPropagation()}>
                  <button className="icon-btn small" title="Move earlier" disabled={i === 0} onClick={() => move(i, -1)}>◀</button>
                  <button className="icon-btn small" title="Move later" disabled={i === entries.length - 1} onClick={() => move(i, 1)}>▶</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showAddGlobal && (
        <AddGlobalModal
          projectId={projectId}
          onClose={() => setShowAddGlobal(false)}
          onAdded={() => {
            setShowAddGlobal(false);
            reload();
          }}
        />
      )}
    </div>
  );
}
