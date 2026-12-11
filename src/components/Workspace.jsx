import { useCallback, useEffect, useState } from 'react';
import { api, imgUrl } from '../api.js';
import { useDialogs } from './Dialogs.jsx';
import EntryDetail from './EntryDetail.jsx';
import AddGlobalModal from './AddGlobalModal.jsx';
import CategoryBuilder from './CategoryBuilder.jsx';
import ProjectCategoriesModal from './ProjectCategoriesModal.jsx';
import MoreMenu from './MoreMenu.jsx';
import InfoTip from './InfoTip.jsx';
import StoryView from './StoryView.jsx';
import ImportFromBookModal from './ImportFromBookModal.jsx';
import { HELP } from '../help.js';

export default function Workspace({ projectId, projects, series = [], onProjectsChanged, onLeave, onEntryChange, onStoryChange, openRequest, dataVersion }) {
  const dialogs = useDialogs();
  const isGlobal = projectId === null;
  const [project, setProject] = useState(null);
  const [categories, setCategories] = useState([]);
  const [showEmpty, setShowEmpty] = useState(false);
  const [categoryId, setCategoryId] = useState(null); // null = all categories
  const [entries, setEntries] = useState([]);
  const [search, setSearch] = useState('');
  const [entryId, setEntryId] = useState(null);
  const [showAddGlobal, setShowAddGlobal] = useState(false);
  const [builder, setBuilder] = useState(null); // { category } | null
  const [showManage, setShowManage] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [tick, setTick] = useState(0);
  const [section, setSection] = useState(isGlobal ? 'cards' : 'story');
  const [storyNodeId, setStoryNodeId] = useState(null);

  useEffect(() => {
    onEntryChange?.(entryId);
  }, [entryId, onEntryChange]);
  useEffect(() => {
    // open a card (AI panel), or a tab and card (walkthrough)
    if (!openRequest || (openRequest.projectId !== undefined && openRequest.projectId !== projectId)) return;
    if (openRequest.section) {
      setSection(openRequest.section);
      setCategoryId(null);
    }
    if (openRequest.storyNodeId) setStoryNodeId(openRequest.storyNodeId);
    setEntryId(openRequest.id ?? null);
  }, [openRequest, projectId]);
  useEffect(() => {
    if (dataVersion) setTick((t) => t + 1);
  }, [dataVersion]);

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
  const inSeries = project?.series_id ? series.find((s) => s.id === project.series_id) : null;
  const seriesBooks = inSeries ? projects.filter((p) => p.series_id === inSeries.id).sort((a, b) => a.book_order - b.book_order) : [];
  const bookLabel = inSeries ? `${inSeries.name} · Book ${seriesBooks.findIndex((p) => p.id === projectId) + 1} of ${seriesBooks.length}` : '';
  const title = isGlobal ? 'Global Library' : project?.name || '';

  async function editProject() {
    const values = await dialogs.form({
      title: 'Edit Project',
      okLabel: 'Save',
      fields: [
        { name: 'name', label: 'Project name', value: project.name, required: true },
        { name: 'description', label: 'Description', type: 'textarea', value: project.description },
        {
          name: 'seriesId',
          label: 'Series',
          type: 'select',
          value: project.series_id || '',
          options: [{ value: '', label: '— Standalone —' }, ...series.map((s) => ({ value: s.id, label: `📚 ${s.name}` }))],
        },
      ],
    });
    if (!values) return;
    try {
      await api.updateProject(projectId, { ...values, seriesId: values.seriesId || null });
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

  const newCategory = () => setBuilder({ category: null });
  const editCategory = (c = category) => setBuilder({ category: c });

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

  // categories with nothing in them yet are tucked away (the New Entry window still lists them all)
  const hiddenCount = showEmpty ? 0 : categories.filter((c) => !c.entry_count && c.id !== categoryId).length;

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
        version={tick}
        onOpenStory={(id) => {
          setStoryNodeId(id);
          setSection('story');
          setEntryId(null);
        }}
      />
    );
  }

  const canReorder = !!categoryId && !search.trim();
  const isScenes = category?.kind === 'scenes';

  return (
    <div className="page">
      <header className="page-header">
        <div className="min-w-0">
          {bookLabel && <div className="series-label">📚 {bookLabel}</div>}
          <h1 className="truncate">
            {isGlobal ? '🌐 ' : ''}{title}
            {isGlobal && <InfoTip text={HELP.globalLibrary} />}
          </h1>
          <p className="muted clamp-2">
            {isGlobal
              ? 'Characters, places and things shared across all of your projects. Edit them once, and every project sees the change.'
              : project?.description || 'No description yet.'}
          </p>
        </div>
        <div className="header-actions">
          {!isGlobal && project && (
            <>
              <button className="btn" onClick={() => setShowManage(true)}>🗂 Categories</button>
              <MoreMenu
                items={[
                  projects.length > 1 && { label: '📥 Bring from another book…', onClick: () => setShowImport(true), title: 'Bring characters, places and more from another book' },
                  { label: '✏️ Edit name and description', onClick: editProject },
                  { label: '🗑 Delete this book', onClick: deleteProject, danger: true },
                ]}
              />
            </>
          )}
        </div>
      </header>

      {!isGlobal && (
        <div className="section-switch" data-tour="tabs">
          <button className={section === 'story' ? 'active' : ''} onClick={() => setSection('story')}>📖 Story</button>
          <button className={section === 'cards' ? 'active' : ''} onClick={() => setSection('cards')}>🗂 Story Cards</button>
        </div>
      )}

      {section === 'story' ? (
        <StoryView
          projectId={projectId}
          projectName={project?.name || ''}
          nodeId={storyNodeId}
          onSelectNode={setStoryNodeId}
          onOpenEntry={setEntryId}
          onShown={onStoryChange}
          version={tick}
        />
      ) : (
        <>
      <div className="tabs" data-tour="categories">
        <button className={`tab ${categoryId === null ? 'active' : ''}`} onClick={() => setCategoryId(null)}>
          ✦ All
        </button>
        {categories.filter((c) => showEmpty || c.entry_count > 0 || c.id === categoryId).map((c) => (
          <button
            key={c.id}
            className={`tab ${categoryId === c.id ? 'active' : ''}`}
            onClick={() => setCategoryId(c.id)}
            title={c.project_id ? 'Project-only category' : 'Shared category'}
          >
            {c.icon} {c.name} <span className="count">{c.entry_count}</span>
          </button>
        ))}
        {hiddenCount > 0 && (
          <button className="tab tab-add" onClick={() => setShowEmpty(true)} title="Show the categories that have nothing in them yet">⋯ {hiddenCount} empty</button>
        )}
        {showEmpty && (
          <button className="tab tab-add" onClick={() => setShowEmpty(false)}>Hide empty</button>
        )}
        <button className="tab tab-add" onClick={newCategory} title="Build a custom category">＋ Category</button>
        <InfoTip text={HELP.categoryTabs} />
      </div>

      <div className="toolbar" data-tour="toolbar-cards">
        <input
          className="search"
          type="search"
          placeholder={`Search ${category ? category.name.toLowerCase() : 'everything'}… (names, descriptions, tags, captions)`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <InfoTip text={HELP.search} />
        <div className="toolbar-actions">
          {category && !category.builtin && (
            <MoreMenu
              label="⋯ Category"
              items={[
                { label: '✎ Edit layout', onClick: () => editCategory() },
                { label: '🗑 Delete category', onClick: deleteCategory, danger: true },
              ]}
            />
          )}
          {!isGlobal && (
            <>
              <button className="btn" onClick={() => setShowAddGlobal(true)}>🌐 Add from Global</button>
              <InfoTip text={HELP.addFromGlobal} />
            </>
          )}
          <button className="btn btn-primary" onClick={newEntry}>
            ＋ New {category ? category.name.replace(/s$/, '').replace(/ & .*/, '') : 'Entry'}
          </button>
        </div>
      </div>

      {category?.description && <p className="muted category-desc">{category.icon} {category.description}</p>}

      {entries.length === 0 ? (
        <div className="empty-state small">
          <div className="empty-icon">{category?.icon || '✦'}</div>
          <p className="muted">
            {search ? 'Nothing matches your search.' : `Nothing here yet. Create your first ${category ? category.name.toLowerCase() : 'entry'}.`}
          </p>
        </div>
      ) : (
        <div className="entry-grid" data-tour="cards">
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

        </>
      )}

      {showImport && project && (
        <ImportFromBookModal
          project={projects.find((p) => p.id === projectId) || project}
          projects={projects}
          onClose={() => setShowImport(false)}
          onDone={() => {
            setShowImport(false);
            reload();
          }}
        />
      )}

      {showManage && (
        <ProjectCategoriesModal
          projectId={projectId}
          onClose={() => setShowManage(false)}
          onChanged={reload}
          onBuild={() => {
            setShowManage(false);
            newCategory();
          }}
          onEdit={(c) => {
            setShowManage(false);
            editCategory(c);
          }}
        />
      )}

      {builder && (
        <CategoryBuilder
          category={builder.category}
          projectId={projectId}
          onClose={() => setBuilder(null)}
          onSaved={(cat) => {
            setBuilder(null);
            reload();
            setCategoryId(cat.id);
            dialogs.toast(`Category “${cat.name}” saved`);
          }}
        />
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
