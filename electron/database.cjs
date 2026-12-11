// SQLite database for all story metadata. Uses sql.js (SQLite compiled to
// WebAssembly) so no native build tools are needed on Windows. The whole
// database is held in memory and written atomically to library.db after
// every change.
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const MIGRATIONS = [
  // v1: initial schema
  `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- project_id NULL = category available in every project and the global library
  CREATE TABLE categories (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '📁',
    kind TEXT NOT NULL DEFAULT 'custom',
    builtin INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  -- project_id NULL = global entry (lives in the Global Library and can be
  -- linked into any number of projects through project_global_links)
  CREATE TABLE entries (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id),
    name TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    primary_image_id TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_entries_project ON entries(project_id, category_id);

  CREATE TABLE project_global_links (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    added_at TEXT NOT NULL,
    PRIMARY KEY (project_id, entry_id)
  );

  -- Each entry can hold many images (front/side/close-up views, etc.).
  -- file_path / thumb_path are RELATIVE to the library folder so the
  -- library can be moved. ai_* columns are reserved for the vision model.
  CREATE TABLE images (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    thumb_path TEXT,
    original_name TEXT NOT NULL DEFAULT '',
    sha256 TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    file_size INTEGER,
    view_label TEXT NOT NULL DEFAULT '',
    caption TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    ai_description TEXT,
    ai_tags TEXT,
    ai_model TEXT,
    ai_described_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_images_entry ON images(entry_id, sort_order);
  CREATE INDEX idx_images_hash ON images(sha256);

  -- Relationships between entries, e.g. a scene -> the characters in it.
  CREATE TABLE entry_links (
    id TEXT PRIMARY KEY,
    from_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    to_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE (from_entry_id, to_entry_id)
  );
  `,

  // v2: structured profiles, custom sections, image groups (outfits, areas, shots…)
  `
  -- User-added sections on a single entry (template sections live in templates.cjs)
  CREATE TABLE entry_sections (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  -- One row per filled-in profile field. section_key is a template section key
  -- or an entry_sections.id; field_key is a template field key or 'custom-<id>'
  -- (custom fields carry their own label).
  CREATE TABLE entry_details (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    section_key TEXT NOT NULL,
    field_key TEXT NOT NULL,
    label TEXT,
    value TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE (entry_id, section_key, field_key)
  );
  CREATE INDEX idx_details_entry ON entry_details(entry_id, section_key);

  -- Named sets of images on an entry: Outfits for characters, Areas for places,
  -- Shots for scenes, Variants for items.
  CREATE TABLE image_groups (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    usage TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_groups_entry ON image_groups(entry_id, sort_order);

  ALTER TABLE images ADD COLUMN group_id TEXT REFERENCES image_groups(id) ON DELETE SET NULL;

  -- Carry the old free-text description into the new Overview field.
  INSERT INTO entry_details (id, entry_id, section_key, field_key, value, updated_at)
    SELECT lower(hex(randomblob(16))), id, 'overview', 'overview', description, updated_at
    FROM entries WHERE description != '';
  `,

  // v3: custom category templates (category builder) and per-project category visibility
  `
  ALTER TABLE categories ADD COLUMN template TEXT;
  ALTER TABLE categories ADD COLUMN description TEXT NOT NULL DEFAULT '';

  -- Categories a project has switched off (hidden, never deleted).
  CREATE TABLE project_hidden_categories (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    PRIMARY KEY (project_id, category_id)
  );
  `,

  // v4: the written story (nested sections) and the writer's own name tags
  `
  CREATE TABLE story_nodes (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES story_nodes(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_story_project ON story_nodes(project_id, parent_id, sort_order);

  -- entry_id NULL means "never tag this word".
  CREATE TABLE story_terms (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    term TEXT NOT NULL COLLATE NOCASE,
    entry_id TEXT REFERENCES entries(id) ON DELETE CASCADE,
    PRIMARY KEY (project_id, term)
  );
  `,

  // v5: series (e.g. a trilogy) holding books (projects) in reading order
  `
  CREATE TABLE series (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  ALTER TABLE projects ADD COLUMN series_id TEXT REFERENCES series(id) ON DELETE SET NULL;
  ALTER TABLE projects ADD COLUMN book_order INTEGER NOT NULL DEFAULT 0;
  `,

  // v6: a story tag can point at one outfit (image group) of a card
  `
  ALTER TABLE story_terms ADD COLUMN group_id TEXT REFERENCES image_groups(id) ON DELETE SET NULL;
  `,

  // v7: formatted story text. content now holds HTML from the editor (older
  // sections are plain text until next edited); plain is the same text without
  // formatting, used for name tagging, word counts and search.
  `
  ALTER TABLE story_nodes ADD COLUMN plain TEXT NOT NULL DEFAULT '';
  UPDATE story_nodes SET plain = content;
  `,

  // v8: what a character is wearing (or which variant/area of a card is meant)
  // from a story section onwards, until a later section changes it.
  // group_id NULL = "nothing in particular" from here on.
  `
  CREATE TABLE story_wearing (
    node_id TEXT NOT NULL REFERENCES story_nodes(id) ON DELETE CASCADE,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    group_id TEXT REFERENCES image_groups(id) ON DELETE CASCADE,
    PRIMARY KEY (node_id, entry_id)
  );
  `,

  // v9: outfits are now saved on each tag in the story text, not per section.
  `
  DROP TABLE story_wearing;
  `,

  // v10: pictures of what a story section is about, in order. picture_mode says
  // whether they are moments one after another, or views of a single moment.
  // note is the writer's own words; seen is what the AI saw in the picture.
  `
  CREATE TABLE story_images (
    id TEXT PRIMARY KEY,
    node_id TEXT NOT NULL REFERENCES story_nodes(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    thumb_path TEXT,
    original_name TEXT NOT NULL DEFAULT '',
    sha256 TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    seen TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_story_images_node ON story_images(node_id, sort_order);
  ALTER TABLE story_nodes ADD COLUMN picture_mode TEXT NOT NULL DEFAULT 'sequence';
  `,

  // v11: saved AI conversations. project_id NULL = the Global Library's.
  // The first `summarized` messages are covered by `summary`.
  `
  CREATE TABLE ai_chats (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    messages TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL DEFAULT '',
    summarized INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_chats_project ON ai_chats(project_id, updated_at);
  `,

  // v12: an outfit is kept as pieces (top, bottom, shoes, makeup…) as JSON.
  `
  ALTER TABLE image_groups ADD COLUMN parts TEXT NOT NULL DEFAULT '';
  `,

  // v13: each story's own writing style (detail, tone, words to use or avoid, a sample), as JSON.
  `
  ALTER TABLE projects ADD COLUMN writing_style TEXT NOT NULL DEFAULT '';
  `,

  // v14: the writer's own AI prompt for a section of a category's cards.
  `
  CREATE TABLE ai_section_prompts (
    category_id TEXT NOT NULL,
    section_key TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    use_pictures INTEGER,
    PRIMARY KEY (category_id, section_key)
  );
  `,

  // v15: cards the writer tagged in a story picture (who or what is in it), as JSON.
  `
  ALTER TABLE story_images ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
  `,

  // v16: a picture can be another view of the one before it (same_moment), so one section can hold a
  // sequence and several views of a moment. A section that was all "views" keeps that: all but its first.
  `
  ALTER TABLE story_images ADD COLUMN same_moment INTEGER NOT NULL DEFAULT 0;
  UPDATE story_images SET same_moment = 1
    WHERE node_id IN (SELECT id FROM story_nodes WHERE picture_mode = 'views')
      AND id NOT IN (SELECT id FROM story_images s2 WHERE s2.sort_order = (SELECT MIN(sort_order) FROM story_images s3 WHERE s3.node_id = s2.node_id));
  `,
];

