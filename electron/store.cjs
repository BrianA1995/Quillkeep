// All story data operations. Every function works against the currently
// open library (getLib() so the library can be swapped when the user moves it).
const { randomUUID } = require('crypto');
const { cleanParts, compose } = require('./outfit.cjs');
const { cleanStyle } = require('./writing-style.cjs');
const { cleanTags } = require('./picture-tags.cjs');
const { defaultFor } = require('./section-prompts.cjs');
const { templateFor, BUILTIN_CATEGORIES, PRESETS, normalizeTemplate } = require('./templates.cjs');

const now = () => new Date().toISOString();

function parseEntry(row) {
  if (!row) return row;
  let tags = [];
  try {
    tags = JSON.parse(row.tags || '[]');
  } catch {
    tags = [];
  }
  return { ...row, tags, is_global: row.project_id === null };
}

// SQL fragment selecting the entries visible in a scope: a project sees its
// own entries plus global entries linked into it; null = the Global Library.
function scope(projectId) {
  if (projectId) {
    return {
      sql: '(e.project_id = ? OR e.id IN (SELECT entry_id FROM project_global_links WHERE project_id = ?))',
      params: [projectId, projectId],
    };
  }
  return { sql: 'e.project_id IS NULL', params: [] };
}

const ENTRY_SELECT = `
  SELECT e.*, c.name AS category_name, c.icon AS category_icon, c.kind AS category_kind,
         pi.thumb_path AS cover_thumb, pi.file_path AS cover_file,
         (SELECT COUNT(*) FROM images i WHERE i.entry_id = e.id) AS image_count
  FROM entries e
  JOIN categories c ON c.id = e.category_id
  LEFT JOIN images pi ON pi.id = e.primary_image_id`;

