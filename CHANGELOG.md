# Changelog

A record of every change to AI Story Telling. Newest first.
Format based on [Keep a Changelog](https://keepachangelog.com/); versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Planned (next stage)
- Local vision AI that writes descriptions and tags for each image (fills the `ai_*` image fields already in the database).
- Story AI that uses entries, descriptions and scene links as context.

## [0.1.0] - 2026-11-27

First working version of the Windows desktop app.

### Added
- **Desktop app** built with Electron, React (Vite) and SQLite (sql.js, so no native build tools are needed).
- **Projects**: create, edit and delete them, with a home screen showing project cards and cover images.
- **Categories**: five built-in categories (Characters, World & Locations, Items & Props, Scenes, Lore & Notes),
  plus custom categories that can belong to one project or be shared by all projects.
- **Entries** (a character, place, item, scene, etc.) with name, summary, description, notes and tags. Text saves automatically when you click away.
- **Global Library**: entries shared by every project.
  - "Make Global" moves a project entry into the Global Library and keeps it in the project.
  - "Add from Global" links global entries into a project. Edits show up everywhere the entry is used.
  - "Make Project Copy" and "Copy into Project" make a separate, project-only version.
  - "Remove from Project" unlinks an entry without deleting it.
- **Multiple images per entry** (different views and angles):
  - add images with the file picker or by dragging files from Explorer
  - a view/angle label for each image (Front, Side, Close-up…) with quick presets, plus a caption
  - drag thumbnails to reorder them, and set the main (cover) image
  - full-screen viewer with arrow-key navigation
  - show the image in File Explorer or open it in the default image app
  - a placeholder panel where vision AI descriptions will appear
- **Connections between entries**, e.g. which characters, places and items appear in a scene, each with a role.
  A "Referenced by" list shows links coming from other entries.
- **Scene ordering**: entries in a category can be moved earlier or later. Scenes show their number in the story.
- **Search** across names, summaries, descriptions, notes, tags, image captions, view labels and AI descriptions.
- **Storage**
  - Everything lives in one library folder (default `Documents\AI Story Telling Library`):
    `library.db`, `images\`, `thumbs\`, `backups\`.
  - Images are copied into the library and identified by their content (SHA-256). Duplicate files are stored only once, and a file is deleted only when nothing uses it any more.
  - Thumbnails are generated automatically for fast browsing.
  - The database is backed up automatically at every start (the last 10 copies are kept).
  - Saves are atomic, so a crash can't leave a half-written database.
- **Preferences** (menu bar → *Preferences*, or `Ctrl+,`):
  - Change Library Location: move the library, copy it, start an empty one, or switch to an existing library in that folder
  - Open Library Folder, Back Up Library (full copy to any folder)
  - Theme: **Old Book** (default), Light, Dark or Match Windows; also in the menu bar under *Preferences → Theme*
  - Card size (small / medium / large)
- **Old Book theme** (default): parchment pages with an aged vignette and paper texture, a leather-bound sidebar
  with gilt lettering, serif type with small-caps headings, oxblood ink accents, ❦ section dividers and a gentle
  page-turn animation when a page opens (turned off when Windows "reduce motion" is on).
- If the library folder is missing at startup (e.g. an unplugged drive), the app offers to retry, use the default location or choose another folder.
- Security: the UI has no direct file-system access; images are served through a private `storyimg://` protocol limited to the library folder.
- Automated tests for the data layer (`npm test`).
- Windows installer build (`npm run dist`).
