# Architecture

## Overview

```
electron/            Main process (Node): owns the data, files and windows
  main.cjs           app lifecycle, menu, window, IPC handlers, storyimg:// protocol, library moves/backups
  preload.cjs        safe bridge: exposes window.storyApi (an allow-list of IPC channels)
  settings.cjs       app preferences in %APPDATA%\ai-story-telling\settings.json
  library.cjs        library folder: open, image import/thumbnails, file clean-up, copy/move
  database.cjs       SQLite via sql.js, schema migrations, atomic saves
  store.cjs          all data operations (projects, categories, entries, images, links)
src/                 Renderer (React, built by Vite)
  App.jsx            top-level navigation, theme, menu events
  components/        Sidebar, HomeView, Workspace (category grid), EntryDetail, ImageGallery, Lightbox,
                     dialogs, Preferences, global/link pickers
tests/               node:test tests for the data layer
```

The renderer runs sandboxed with `contextIsolation` and no Node access. Every action is an IPC call
(`entries:update`, `images:import`, …) that returns `{ ok, data }` or `{ ok, error }`.

## Data model (SQLite)

| Table | Purpose |
| --- | --- |
| `projects` | A story project |
| `categories` | Built-in and custom categories. `project_id NULL` = shared by every project |
| `entries` | Characters, places, scenes, etc. `project_id NULL` = **global** entry |
| `project_global_links` | Which global entries are used in which projects |
| `images` | Many per entry: `file_path`, `thumb_path` (relative to the library), `view_label`, `caption`, `sort_order`, `sha256`, and **`ai_description`, `ai_tags`, `ai_model`, `ai_described_at`** reserved for vision AI |
| `entry_links` | Relationships between entries (scene → characters) with a `role` |
| `entry_details` | One row per filled-in profile field: `section_key` + `field_key` + `value` (lists are stored as JSON arrays). Custom fields use `field_key = 'custom-<id>'` plus a `label` |
| `entry_sections` | Custom sections added to a single entry |
| `image_groups` | Named image sets on an entry: Outfits / Areas / Shots / Variants. `images.group_id` points here |

### Categories
- Built-in categories (`BUILTIN_CATEGORIES` in `templates.cjs`) use the template for their `kind`.
- Custom categories made with the builder store their own template as JSON in `categories.template`.
  `normalizeTemplate()` validates it, assigns stable keys, and records removed fields in `archived`
  so existing text keeps its label.
- `project_hidden_categories` lists the categories a project has switched off. `PRESETS` maps genres to built-ins.
- Field type `ref` (`refCategory: '<category id>'`) is a dropdown of entry names from that category, covering the
  project plus all global entries (`store.refOptions`). The chosen name is stored as plain text.

### Profile templates
`electron/templates.cjs` defines the sections and fields for each category kind (`characters`, `world`,
`scenes`, `items`, `lore`, `custom`), including the dropdown options and the name of each kind's image groups.
Only filled-in fields are stored. **Never rename a field key**: add new keys instead, because the keys are
saved in the database. If an entry changes category, details that don't fit the new template are kept and
shown under "Other details".

`store.entryProfile(id, { sections: ['personality', 'behavior'] })` returns only the requested sections,
with labels and values, plus outfits (and their images' captions and AI descriptions) and connections. This
is the function the AI stage should use to fetch focused context.
| `schema_version` | Migration version. Add new migrations to the end of `MIGRATIONS` in `database.cjs` |

### Global vs project entries
- A project shows its own entries plus the global entries linked to it.
- *Make Global* sets `project_id = NULL` and links the entry back to its project.
- *Copy* duplicates the entry and its image rows. The image files themselves are shared, because they are stored by content.

### Image storage
Images are copied to `images/<first 2 hash chars>/<sha256>.<ext>`, so identical files are stored once.
A file is deleted only when no image row references it any more. All paths are relative to the library folder,
so moving the library only means copying the folder and updating `settings.json`.

## Desktop, web and server

```
electron/handlers.cjs  every shared action (channel -> function), used by both hosts
electron/main.cjs      desktop host: IPC + desktop-only actions (folders, file dialogs, server connection)
server/server.cjs      web host: POST /api/call/<channel>, /api/upload, /files/<path>, sign-in, static dist/
src/api.js             one client: IPC when window.storyApi exists, otherwise fetch to the server
```

- Settings: `settings-core.cjs` (shared file format, validation, key masking); `settings.cjs` adds the
  desktop AppData location and safeStorage encryption for API keys. `publicSettings()` is the only
  view the UI ever gets (keys replaced by `••••1234`).
- Server sign-in: HMAC-signed HttpOnly, SameSite=Strict cookie (secret in `.session-secret`, bound to
  the password). POSTs need an `X-Story: 1` header so other sites can't submit forms to it. Without a
  password the server refuses to listen anywhere but 127.0.0.1 (`npm run web`).
- `library.lock` holds the process id of the program that has the library open; sql.js keeps the
  database in memory and writes it whole, so a second program would overwrite changes.
- Desktop "Connect to Server" loads the server URL in the window with no preload, so server pages get
  no access to the computer.

## AI assistant (electron/ai.cjs)

Providers live in `electron/ai-providers.cjs`: each turns the shared chat messages into a JSON reply
and lists models. Anthropic uses the official `@anthropic-ai/sdk` (beta messages with server-side
fallback, effort `medium`, refusal handling); OpenAI/compatible and Gemini use `fetch`.

Local models (`electron/local-models.cjs`): scans the models folder for `.gguf` files (an `mmproj` file
means the model sees pictures), downloads the models listed in `CATALOG`, and runs one `llama-server` at a
time on a random localhost port with a random API key. The models folder and engine path can only be set
by the desktop app's file pickers, never through `settings:set`.

- Runs in the main process; `ai:ask` and `ai:apply` refuse while `aiEnabled` is false.
- The prompt holds only the context entries, links among them, the writer's notes, the project name and
  description, and category/field keys.
- The model replies with JSON actions (update, create, link). `validate` drops anything that targets an entry
  outside the context or an unknown field. Nothing is written until the user applies it.
- Pictures are sent only by "Fill from pictures", or in chat when "Chat about their pictures" is ticked (a plain-text chat that proposes no changes).

## Series

- `series` holds books; `projects.series_id` (NULL = standalone, set NULL when a series is deleted) and
  `projects.book_order` give the reading order.
- `importFromBook` reuses `copyEntry` (copy) or `makeGlobal` + `linkGlobals` (share), then copies the links
  between the brought cards and the source book's `story_terms` for them. Project-only categories are recreated
  in the target with `createCategory`.

## Story and name tagging

- `story_nodes` is a tree (parent_id) of titled sections, each holding plain text.
- Tags are not stored in the text. `src/mentions.mjs` works them out from card names, aliases and `story_terms`
  (the writer's own tags; a null entry means "never tag"). The longest match wins; manual choices beat names.
- `StoryView` is a textarea over a mirrored copy of the text that draws the highlights, so both must keep
  identical typography.

## Plan for the AI stage
1. Add an `ai/` module in the main process that runs the local vision model.
2. Queue images where `ai_description IS NULL`, then write `ai_description`, `ai_tags`, `ai_model` and `ai_described_at`.
3. The UI already shows `ai_description` in the image panel, and search already covers it.
4. Story AI builds focused context with `entryProfile` (e.g. only `personality` + `behavior` to answer "how
   would this character respond?", or `appearance` + one outfit's images to answer "what do they look like in this scene?").