function createStore(getLib) {
  const lib = () => getLib();
  const db = () => getLib().db;

  function requireRow(sql, params, what) {
    const row = db().get(sql, params);
    if (!row) throw new Error(`${what} not found`);
    return row;
  }

  // ---------- Projects ----------
  function listProjects() {
    return db().all(
      `SELECT p.*,
         (SELECT COUNT(*) FROM entries e WHERE e.project_id = p.id) AS local_count,
         (SELECT COUNT(*) FROM project_global_links l WHERE l.project_id = p.id) AS global_count,
         (SELECT COALESCE(i.thumb_path, i.file_path) FROM entries e
            JOIN images i ON i.id = e.primary_image_id
            WHERE e.project_id = p.id ORDER BY e.sort_order, e.created_at LIMIT 1) AS cover
       FROM projects p ORDER BY p.updated_at DESC`
    );
  }

  function getProject(id) {
    return requireRow('SELECT * FROM projects WHERE id = ?', [id], 'Project');
  }

  // The story's own writing style (see writing-style.cjs).
  function getStyle(id) {
    return cleanStyle(getProject(id).writing_style);
  }
  function setStyle(id, style) {
    getProject(id);
    db().tx(() => db().run('UPDATE projects SET writing_style = ? WHERE id = ?', [JSON.stringify(cleanStyle(style)), id]));
    return getStyle(id);
  }

  // The AI prompt for one section of a card: the writer's own, or the built-in one.
  function sectionPrompt(entryId, sectionKey) {
    const entry = getEntry(entryId);
    const section = entry.template.sections.find((s) => s.key === sectionKey);
    if (!section) throw new Error('That section has no AI prompt.');
    const built = defaultFor(section);
    const own = db().get('SELECT prompt, use_pictures FROM ai_section_prompts WHERE category_id = ? AND section_key = ?', [entry.category_id, sectionKey]);
    return {
      prompt: own?.prompt?.trim() || built.prompt,
      usePictures: own && own.use_pictures !== null ? !!own.use_pictures : built.usePictures,
      isDefault: !own,
      defaultPrompt: built.prompt,
      categoryName: entry.category_name,
    };
  }
  // Saves for every card of this card's category. An empty prompt with the default picture choice resets it.
  function setSectionPrompt(entryId, sectionKey, { prompt = '', usePictures } = {}) {
    const entry = getEntry(entryId);
    const built = sectionPrompt(entryId, sectionKey);
    const text = String(prompt).trim().slice(0, 3000);
    const same = !text || text === built.defaultPrompt.trim();
    db().tx(() => {
      if (same && usePictures === defaultFor(entry.template.sections.find((s) => s.key === sectionKey)).usePictures) {
        db().run('DELETE FROM ai_section_prompts WHERE category_id = ? AND section_key = ?', [entry.category_id, sectionKey]);
      } else {
        db().run('INSERT OR REPLACE INTO ai_section_prompts (category_id, section_key, prompt, use_pictures) VALUES (?, ?, ?, ?)', [
          entry.category_id, sectionKey, same ? '' : text, usePictures === undefined ? null : usePictures ? 1 : 0,
        ]);
      }
    });
    return sectionPrompt(entryId, sectionKey);
  }

  const lastBook = (seriesId) =>
    seriesId ? db().get('SELECT * FROM projects WHERE series_id = ? ORDER BY book_order DESC LIMIT 1', [seriesId]) : null;

  // A book added to a series without a preset starts with the previous book's categories.
  function createProject({ name, description = '', preset = null, seriesId = null }) {
    if (!name || !name.trim()) throw new Error('Project name is required');
    if (seriesId) getSeries(seriesId);
    const previous = lastBook(seriesId);
    const id = randomUUID();
    const t = now();
    db().tx(() => {
      db().run(
        'INSERT INTO projects (id, name, description, series_id, book_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, name.trim(), description, seriesId, previous ? previous.book_order + 1 : 0, t, t]
      );
      if (previous && !preset) {
        db().run(
          'INSERT INTO project_hidden_categories (project_id, category_id) SELECT ?, category_id FROM project_hidden_categories WHERE project_id = ?',
          [id, previous.id]
        );
      }
    });
    if (preset && preset !== 'all') applyPreset(id, preset);
    return getProject(id);
  }

  // seriesId: undefined = leave as is, null = standalone. Moving appends it as the last book.
  function updateProject(id, { name, description, seriesId }) {
    const p = getProject(id);
    const moving = seriesId !== undefined && (seriesId || null) !== p.series_id;
    if (moving && seriesId) getSeries(seriesId);
    const previous = moving ? lastBook(seriesId) : null;
    db().tx(() =>
      db().run('UPDATE projects SET name = ?, description = ?, series_id = ?, book_order = ?, updated_at = ? WHERE id = ?', [
        name !== undefined && name.trim() ? name.trim() : p.name,
        description !== undefined ? description : p.description,
        moving ? seriesId || null : p.series_id,
        moving ? (previous ? previous.book_order + 1 : 0) : p.book_order,
        now(),
        id,
      ])
    );
    return getProject(id);
  }

  // ---------- Series (books in reading order) ----------
  function listSeries() {
    return db().all('SELECT * FROM series ORDER BY name COLLATE NOCASE');
  }

  function getSeries(id) {
    return requireRow('SELECT * FROM series WHERE id = ?', [id], 'Series');
  }

  function createSeries({ name, description = '' }) {
    if (!name || !name.trim()) throw new Error('Series name is required');
    const id = randomUUID();
    const t = now();
    db().tx(() =>
      db().run('INSERT INTO series (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [id, name.trim(), description, t, t])
    );
    return getSeries(id);
  }

  function updateSeries(id, { name, description }) {
    const s = getSeries(id);
    db().tx(() =>
      db().run('UPDATE series SET name = ?, description = ?, updated_at = ? WHERE id = ?', [
        name && name.trim() ? name.trim() : s.name,
        description !== undefined ? description : s.description,
        now(),
        id,
      ])
    );
    return getSeries(id);
  }

  // The books are kept and become standalone.
  function deleteSeries(id) {
    getSeries(id);
    db().tx(() => db().run('DELETE FROM series WHERE id = ?', [id]));
  }

  function reorderBooks(ids) {
    db().tx(() => ids.forEach((id, i) => db().run('UPDATE projects SET book_order = ? WHERE id = ?', [i, id])));
  }

  // Bring cards from one book into another (e.g. a sequel).
  // mode 'copy': the new book gets its own version it can change freely.
  // mode 'link': one shared card (moved to the Global Library) used by both books.
  // Connections between brought cards and the source book's name tags come along.
  function importFromBook(targetProjectId, sourceProjectId, entryIds, { mode = 'copy' } = {}) {
    getProject(targetProjectId);
    getProject(sourceProjectId);
    const newId = {};
    const categoryCopies = {};
    const skipped = [];
    for (const id of entryIds) {
      const e = requireRow('SELECT * FROM entries WHERE id = ?', [id], 'Entry');
      try {
        if (e.project_id === null || mode === 'link') {
          if (e.project_id !== null) makeGlobal(id, sourceProjectId);
          linkGlobals(targetProjectId, [id]);
          newId[id] = id;
          continue;
        }
        const cat = parseCategory(db().get('SELECT * FROM categories WHERE id = ?', [e.category_id]));
        if (cat.project_id && !categoryCopies[cat.id]) {
          categoryCopies[cat.id] = createCategory({
            projectId: targetProjectId, name: cat.name, icon: cat.icon, description: cat.description, template: cat.template,
          }).id;
        }
        newId[id] = copyEntry(id, targetProjectId, { categoryId: categoryCopies[cat.id] }).id;
      } catch (err) {
        skipped.push(`${e.name}: ${err.message}`);
      }
    }
    const brought = Object.keys(newId);
    if (brought.length) {
      const marks = brought.map(() => '?').join(',');
      db().tx(() => {
        for (const l of db().all(`SELECT * FROM entry_links WHERE from_entry_id IN (${marks}) AND to_entry_id IN (${marks})`, [...brought, ...brought])) {
          const from = newId[l.from_entry_id];
          const to = newId[l.to_entry_id];
          if (from === l.from_entry_id && to === l.to_entry_id) continue; // shared cards already share the link
          db().run('INSERT INTO entry_links (id, from_entry_id, to_entry_id, role, created_at) VALUES (?, ?, ?, ?, ?)', [randomUUID(), from, to, l.role, now()]);
        }
        for (const t of db().all(
          `SELECT t.term, t.entry_id, g.name AS group_name FROM story_terms t LEFT JOIN image_groups g ON g.id = t.group_id
           WHERE t.project_id = ? AND t.entry_id IN (${marks})`,
          [sourceProjectId, ...brought]
        )) {
          // an outfit tag follows the copied card's outfit of the same name
          const group = t.group_name
            ? db().get('SELECT id FROM image_groups WHERE entry_id = ? AND name = ?', [newId[t.entry_id], t.group_name])
            : null;
          db().run('INSERT OR IGNORE INTO story_terms (project_id, term, entry_id, group_id) VALUES (?, ?, ?, ?)', [
            targetProjectId, t.term, newId[t.entry_id], group ? group.id : null,
          ]);
        }
        touchProject(targetProjectId);
      });
    }
    return { brought: brought.length, skipped };
  }

  function touchProject(projectId) {
    if (projectId) db().run('UPDATE projects SET updated_at = ? WHERE id = ?', [now(), projectId]);
  }

  function deleteProject(id) {
    getProject(id);
    const files = db().all(
      'SELECT i.file_path, i.thumb_path FROM images i JOIN entries e ON e.id = i.entry_id WHERE e.project_id = ?',
      [id]
    );
    files.push(...db().all('SELECT s.file_path, s.thumb_path FROM story_images s JOIN story_nodes n ON n.id = s.node_id WHERE n.project_id = ?', [id]));
    db().tx(() => {
      db().run('DELETE FROM entries WHERE project_id = ?', [id]);
      db().run('DELETE FROM projects WHERE id = ?', [id]);
    });
    lib().removeUnusedFiles(files);
  }

  // ---------- Categories ----------
  function parseCategory(c) {
    if (!c) return c;
    let template = null;
    if (c.template) {
      try {
        template = JSON.parse(c.template);
      } catch {
        template = null;
      }
    }
    return { ...c, template, hidden: !!c.hidden };
  }

  // The profile template for a category: its own (from the builder) or the built-in one for its kind.
  function resolveTemplate(category) {
    const c = typeof category.template === 'string' || category.template === null ? parseCategory(category) : category;
    return c.template || templateFor(c.kind);
  }

  // includeHidden: also return categories this project has switched off (flagged hidden).
  function listCategories(projectId = null, { includeHidden = false } = {}) {
    const s = scope(projectId);
    const rows = db().all(
      `SELECT c.*,
         (SELECT COUNT(*) FROM entries e WHERE e.category_id = c.id AND ${s.sql}) AS entry_count,
         ${projectId ? 'EXISTS (SELECT 1 FROM project_hidden_categories h WHERE h.project_id = ? AND h.category_id = c.id)' : '0'} AS hidden
       FROM categories c
       WHERE c.project_id IS NULL ${projectId ? 'OR c.project_id = ?' : ''}
       ORDER BY c.builtin DESC, c.sort_order, c.name COLLATE NOCASE`,
      projectId ? [...s.params, projectId, projectId] : s.params
    ).map(parseCategory);
    return includeHidden ? rows : rows.filter((c) => !c.hidden);
  }

  function setCategoryHidden(projectId, categoryId, hidden) {
    getProject(projectId);
    requireRow('SELECT id FROM categories WHERE id = ?', [categoryId], 'Category');
    db().tx(() => {
      if (hidden) {
        db().run('INSERT OR IGNORE INTO project_hidden_categories (project_id, category_id) VALUES (?, ?)', [projectId, categoryId]);
      } else {
        db().run('DELETE FROM project_hidden_categories WHERE project_id = ? AND category_id = ?', [projectId, categoryId]);
      }
    });
  }

  // Switch a project to a genre preset: built-ins not in the preset are hidden.
  function applyPreset(projectId, presetKey) {
    const preset = PRESETS.find((p) => p.key === presetKey);
    if (!preset) throw new Error('Unknown preset');
    db().tx(() => {
      for (const c of BUILTIN_CATEGORIES) {
        if (preset.categories.includes(c.id)) {
          db().run('DELETE FROM project_hidden_categories WHERE project_id = ? AND category_id = ?', [projectId, c.id]);
        } else {
          db().run('INSERT OR IGNORE INTO project_hidden_categories (project_id, category_id) VALUES (?, ?)', [projectId, c.id]);
        }
      }
    });
  }

  function createCategory({ projectId = null, name, icon = '📁', description = '', template = null }) {
    if (!name || !name.trim()) throw new Error('Category name is required');
    const tpl = template ? normalizeTemplate(template) : null;
    const id = randomUUID();
    const max = db().get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories').m;
    db().tx(() =>
      db().run(
        `INSERT INTO categories (id, project_id, name, icon, kind, builtin, sort_order, template, description)
         VALUES (?, ?, ?, ?, 'custom', 0, ?, ?, ?)`,
        [id, projectId, name.trim(), icon || '📁', max + 1, tpl ? JSON.stringify(tpl) : null, String(description || '')]
      )
    );
    return parseCategory(db().get('SELECT * FROM categories WHERE id = ?', [id]));
  }

  function updateCategory(id, { name, icon, description, template }) {
    const c = parseCategory(requireRow('SELECT * FROM categories WHERE id = ?', [id], 'Category'));
    if (template !== undefined && c.builtin) throw new Error('Built-in category layouts cannot be changed');
    const tpl = template ? normalizeTemplate(template, c.template || templateFor(c.kind)) : c.template;
    db().tx(() =>
      db().run('UPDATE categories SET name = ?, icon = ?, description = ?, template = ? WHERE id = ?', [
        name && name.trim() ? name.trim() : c.name,
        icon || c.icon,
        description !== undefined ? String(description) : c.description,
        tpl ? JSON.stringify(tpl) : null,
        id,
      ])
    );
    return parseCategory(db().get('SELECT * FROM categories WHERE id = ?', [id]));
  }

  // Names of entries in a category, for "pick from category" dropdowns (e.g. Race).
  // Includes everything visible in the project plus every global entry.
  function refOptions(projectId, categoryId) {
    const s = scope(projectId);
    return db()
      .all(
        `SELECT DISTINCT e.id, e.name FROM entries e
         WHERE e.category_id = ? AND (${s.sql} OR e.project_id IS NULL)
         ORDER BY e.name COLLATE NOCASE`,
        [categoryId, ...s.params]
      );
  }

  function deleteCategory(id) {
    const c = requireRow('SELECT * FROM categories WHERE id = ?', [id], 'Category');
    if (c.builtin) throw new Error('Built-in categories cannot be deleted');
    const used = db().get('SELECT COUNT(*) AS n FROM entries WHERE category_id = ?', [id]).n;
    if (used) throw new Error(`This category still has ${used} entr${used === 1 ? 'y' : 'ies'}. Move or delete them first.`);
    db().tx(() => db().run('DELETE FROM categories WHERE id = ?', [id]));
  }

  // ---------- Entries ----------
  function listEntries({ projectId = null, categoryId = null, search = '' } = {}) {
    const s = scope(projectId);
    const where = [s.sql];
    const params = [...s.params];
    if (projectId) {
      where.push('e.category_id NOT IN (SELECT category_id FROM project_hidden_categories WHERE project_id = ?)');
      params.push(projectId);
    }
    if (categoryId) {
      where.push('e.category_id = ?');
      params.push(categoryId);
    }
    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      where.push(`(e.name LIKE ? OR e.summary LIKE ? OR e.description LIKE ? OR e.notes LIKE ? OR e.tags LIKE ?
        OR EXISTS (SELECT 1 FROM images i WHERE i.entry_id = e.id
                   AND (i.caption LIKE ? OR i.view_label LIKE ? OR i.ai_description LIKE ?))
        OR EXISTS (SELECT 1 FROM entry_details d WHERE d.entry_id = e.id AND (d.value LIKE ? OR d.label LIKE ?))
        OR EXISTS (SELECT 1 FROM image_groups g WHERE g.entry_id = e.id
                   AND (g.name LIKE ? OR g.description LIKE ? OR g.usage LIKE ?)))`);
      params.push(q, q, q, q, q, q, q, q, q, q, q, q, q);
    }
    return db()
      .all(`${ENTRY_SELECT} WHERE ${where.join(' AND ')} ORDER BY e.sort_order, e.name COLLATE NOCASE`, params)
      .map(parseEntry);
  }

  function getEntry(id) {
    const entry = parseEntry(requireRow(`${ENTRY_SELECT} WHERE e.id = ?`, [id], 'Entry'));
    entry.images = db().all('SELECT * FROM images WHERE entry_id = ? ORDER BY sort_order, created_at', [id]);
    entry.template_kind = entry.category_kind;
    entry.template = resolveTemplate(db().get('SELECT * FROM categories WHERE id = ?', [entry.category_id]));
    entry.details = db().all('SELECT * FROM entry_details WHERE entry_id = ? ORDER BY sort_order, rowid', [id]);
    entry.sections = db().all('SELECT * FROM entry_sections WHERE entry_id = ? ORDER BY sort_order, created_at', [id]);
    entry.groups = db().all(
      `SELECT g.*, (SELECT COUNT(*) FROM images i WHERE i.group_id = g.id) AS image_count
       FROM image_groups g WHERE g.entry_id = ? ORDER BY g.sort_order, g.created_at`,
      [id]
    ).map(withParts);
    entry.links = db().all(
      `SELECT l.id, l.role, l.to_entry_id AS entry_id, o.name, o.project_id, c.icon AS category_icon,
              c.name AS category_name, COALESCE(pi.thumb_path, pi.file_path) AS cover
       FROM entry_links l JOIN entries o ON o.id = l.to_entry_id
       JOIN categories c ON c.id = o.category_id
       LEFT JOIN images pi ON pi.id = o.primary_image_id
       WHERE l.from_entry_id = ? ORDER BY c.sort_order, o.name COLLATE NOCASE`,
      [id]
    );
    entry.backlinks = db().all(
      `SELECT l.id, l.role, l.from_entry_id AS entry_id, o.name, o.project_id, c.icon AS category_icon,
              c.name AS category_name, COALESCE(pi.thumb_path, pi.file_path) AS cover
       FROM entry_links l JOIN entries o ON o.id = l.from_entry_id
       JOIN categories c ON c.id = o.category_id
       LEFT JOIN images pi ON pi.id = o.primary_image_id
       WHERE l.to_entry_id = ? ORDER BY c.sort_order, o.name COLLATE NOCASE`,
      [id]
    );
    entry.projects = entry.is_global
      ? db().all(
          `SELECT p.id, p.name FROM project_global_links l JOIN projects p ON p.id = l.project_id
           WHERE l.entry_id = ? ORDER BY p.name COLLATE NOCASE`,
          [id]
        )
      : db().all('SELECT id, name FROM projects WHERE id = ?', [entry.project_id]);
    return entry;
  }

  function createEntry({ projectId = null, categoryId, name }) {
    if (!name || !name.trim()) throw new Error('Name is required');
    const cat = requireRow('SELECT * FROM categories WHERE id = ?', [categoryId], 'Category');
    if (cat.project_id && cat.project_id !== projectId) throw new Error('Category belongs to another project');
    const id = randomUUID();
    const t = now();
    db().tx(() => {
      const max = db().get(
        'SELECT COALESCE(MAX(sort_order), -1) AS m FROM entries WHERE category_id = ? AND project_id IS ?',
        [categoryId, projectId]
      ).m;
      db().run(
        `INSERT INTO entries (id, project_id, category_id, name, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, projectId, categoryId, name.trim(), max + 1, t, t]
      );
      touchProject(projectId);
    });
    return getEntry(id);
  }

  const EDITABLE = ['name', 'summary', 'description', 'notes', 'tags', 'category_id'];

  function updateEntry(id, patch) {
    const entry = requireRow('SELECT * FROM entries WHERE id = ?', [id], 'Entry');
    const sets = [];
    const params = [];
    for (const key of EDITABLE) {
      if (patch[key] === undefined) continue;
      let value = patch[key];
      if (key === 'name') {
        value = String(value).trim();
        if (!value) throw new Error('Name is required');
      }
      if (key === 'tags') {
        const clean = [...new Set((value || []).map((t) => String(t).trim()).filter(Boolean))];
        value = JSON.stringify(clean);
      }
      if (key === 'category_id') {
        const cat = requireRow('SELECT * FROM categories WHERE id = ?', [value], 'Category');
        if (cat.project_id && cat.project_id !== entry.project_id) {
          throw new Error(
            entry.project_id === null
              ? 'Global entries can only use shared categories'
              : 'That category belongs to another project'
          );
        }
      }
      sets.push(`${key} = ?`);
      params.push(value);
    }
    if (sets.length) {
      sets.push('updated_at = ?');
      params.push(now(), id);
      db().tx(() => {
        db().run(`UPDATE entries SET ${sets.join(', ')} WHERE id = ?`, params);
        touchProject(entry.project_id);
      });
    }
    return getEntry(id);
  }

  function deleteEntry(id) {
    requireRow('SELECT id FROM entries WHERE id = ?', [id], 'Entry');
    const files = db().all('SELECT file_path, thumb_path FROM images WHERE entry_id = ?', [id]);
    db().tx(() => db().run('DELETE FROM entries WHERE id = ?', [id]));
    lib().removeUnusedFiles(files);
  }

  function reorderEntries(ids) {
    db().tx(() => ids.forEach((id, i) => db().run('UPDATE entries SET sort_order = ? WHERE id = ?', [i, id])));
  }

  // Move a project entry into the Global Library, keeping it linked to the project.
  function makeGlobal(id, projectId) {
    const entry = requireRow('SELECT * FROM entries WHERE id = ?', [id], 'Entry');
    if (entry.project_id === null) return getEntry(id);
    const cat = requireRow('SELECT * FROM categories WHERE id = ?', [entry.category_id], 'Category');
    if (cat.project_id) {
      throw new Error(`"${cat.name}" is a project-only category. Change the entry to a shared category before making it global.`);
    }
    db().tx(() => {
      db().run('UPDATE entries SET project_id = NULL, updated_at = ? WHERE id = ?', [now(), id]);
      db().run('INSERT OR IGNORE INTO project_global_links (project_id, entry_id, added_at) VALUES (?, ?, ?)', [
        projectId || entry.project_id,
        id,
        now(),
      ]);
    });
    return getEntry(id);
  }

  // Duplicate an entry (and its images) into a project, or into the Global
  // Library when targetProjectId is null. If the source is a global entry
  // linked into the target project, the link is replaced by the copy.
  function copyEntry(id, targetProjectId = null, { categoryId: forcedCategory } = {}) {
    const src = requireRow('SELECT * FROM entries WHERE id = ?', [id], 'Entry');
    const cat = requireRow('SELECT * FROM categories WHERE id = ?', [src.category_id], 'Category');
    const categoryId = forcedCategory || (cat.project_id && cat.project_id !== targetProjectId ? 'cat-lore' : src.category_id);
    const newId = randomUUID();
    const t = now();
    db().tx(() => {
      db().run(
        `INSERT INTO entries (id, project_id, category_id, name, summary, description, notes, tags, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [newId, targetProjectId, categoryId, src.name, src.summary, src.description, src.notes, src.tags, src.sort_order, t, t]
      );
      // custom sections, then profile details (remapping custom section ids)
      const sectionMap = {};
      for (const s of db().all('SELECT * FROM entry_sections WHERE entry_id = ?', [id])) {
        sectionMap[s.id] = randomUUID();
        db().run('INSERT INTO entry_sections (id, entry_id, title, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [
          sectionMap[s.id], newId, s.title, s.sort_order, t,
        ]);
      }
      for (const d of db().all('SELECT * FROM entry_details WHERE entry_id = ?', [id])) {
        db().run(
          `INSERT INTO entry_details (id, entry_id, section_key, field_key, label, value, sort_order, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [randomUUID(), newId, sectionMap[d.section_key] || d.section_key, d.field_key, d.label, d.value, d.sort_order, t]
        );
      }
      const groupMap = {};
      for (const g of db().all('SELECT * FROM image_groups WHERE entry_id = ?', [id])) {
        groupMap[g.id] = randomUUID();
        db().run(
          `INSERT INTO image_groups (id, entry_id, name, description, usage, sort_order, created_at, parts)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [groupMap[g.id], newId, g.name, g.description, g.usage, g.sort_order, t, g.parts || '']
        );
      }
      const images = db().all('SELECT * FROM images WHERE entry_id = ? ORDER BY sort_order', [id]);
      for (const img of images) {
        const imgId = randomUUID();
        db().run(
          `INSERT INTO images (id, entry_id, file_path, thumb_path, original_name, sha256, width, height, file_size,
             view_label, caption, sort_order, ai_description, ai_tags, ai_model, ai_described_at, created_at, group_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [imgId, newId, img.file_path, img.thumb_path, img.original_name, img.sha256, img.width, img.height,
            img.file_size, img.view_label, img.caption, img.sort_order, img.ai_description, img.ai_tags,
            img.ai_model, img.ai_described_at, t, img.group_id ? groupMap[img.group_id] || null : null]
        );
        if (img.id === src.primary_image_id) {
          db().run('UPDATE entries SET primary_image_id = ? WHERE id = ?', [imgId, newId]);
        }
      }
      if (src.project_id === null && targetProjectId) {
        db().run('DELETE FROM project_global_links WHERE project_id = ? AND entry_id = ?', [targetProjectId, id]);
      }
      touchProject(targetProjectId);
    });
    return getEntry(newId);
  }

  function linkGlobals(projectId, entryIds) {
    getProject(projectId);
    db().tx(() => {
      for (const id of entryIds) {
        const e = db().get('SELECT project_id FROM entries WHERE id = ?', [id]);
        if (!e || e.project_id !== null) continue;
        db().run('INSERT OR IGNORE INTO project_global_links (project_id, entry_id, added_at) VALUES (?, ?, ?)', [
          projectId,
          id,
          now(),
        ]);
      }
      touchProject(projectId);
    });
  }

  function unlinkGlobal(id, projectId) {
    db().tx(() =>
      db().run('DELETE FROM project_global_links WHERE project_id = ? AND entry_id = ?', [projectId, id])
    );
  }

  function availableGlobals(projectId) {
    return db()
      .all(
        `${ENTRY_SELECT} WHERE e.project_id IS NULL
           AND e.id NOT IN (SELECT entry_id FROM project_global_links WHERE project_id = ?)
           AND e.category_id NOT IN (SELECT category_id FROM project_hidden_categories WHERE project_id = ?)
         ORDER BY c.sort_order, e.name COLLATE NOCASE`,
        [projectId, projectId]
      )
      .map(parseEntry);
  }

  // ---------- Images ----------
  function importImages(entryId, paths, groupId = null) {
    const entry = requireRow('SELECT * FROM entries WHERE id = ?', [entryId], 'Entry');
    if (groupId) requireRow('SELECT id FROM image_groups WHERE id = ? AND entry_id = ?', [groupId, entryId], 'Image group');
    const errors = [];
    const prepared = [];
    const ids = [];
    for (const p of paths) {
      try {
        prepared.push(lib().importFile(p));
      } catch (err) {
        errors.push(`${require('path').basename(p)}: ${err.message}`);
      }
    }
    if (prepared.length) {
      db().tx(() => {
        let order = db().get('SELECT COALESCE(MAX(sort_order), -1) AS m FROM images WHERE entry_id = ?', [entryId]).m;
        let primary = entry.primary_image_id;
        for (const meta of prepared) {
          const id = randomUUID();
          ids.push(id);
          order += 1;
          db().run(
            `INSERT INTO images (id, entry_id, file_path, thumb_path, original_name, sha256, width, height, file_size, sort_order, created_at, group_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, entryId, meta.file_path, meta.thumb_path, meta.original_name, meta.sha256, meta.width, meta.height,
              meta.file_size, order, now(), groupId]
          );
          if (!primary) primary = id;
        }
        db().run('UPDATE entries SET primary_image_id = ?, updated_at = ? WHERE id = ?', [primary, now(), entryId]);
        touchProject(entry.project_id);
      });
    }
    return { imported: prepared.length, errors, ids };
  }

  function updateImage(id, patch) {
    const img = requireRow('SELECT * FROM images WHERE id = ?', [id], 'Image');
    db().tx(() =>
      db().run('UPDATE images SET view_label = ?, caption = ?, ai_description = ? WHERE id = ?', [
        patch.view_label !== undefined ? String(patch.view_label) : img.view_label,
        patch.caption !== undefined ? String(patch.caption) : img.caption,
        patch.ai_description !== undefined ? String(patch.ai_description).slice(0, 2000) : img.ai_description,
        id,
      ])
    );
    return db().get('SELECT * FROM images WHERE id = ?', [id]);
  }

  function deleteImage(id) {
    const img = requireRow('SELECT * FROM images WHERE id = ?', [id], 'Image');
    db().tx(() => {
      db().run('DELETE FROM images WHERE id = ?', [id]);
      const entry = db().get('SELECT primary_image_id FROM entries WHERE id = ?', [img.entry_id]);
      if (entry && entry.primary_image_id === id) {
        const next = db().get('SELECT id FROM images WHERE entry_id = ? ORDER BY sort_order LIMIT 1', [img.entry_id]);
        db().run('UPDATE entries SET primary_image_id = ? WHERE id = ?', [next ? next.id : null, img.entry_id]);
      }
    });
    lib().removeUnusedFiles([img]);
  }

  function reorderImages(entryId, ids) {
    db().tx(() =>
      ids.forEach((id, i) => db().run('UPDATE images SET sort_order = ? WHERE id = ? AND entry_id = ?', [i, id, entryId]))
    );
  }

  function setPrimaryImage(entryId, imageId) {
    requireRow('SELECT id FROM images WHERE id = ? AND entry_id = ?', [imageId, entryId], 'Image');
    db().tx(() => db().run('UPDATE entries SET primary_image_id = ? WHERE id = ?', [imageId, entryId]));
  }

  // Thumbnails made after import (the web server makes them asynchronously).
  function attachThumbnail(filePath, thumbPath, width, height) {
    db().tx(() => {
      db().run('UPDATE images SET thumb_path = ?, width = COALESCE(width, ?), height = COALESCE(height, ?) WHERE file_path = ? AND thumb_path IS NULL', [
        thumbPath, width, height, filePath,
      ]);
      db().run('UPDATE story_images SET thumb_path = ? WHERE file_path = ? AND thumb_path IS NULL', [thumbPath, filePath]);
    });
  }

  function getImage(id) {
    return requireRow('SELECT * FROM images WHERE id = ?', [id], 'Image');
  }

  // A picture ready to send to an AI model: { data: base64, mediaType }.
  function imageForAi(id) {
    const img = getImage(id);
    return lib().imageForAi(img.file_path, img.thumb_path);
  }

  // What the AI saw in a picture (searchable, and shown under the picture).
  function describeImage(id, { description = '', tags = [], model = null } = {}) {
    getImage(id);
    db().tx(() =>
      db().run('UPDATE images SET ai_description = ?, ai_tags = ?, ai_model = ?, ai_described_at = ? WHERE id = ?', [
        String(description), JSON.stringify(tags.map(String)), model, now(), id,
      ])
    );
    return getImage(id);
  }

  // ---------- Structured profile (sections & details) ----------
  function touchEntry(entryId) {
    db().run('UPDATE entries SET updated_at = ? WHERE id = ?', [now(), entryId]);
  }

  function entryTemplate(entryId) {
    const row = requireRow(
      'SELECT c.* FROM entries e JOIN categories c ON c.id = e.category_id WHERE e.id = ?',
      [entryId],
      'Entry'
    );
    return resolveTemplate(row);
  }

  // Checks that a section/field pair is valid for this entry.
  function assertField(entryId, sectionKey, fieldKey) {
    const isCustomField = fieldKey.startsWith('custom-');
    const tplSection = entryTemplate(entryId).sections.find((s) => s.key === sectionKey);
    if (tplSection) {
      if (isCustomField || tplSection.fields.some((f) => f.key === fieldKey)) return;
      // allow editing details kept from a previous category's template
      if (db().get('SELECT 1 AS ok FROM entry_details WHERE entry_id = ? AND section_key = ? AND field_key = ?', [entryId, sectionKey, fieldKey])) return;
      throw new Error(`Unknown field "${fieldKey}"`);
    }
    if (db().get('SELECT 1 AS ok FROM entry_sections WHERE id = ? AND entry_id = ?', [sectionKey, entryId])) {
      if (isCustomField) return;
      throw new Error('Custom sections only hold custom details');
    }
    if (db().get('SELECT 1 AS ok FROM entry_details WHERE entry_id = ? AND section_key = ? AND field_key = ?', [entryId, sectionKey, fieldKey])) return;
    throw new Error(`Unknown section "${sectionKey}"`);
  }

  // Set one field's value. Empty template fields are removed; custom fields keep their row (and label).
  function setDetail(entryId, sectionKey, fieldKey, value) {
    assertField(entryId, sectionKey, fieldKey);
    const text = Array.isArray(value) ? JSON.stringify(value.map((v) => String(v).trim()).filter(Boolean)) : String(value ?? '');
    const empty = text.trim() === '' || text === '[]';
    db().tx(() => {
      const existing = db().get(
        'SELECT * FROM entry_details WHERE entry_id = ? AND section_key = ? AND field_key = ?',
        [entryId, sectionKey, fieldKey]
      );
      if (existing) {
        if (empty && !fieldKey.startsWith('custom-')) db().run('DELETE FROM entry_details WHERE id = ?', [existing.id]);
        else db().run('UPDATE entry_details SET value = ?, updated_at = ? WHERE id = ?', [empty ? '' : text, now(), existing.id]);
      } else if (!empty) {
        db().run(
          `INSERT INTO entry_details (id, entry_id, section_key, field_key, value, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
          [randomUUID(), entryId, sectionKey, fieldKey, text, now()]
        );
      }
      touchEntry(entryId);
    });
  }

  function addCustomField(entryId, sectionKey, label) {
    if (!label || !label.trim()) throw new Error('Give the detail a name');
    const fieldKey = `custom-${randomUUID()}`;
    assertField(entryId, sectionKey, fieldKey);
    const id = randomUUID();
    db().tx(() => {
      const max = db().get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM entry_details WHERE entry_id = ?', [entryId]).m;
      db().run(
        `INSERT INTO entry_details (id, entry_id, section_key, field_key, label, value, sort_order, updated_at)
         VALUES (?, ?, ?, ?, ?, '', ?, ?)`,
        [id, entryId, sectionKey, fieldKey, label.trim(), max + 1, now()]
      );
      touchEntry(entryId);
    });
    return db().get('SELECT * FROM entry_details WHERE id = ?', [id]);
  }

  function renameDetail(detailId, label) {
    if (!label || !label.trim()) throw new Error('Name cannot be empty');
    requireRow('SELECT id FROM entry_details WHERE id = ?', [detailId], 'Detail');
    db().tx(() => db().run('UPDATE entry_details SET label = ? WHERE id = ?', [label.trim(), detailId]));
  }

  function removeDetail(detailId) {
    db().tx(() => db().run('DELETE FROM entry_details WHERE id = ?', [detailId]));
  }

  function addSection(entryId, title) {
    if (!title || !title.trim()) throw new Error('Give the section a name');
    requireRow('SELECT id FROM entries WHERE id = ?', [entryId], 'Entry');
    const id = randomUUID();
    db().tx(() => {
      const max = db().get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM entry_sections WHERE entry_id = ?', [entryId]).m;
      db().run('INSERT INTO entry_sections (id, entry_id, title, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [
        id, entryId, title.trim(), max + 1, now(),
      ]);
      touchEntry(entryId);
    });
    return db().get('SELECT * FROM entry_sections WHERE id = ?', [id]);
  }

  function renameSection(id, title) {
    if (!title || !title.trim()) throw new Error('Name cannot be empty');
    requireRow('SELECT id FROM entry_sections WHERE id = ?', [id], 'Section');
    db().tx(() => db().run('UPDATE entry_sections SET title = ? WHERE id = ?', [title.trim(), id]));
  }

  function removeSection(id) {
    const s = requireRow('SELECT * FROM entry_sections WHERE id = ?', [id], 'Section');
    db().tx(() => {
      db().run('DELETE FROM entry_details WHERE entry_id = ? AND section_key = ?', [s.entry_id, id]);
      db().run('DELETE FROM entry_sections WHERE id = ?', [id]);
    });
  }

  // ---------- Image groups (outfits / areas / shots / variants) ----------
  function createGroup(entryId, name) {
    if (!name || !name.trim()) throw new Error('Name is required');
    requireRow('SELECT id FROM entries WHERE id = ?', [entryId], 'Entry');
    const id = randomUUID();
    db().tx(() => {
      const max = db().get('SELECT COALESCE(MAX(sort_order), -1) AS m FROM image_groups WHERE entry_id = ?', [entryId]).m;
      db().run('INSERT INTO image_groups (id, entry_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [
        id, entryId, name.trim(), max + 1, now(),
      ]);
      touchEntry(entryId);
    });
    return db().get('SELECT * FROM image_groups WHERE id = ?', [id]);
  }

  // parts: the pieces of an outfit; the description is rewritten from them.
  const withParts = (g) => ({ ...g, parts: cleanParts(g.parts || (g.description ? { notes: g.description } : '')) });

  function updateGroup(id, patch) {
    const g = requireRow('SELECT * FROM image_groups WHERE id = ?', [id], 'Image group');
    const name = patch.name !== undefined ? String(patch.name).trim() : g.name;
    if (!name) throw new Error('Name is required');
    let parts = g.parts;
    let description = patch.description !== undefined ? String(patch.description) : g.description;
    if (patch.parts !== undefined) {
      const clean = cleanParts({ ...withParts(g).parts, ...patch.parts });
      parts = JSON.stringify(clean);
      description = compose(clean);
    } else if (patch.description !== undefined && g.parts) {
      // a whole new description replaces the pieces: it is kept as the outfit's notes, so a later edit does not lose it
      const clean = cleanParts({ notes: description });
      parts = JSON.stringify(clean);
      description = compose(clean);
    }
    db().tx(() =>
      db().run('UPDATE image_groups SET name = ?, description = ?, usage = ?, parts = ? WHERE id = ?', [
        name,
        description,
        patch.usage !== undefined ? String(patch.usage) : g.usage,
        parts,
        id,
      ])
    );
    return withParts(db().get('SELECT * FROM image_groups WHERE id = ?', [id]));
  }

  // Deleting a group keeps its images (they become ungrouped) unless deleteImages is true.
  function deleteGroup(id, { deleteImages = false } = {}) {
    requireRow('SELECT id FROM image_groups WHERE id = ?', [id], 'Image group');
    const imgs = db().all('SELECT id FROM images WHERE group_id = ?', [id]);
    if (deleteImages) {
      for (const img of imgs) deleteImage(img.id);
    }
    db().tx(() => {
      db().run('UPDATE images SET group_id = NULL WHERE group_id = ?', [id]);
      db().run('DELETE FROM image_groups WHERE id = ?', [id]);
    });
  }

  function reorderGroups(entryId, ids) {
    db().tx(() =>
      ids.forEach((id, i) => db().run('UPDATE image_groups SET sort_order = ? WHERE id = ? AND entry_id = ?', [i, id, entryId]))
    );
  }

  function setImageGroup(imageId, groupId) {
    const img = requireRow('SELECT * FROM images WHERE id = ?', [imageId], 'Image');
    if (groupId) requireRow('SELECT id FROM image_groups WHERE id = ? AND entry_id = ?', [groupId, img.entry_id], 'Image group');
    db().tx(() => db().run('UPDATE images SET group_id = ? WHERE id = ?', [groupId || null, imageId]));
  }

  // ---------- Profile for AI / export ----------
  const displayValue = (v) => {
    if (typeof v === 'string' && v.startsWith('[')) {
      try {
        return JSON.parse(v).join(', ');
      } catch {
        return v;
      }
    }
    return v;
  };

  // Structured, filled-in profile of an entry. `sections` limits the output to
  // specific section keys (e.g. ['personality', 'behavior']) so AI can ask for
  // exactly what it needs.
  function entryProfile(id, { sections = null } = {}) {
    const e = getEntry(id);
    const tpl = e.template;
    const archivedLabel = (sectionKey, fieldKey) =>
      (tpl.archived || []).find((a) => a.section === sectionKey && a.key === fieldKey)?.label || fieldKey.replace(/_/g, ' ');
    const byKey = {};
    for (const d of e.details) (byKey[d.section_key] ||= []).push(d);
    const out = [];
    const used = new Set();
    for (const s of tpl.sections) {
      used.add(s.key);
      const rows = byKey[s.key] || [];
      const fields = [];
      for (const f of s.fields) {
        const d = rows.find((r) => r.field_key === f.key);
        if (d && d.value) fields.push({ key: f.key, label: f.label, value: displayValue(d.value) });
      }
      for (const d of rows.filter((r) => r.field_key.startsWith('custom-') && r.value)) {
        fields.push({ key: d.field_key, label: d.label, value: d.value });
      }
      for (const d of rows.filter((r) => !r.field_key.startsWith('custom-') && !s.fields.some((f) => f.key === r.field_key) && r.value)) {
        fields.push({ key: d.field_key, label: archivedLabel(s.key, d.field_key), value: displayValue(d.value) });
      }
      if (fields.length) out.push({ key: s.key, title: s.title, fields });
    }
    for (const s of e.sections) {
      used.add(s.id);
      const fields = (byKey[s.id] || []).filter((r) => r.value).map((r) => ({ key: r.field_key, label: r.label, value: r.value }));
      if (fields.length) out.push({ key: s.id, title: s.title, fields });
    }
    const leftovers = e.details.filter((d) => !used.has(d.section_key) && d.value);
    if (leftovers.length) {
      out.push({
        key: 'other',
        title: 'Other details',
        fields: leftovers.map((d) => ({ key: d.field_key, label: d.label || archivedLabel(d.section_key, d.field_key), value: displayValue(d.value) })),
      });
    }
    const groupsLabel = tpl.groups ? tpl.groups.plural : 'Image sets';
    return {
      id: e.id,
      name: e.name,
      category: e.category_name,
      kind: e.template_kind,
      summary: e.summary,
      tags: e.tags,
      notes: e.notes,
      sections: sections ? out.filter((s) => sections.includes(s.key)) : out,
      groups_label: groupsLabel,
      groups: e.groups.map((g) => ({
        id: g.id,
        name: g.name,
        description: g.description,
        usage: g.usage,
        images: e.images.filter((i) => i.group_id === g.id).map((i) => ({
          id: i.id, view_label: i.view_label, caption: i.caption, ai_description: i.ai_description,
        })),
      })),
      links: e.links.map((l) => ({ name: l.name, category: l.category_name, role: l.role })),
    };
  }

  function entryProfileText(id) {
    const p = entryProfile(id);
    const lines = [`# ${p.name}`, `*${p.category}*`];
    if (p.summary) lines.push('', p.summary);
    for (const s of p.sections) {
      lines.push('', `## ${s.title}`);
      for (const f of s.fields) {
        lines.push(f.value.includes('\n') ? `**${f.label}:**\n${f.value}` : `**${f.label}:** ${f.value}`);
      }
    }
    if (p.groups.length) {
      lines.push('', `## ${p.groups_label}`);
      for (const g of p.groups) {
        lines.push(`- **${g.name}**${g.description ? `: ${g.description}` : ''}${g.usage ? ` (${g.usage})` : ''}`);
      }
    }
    if (p.links.length) {
      lines.push('', '## Connections');
      for (const l of p.links) lines.push(`- ${l.name} (${l.category})${l.role ? `: ${l.role}` : ''}`);
    }
    if (p.tags.length) lines.push('', `Tags: ${p.tags.join(', ')}`);
    if (p.notes) lines.push('', '## Notes', p.notes);
    return lines.join('\n');
  }

  // ---------- Entry links (relationships) ----------
  function addLink(fromId, toId, role = '') {
    if (fromId === toId) throw new Error('An entry cannot link to itself');
    db().tx(() =>
      db().run(
        'INSERT OR IGNORE INTO entry_links (id, from_entry_id, to_entry_id, role, created_at) VALUES (?, ?, ?, ?, ?)',
        [randomUUID(), fromId, toId, role, now()]
      )
    );
  }

  function updateLink(id, role) {
    db().tx(() => db().run('UPDATE entry_links SET role = ? WHERE id = ?', [role || '', id]));
  }

  function removeLink(id) {
    db().tx(() => db().run('DELETE FROM entry_links WHERE id = ?', [id]));
  }

  function linkCandidates(entryId, projectId = null) {
    const s = scope(projectId);
    return db()
      .all(
        `${ENTRY_SELECT} WHERE ${s.sql} AND e.id != ?
           AND e.id NOT IN (SELECT to_entry_id FROM entry_links WHERE from_entry_id = ?)
         ORDER BY c.sort_order, e.name COLLATE NOCASE`,
        [...s.params, entryId, entryId]
      )
      .map(parseEntry);
  }

  // ---------- Story (nested sections of written text) ----------
  // Everything needed to show the story and tag names in it.
  function storyData(projectId) {
    getProject(projectId);
    const aliases = {};
    for (const d of db().all("SELECT entry_id, value FROM entry_details WHERE section_key = 'basics' AND field_key = 'aliases'")) {
      aliases[d.entry_id] = displayValue(d.value).split(',').map((a) => a.trim()).filter(Boolean);
    }
    const entries = listEntries({ projectId });
    const kinds = {}; // category -> what its image groups are (Outfit, Area…), with their icon
    const groupKind = (categoryId) =>
      (kinds[categoryId] ||= resolveTemplate(db().get('SELECT * FROM categories WHERE id = ?', [categoryId])).groups || {});
    // Outfits (and other image groups) with a cover picture each, for tagging.
    const groups = {};
    if (entries.length) {
      const marks = entries.map(() => '?').join(',');
      for (const g of db().all(
        `SELECT g.id, g.entry_id, g.name,
           (SELECT COALESCE(i.thumb_path, i.file_path) FROM images i WHERE i.group_id = g.id ORDER BY i.sort_order LIMIT 1) AS cover
         FROM image_groups g WHERE g.entry_id IN (${marks}) ORDER BY g.sort_order, g.created_at`,
        entries.map((e) => e.id)
      )) {
        (groups[g.entry_id] ||= []).push({ id: g.id, name: g.name, cover: g.cover });
      }
    }
    const pictures = {};
    for (const i of db().all(
      'SELECT s.* FROM story_images s JOIN story_nodes n ON n.id = s.node_id WHERE n.project_id = ? ORDER BY s.sort_order, s.created_at',
      [projectId]
    )) {
      (pictures[i.node_id] ||= []).push({ ...i, tags: cleanTags(i.tags) });
    }
    return {
      nodes: db()
        .all('SELECT * FROM story_nodes WHERE project_id = ? ORDER BY sort_order, created_at', [projectId])
        .map((n) => ({ ...n, pictures: pictures[n.id] || [] })),
      terms: db().all('SELECT term, entry_id, group_id FROM story_terms WHERE project_id = ?', [projectId]),
      entries: entries.map((e) => ({
        id: e.id, name: e.name, kind: e.category_kind, icon: e.category_icon, summary: e.summary,
        cover: e.cover_thumb || e.cover_file, aliases: aliases[e.id] || [], groups: groups[e.id] || [],
        groupLabel: groupKind(e.category_id).singular || null, groupIcon: groupKind(e.category_id).icon || null,
      })),
    };
  }

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
  const plainText = (content) =>
    /^\s*</.test(content)
      ? content
          .replace(/<\/(p|h[1-6])>|<br\s*\/?>/gi, '\n') // list items and quotes hold paragraphs
          .replace(/<[^>]+>/g, '')
          .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ENTITIES[e])
          .replace(/\n+$/, '')
      : content;

  const storyNode = (id) => requireRow('SELECT * FROM story_nodes WHERE id = ?', [id], 'Story section');

  function createStoryNode({ projectId, parentId = null, title }) {
    if (!title || !title.trim()) throw new Error('Title is required');
    getProject(projectId);
    if (parentId && storyNode(parentId).project_id !== projectId) throw new Error('Section belongs to another project');
    const id = randomUUID();
    const t = now();
    db().tx(() => {
      const next = db().get(
        'SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM story_nodes WHERE project_id = ? AND parent_id IS ?',
        [projectId, parentId]
      ).n;
      db().run(
        'INSERT INTO story_nodes (id, project_id, parent_id, title, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, projectId, parentId, title.trim(), next, t, t]
      );
      touchProject(projectId);
    });
    return storyNode(id);
  }

  // content: the editor's HTML (or plain text); plain: the same text without
  // formatting, worked out here when the caller doesn't send it.
  function updateStoryNode(id, { title, content, plain }) {
    const node = storyNode(id);
    const text = content !== undefined ? String(content) : node.content;
    db().tx(() => {
      db().run('UPDATE story_nodes SET title = ?, content = ?, plain = ?, updated_at = ? WHERE id = ?', [
        title && title.trim() ? title.trim() : node.title,
        text,
        content === undefined ? node.plain : plain !== undefined ? String(plain) : plainText(text),
        now(),
        id,
      ]);
      touchProject(node.project_id);
    });
  }

  function deleteStoryNode(id) {
    storyNode(id);
    // pictures of this section and of everything inside it
    const files = db().all(
      `WITH RECURSIVE inside(id) AS (SELECT ? UNION ALL SELECT n.id FROM story_nodes n JOIN inside ON n.parent_id = inside.id)
       SELECT file_path, thumb_path FROM story_images WHERE node_id IN (SELECT id FROM inside)`,
      [id]
    );
    db().tx(() => db().run('DELETE FROM story_nodes WHERE id = ?', [id]));
    lib().removeUnusedFiles(files);
  }

  // ---------- Story pictures ----------
  const storyImage = (id) => requireRow('SELECT * FROM story_images WHERE id = ?', [id], 'Picture');

  // Pictures are added after the ones already there, in file name order.
  function addStoryImages(nodeId, paths) {
    const node = storyNode(nodeId);
    const name = (p) => require('path').basename(p);
    const errors = [];
    const prepared = [];
    for (const p of [...paths].sort((a, b) => name(a).localeCompare(name(b), undefined, { numeric: true }))) {
      try {
        prepared.push(lib().importFile(p));
      } catch (err) {
        errors.push(`${name(p)}: ${err.message}`);
      }
    }
    const ids = [];
    if (prepared.length) {
      db().tx(() => {
        let order = db().get('SELECT COALESCE(MAX(sort_order), -1) AS m FROM story_images WHERE node_id = ?', [nodeId]).m;
        for (const meta of prepared) {
          const id = randomUUID();
          ids.push(id);
          order += 1;
          db().run(
            'INSERT INTO story_images (id, node_id, file_path, thumb_path, original_name, sha256, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [id, nodeId, meta.file_path, meta.thumb_path, meta.original_name, meta.sha256, order, now()]
          );
        }
        touchProject(node.project_id);
      });
    }
    return { imported: prepared.length, errors, ids };
  }

  function updateStoryImage(id, { note, seen, tags, sameMoment }) {
    const img = storyImage(id);
    // only cards that exist, and outfits that belong to them
    const kept = tags === undefined ? img.tags : JSON.stringify(
      cleanTags(tags).filter((t) => {
        const e = db().get('SELECT id FROM entries WHERE id = ?', [t.entryId]);
        if (!e) return false;
        if (t.groupId && !db().get('SELECT id FROM image_groups WHERE id = ? AND entry_id = ?', [t.groupId, t.entryId])) t.groupId = null;
        return true;
      })
    );
    db().tx(() =>
      db().run('UPDATE story_images SET note = ?, seen = ?, tags = ?, same_moment = ? WHERE id = ?', [
        note !== undefined ? String(note).slice(0, 1000) : img.note,
        seen !== undefined ? String(seen).slice(0, 2000) : img.seen,
        kept,
        sameMoment === undefined ? img.same_moment : sameMoment ? 1 : 0,
        id,
      ])
    );
    return { ...storyImage(id), tags: cleanTags(storyImage(id).tags) };
  }

  function deleteStoryImage(id) {
    const img = storyImage(id);
    db().tx(() => db().run('DELETE FROM story_images WHERE id = ?', [id]));
    lib().removeUnusedFiles([img]);
  }

  function reorderStoryImages(nodeId, ids) {
    db().tx(() => ids.forEach((id, i) => db().run('UPDATE story_images SET sort_order = ? WHERE id = ? AND node_id = ?', [i, id, nodeId])));
  }

  // All of a section's pictures as views of one moment ('views'), or each its own moment ('sequence').
  function setPictureMode(nodeId, mode) {
    storyNode(nodeId);
    db().tx(() => {
      db().run('UPDATE story_nodes SET picture_mode = ? WHERE id = ?', [mode === 'views' ? 'views' : 'sequence', nodeId]);
      const ids = db().all('SELECT id FROM story_images WHERE node_id = ? ORDER BY sort_order, created_at', [nodeId]).map((r) => r.id);
      ids.forEach((id, i) => db().run('UPDATE story_images SET same_moment = ? WHERE id = ?', [mode === 'views' && i > 0 ? 1 : 0, id]));
    });
  }

  // ---------- Saved AI conversations ----------
  const listChats = (projectId = null) =>
    db().all('SELECT id, title, updated_at FROM ai_chats WHERE project_id IS ? ORDER BY updated_at DESC, rowid DESC', [projectId]);

  function getChat(id) {
    const chat = requireRow('SELECT * FROM ai_chats WHERE id = ?', [id], 'Chat');
    return { ...chat, messages: JSON.parse(chat.messages) };
  }

  // Creates the chat when it has no id yet; returns the id.
  function saveChat({ id, projectId = null, title = '', messages = [], summary = '', summarized = 0 }) {
    const chatId = id || randomUUID();
    const t = now();
    db().tx(() => {
      db().run('INSERT OR IGNORE INTO ai_chats (id, project_id, created_at, updated_at) VALUES (?, ?, ?, ?)', [chatId, projectId, t, t]);
      db().run('UPDATE ai_chats SET title = ?, messages = ?, summary = ?, summarized = ?, updated_at = ? WHERE id = ?', [
        String(title).slice(0, 80), JSON.stringify(messages), String(summary), summarized, t, chatId,
      ]);
    });
    return chatId;
  }

  const deleteChat = (id) => db().tx(() => db().run('DELETE FROM ai_chats WHERE id = ?', [id]));

  function storyImageForAi(id) {
    const img = storyImage(id);
    return lib().imageForAi(img.file_path, img.thumb_path);
  }

  function reorderStoryNodes(ids) {
    db().tx(() => ids.forEach((id, i) => db().run('UPDATE story_nodes SET sort_order = ? WHERE id = ?', [i, id])));
  }

  // groupId: optionally one outfit (image group) of that card
  function setStoryTerm(projectId, term, entryId, groupId = null) {
    if (!term || !term.trim()) throw new Error('Nothing to tag');
    if (groupId) {
      const g = db().get('SELECT entry_id FROM image_groups WHERE id = ?', [groupId]);
      if (!g || g.entry_id !== entryId) throw new Error('That outfit belongs to another card');
    }
    db().tx(() =>
      db().run('INSERT OR REPLACE INTO story_terms (project_id, term, entry_id, group_id) VALUES (?, ?, ?, ?)', [
        projectId, term.trim(), entryId, entryId ? groupId : null,
      ])
    );
  }

  function removeStoryTerm(projectId, term) {
    db().tx(() => db().run('DELETE FROM story_terms WHERE project_id = ? AND term = ?', [projectId, term]));
  }

  return {
    listSeries, createSeries, updateSeries, deleteSeries, reorderBooks, importFromBook,
    storyData, createStoryNode, updateStoryNode, deleteStoryNode, reorderStoryNodes, setStoryTerm, removeStoryTerm,
    addStoryImages, updateStoryImage, deleteStoryImage, reorderStoryImages, setPictureMode, storyImageForAi,
    listChats, getChat, saveChat, deleteChat,
    listProjects, getProject, createProject, updateProject, deleteProject, getStyle, setStyle, sectionPrompt, setSectionPrompt,
    listCategories, createCategory, updateCategory, deleteCategory,
    listEntries, getEntry, createEntry, updateEntry, deleteEntry, reorderEntries,
    makeGlobal, copyEntry, linkGlobals, unlinkGlobal, availableGlobals,
    importImages, updateImage, deleteImage, reorderImages, setPrimaryImage, getImage, imageForAi, describeImage, attachThumbnail,
    addLink, updateLink, removeLink, linkCandidates,
    setDetail, addCustomField, renameDetail, removeDetail, addSection, renameSection, removeSection,
    createGroup, updateGroup, deleteGroup, reorderGroups, setImageGroup,
    entryProfile, entryProfileText,
    templates: () => ({ templates: require('./templates.cjs').TEMPLATES, presets: PRESETS, builtins: BUILTIN_CATEGORIES }),
    setCategoryHidden, applyPreset, refOptions, resolveTemplate,
  };
}

module.exports = { createStore };