const { BUILTIN_CATEGORIES } = require('./templates.cjs');

let SQL = null;

class Database {
  static async open(file) {
    if (!SQL) {
      const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
      SQL = await initSqlJs({ wasmBinary: fs.readFileSync(wasmPath) });
    }
    const db = new Database();
    db.file = file;
    db.db = fs.existsSync(file) ? new SQL.Database(fs.readFileSync(file)) : new SQL.Database();
    db.db.run('PRAGMA foreign_keys = ON');
    db.migrate();
    return db;
  }

  migrate() {
    this.db.run('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
    const row = this.get('SELECT version FROM schema_version');
    let version = row ? row.version : 0;
    if (!row) this.db.run('INSERT INTO schema_version (version) VALUES (0)');
    const startVersion = version;
    while (version < MIGRATIONS.length) {
      this.db.run('BEGIN');
      try {
        this.db.exec(MIGRATIONS[version]);
        version += 1;
        this.db.run('UPDATE schema_version SET version = ?', [version]);
        this.db.run('COMMIT');
      } catch (err) {
        this.db.run('ROLLBACK');
        throw err;
      }
    }
    BUILTIN_CATEGORIES.forEach((c, i) => {
      this.db.run(
        `INSERT OR IGNORE INTO categories (id, project_id, name, icon, kind, builtin, sort_order)
         VALUES (?, NULL, ?, ?, ?, 1, ?)`,
        [c.id, c.name, c.icon, c.kind, i]
      );
      this.db.run('UPDATE categories SET sort_order = ? WHERE id = ? AND builtin = 1', [i, c.id]);
    });
    if (startVersion !== version || !fs.existsSync(this.file)) this.save();
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params.map((p) => (p === undefined ? null : p)));
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  get(sql, params = []) {
    return this.all(sql, params)[0];
  }

  run(sql, params = []) {
    this.db.run(sql, params.map((p) => (p === undefined ? null : p)));
  }

  // Runs fn inside a transaction and saves to disk on success.
  tx(fn) {
    this.db.run('BEGIN');
    let result;
    try {
      result = fn();
      this.db.run('COMMIT');
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
    this.save();
    return result;
  }

  save() {
    const data = this.db.export();
    // export() resets connection pragmas in sql.js
    this.db.run('PRAGMA foreign_keys = ON');
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, Buffer.from(data));
    fs.renameSync(tmp, this.file);
  }

  close() {
    if (this.db) {
      this.save();
      this.db.close();
      this.db = null;
    }
  }
}

module.exports = { Database, BUILTIN_CATEGORIES };
