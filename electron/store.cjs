// All story data operations. Every function works against the currently
// open library (getLib() so the library can be swapped when the user moves it).
const { randomUUID } = require('crypto');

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

  function createProject({ name, description = '' }) {
    if (!name || !name.trim()) throw new Error('Project name is required');
    const id = randomUUID();
    const t = now();
    db().tx(() =>
      db().run('INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [
        id,
        name.trim(),
        description,
        t,
        t,
      ])
    );
    return getProject(id);
  }

  function updateProject(id, { name, description }) {
    const p = getProject(id);
    db().tx(() =>
      db().run('UPDATE projects SET name = ?, description = ?, updated_at = ? WHERE id = ?', [
        name !== undefined && name.trim() ? name.trim() : p.name,
        description !== undefined ? description : p.description,
        now(),
        id,
      ])
    );
    return getProject(id);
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
    db().tx(() => {
      db().run('DELETE FROM entries WHERE project_id = ?', [id]);
      db().run('DELETE FROM projects WHERE id = ?', [id]);
    });
    lib().removeUnusedFiles(files);
  }

  // ---------- Categories ----------
  function listCategories(projectId = null) {
    const s = scope(projectId);
    return db().all(
      `SELECT c.*,
         (SELECT COUNT(*) FROM entries e WHERE e.category_id = c.id AND ${s.sql}) AS entry_count
       FROM categories c
       WHERE c.project_id IS NULL ${projectId ? 'OR c.project_id = ?' : ''}
       ORDER BY c.builtin DESC, c.sort_order, c.name COLLATE NOCASE`,
      projectId ? [...s.params, projectId] : s.params
    );
  }

  function createCategory({ projectId = null, name, icon = '📁' }) {
    if (!name || !name.trim()) throw new Error('Category name is required');
    const id = randomUUID();
    const max = db().get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories').m;
    db().tx(() =>
      db().run(
        'INSERT INTO categories (id, project_id, name, icon, kind, builtin, sort_order) VALUES (?, ?, ?, ?, ?, 0, ?)',
        [id, projectId, name.trim(), icon || '📁', 'custom', max + 1]
      )
    );
    return db().get('SELECT * FROM categories WHERE id = ?', [id]);
  }

  function updateCategory(id, { name, icon }) {
    const c = requireRow('SELECT * FROM categories WHERE id = ?', [id], 'Category');
    db().tx(() =>
      db().run('UPDATE categories SET name = ?, icon = ? WHERE id = ?', [
        name && name.trim() ? name.trim() : c.name,
        icon || c.icon,
        id,
      ])
    );
    return db().get('SELECT * FROM categories WHERE id = ?', [id]);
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
    if (categoryId) {
      where.push('e.category_id = ?');
      params.push(categoryId);
    }
    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      where.push(`(e.name LIKE ? OR e.summary LIKE ? OR e.description LIKE ? OR e.notes LIKE ? OR e.tags LIKE ?
        OR EXISTS (SELECT 1 FROM images i WHERE i.entry_id = e.id
                   AND (i.caption LIKE ? OR i.view_label LIKE ? OR i.ai_description LIKE ?)))`);
      params.push(q, q, q, q, q, q, q, q);
    }
    return db()
      .all(`${ENTRY_SELECT} WHERE ${where.join(' AND ')} ORDER BY e.sort_order, e.name COLLATE NOCASE`, params)
      .map(parseEntry);
  }

  function getEntry(id) {
    const entry = parseEntry(requireRow(`${ENTRY_SELECT} WHERE e.id = ?`, [id], 'Entry'));
    entry.images = db().all('SELECT * FROM images WHERE entry_id = ? ORDER BY sort_order, created_at', [id]);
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
  function copyEntry(id, targetProjectId = null) {
    const src = requireRow('SELECT * FROM entries WHERE id = ?', [id], 'Entry');
    const cat = requireRow('SELECT * FROM categories WHERE id = ?', [src.category_id], 'Category');
    const categoryId = cat.project_id && cat.project_id !== targetProjectId ? 'cat-lore' : src.category_id;
    const newId = randomUUID();
    const t = now();
    db().tx(() => {
      db().run(
        `INSERT INTO entries (id, project_id, category_id, name, summary, description, notes, tags, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [newId, targetProjectId, categoryId, src.name, src.summary, src.description, src.notes, src.tags, src.sort_order, t, t]
      );
      const images = db().all('SELECT * FROM images WHERE entry_id = ? ORDER BY sort_order', [id]);
      for (const img of images) {
        const imgId = randomUUID();
        db().run(
          `INSERT INTO images (id, entry_id, file_path, thumb_path, original_name, sha256, width, height, file_size,
             view_label, caption, sort_order, ai_description, ai_tags, ai_model, ai_described_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [imgId, newId, img.file_path, img.thumb_path, img.original_name, img.sha256, img.width, img.height,
            img.file_size, img.view_label, img.caption, img.sort_order, img.ai_description, img.ai_tags,
            img.ai_model, img.ai_described_at, t]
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
         ORDER BY c.sort_order, e.name COLLATE NOCASE`,
        [projectId]
      )
      .map(parseEntry);
  }

  // ---------- Images ----------
  function importImages(entryId, paths) {
    const entry = requireRow('SELECT * FROM entries WHERE id = ?', [entryId], 'Entry');
    const errors = [];
    const prepared = [];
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
          order += 1;
          db().run(
            `INSERT INTO images (id, entry_id, file_path, thumb_path, original_name, sha256, width, height, file_size, sort_order, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, entryId, meta.file_path, meta.thumb_path, meta.original_name, meta.sha256, meta.width, meta.height,
              meta.file_size, order, now()]
          );
          if (!primary) primary = id;
        }
        db().run('UPDATE entries SET primary_image_id = ?, updated_at = ? WHERE id = ?', [primary, now(), entryId]);
        touchProject(entry.project_id);
      });
    }
    return { imported: prepared.length, errors };
  }

  function updateImage(id, patch) {
    const img = requireRow('SELECT * FROM images WHERE id = ?', [id], 'Image');
    db().tx(() =>
      db().run('UPDATE images SET view_label = ?, caption = ? WHERE id = ?', [
        patch.view_label !== undefined ? String(patch.view_label) : img.view_label,
        patch.caption !== undefined ? String(patch.caption) : img.caption,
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

  function getImage(id) {
    return requireRow('SELECT * FROM images WHERE id = ?', [id], 'Image');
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

  return {
    listProjects, getProject, createProject, updateProject, deleteProject,
    listCategories, createCategory, updateCategory, deleteCategory,
    listEntries, getEntry, createEntry, updateEntry, deleteEntry, reorderEntries,
    makeGlobal, copyEntry, linkGlobals, unlinkGlobal, availableGlobals,
    importImages, updateImage, deleteImage, reorderImages, setPrimaryImage, getImage,
    addLink, updateLink, removeLink, linkCandidates,
  };
}

module.exports = { createStore };
