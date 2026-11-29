# Changelog

A record of every change to Quillkeep (formerly AI Story Telling). Newest first.
Format based on [Keep a Changelog](https://keepachangelog.com/); versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Local AI models run from a **models** folder with llama.cpp's `llama-server`; any `.gguf` model put there is listed.
- Preferences → AI lists models as downloaded or not, with download buttons for three suggested ones
  (including an unrestricted one), progress, stop and resume.
- **Chat about their pictures** in the AI panel: a plain conversation about the pictures of the cards in context.

### Changed
- **Ollama is no longer built in.** Ollama users can connect through the OpenAI-compatible service
  (`http://localhost:11434/v1`).

### Planned (next stage)
- Network version package (sharing on the home network with a password).

## [0.8.2] - 2026-11-28

### Added
- A start-up screen that appears while the program unpacks and loads.
- A story book app icon.

### Changed
- GitHub page: larger download button, Windows-only notice and a roadmap.

## [0.8.1] - 2026-11-28

### Changed
- The app is now called **Quillkeep**. A library and settings made under the old name
  (`Documents\AI Story Telling Library`) are still found and used.

## [0.8.0] - 2026-11-28

### Added
- **Story formatting**: the story editor has a toolbar with headings, bold, italic, underline,
  strikethrough, bullet and numbered lists (nested), Tab indents, quotes, alignment, undo/redo and
  clear formatting. Name tags are still drawn while you write. Old plain-text sections open unchanged.
- **Export to Word (.docx)** keeping all formatting; the outline becomes Word headings. Choose the
  whole story, one section, or every story; act page breaks, book-style indents, font and spacing.
- **Project as JSON**: every card and the whole story in one file for AI tools.
- **Cards as JSON** (`{ } JSON` on a card): every field, outfit and picture; paste back edited JSON
  to update the card after reviewing the changes. Works with the AI off.
- **Fill from Pictures**: the AI looks at a card's pictures (any kind of card) and suggests field
  details, outfit/area descriptions and picture descriptions and tags. The prompt tells the model
  what kind of card it is and what to look for (characters, creatures, places, items, vehicles…).
  Pictures are shrunk to 1280px before sending. Works with Ollama, Claude, OpenAI, Gemini and
  OpenAI-compatible services.
- AI settings: "review every change" (on by default), "suggest card details when I add pictures"
  (off by default), an easy switch between local and online AI that remembers each one's model,
  downloading Ollama models with progress in the background, loading a model now or when the app
  opens, and built-in setup steps for local models and API keys.
- **Outfit tags** in the story: an outfit is tagged next to its character, and can be tagged by hand.
- **Outfit per tag**: click a tagged name in the story to choose what the character is wearing (or
  which variant, area or shot is meant) at that spot, without writing it out. Each tag has its own,
  so outfits can change within a section. Saved on the words, so it survives editing; listed in
  "In this section" and the project JSON.
- Outfits now use a coat icon (🧥), which suits armour as well as clothes.

### Changed
- Card pages put the details first: the pictures panel is narrower by default and can be resized
  by dragging the bar beside it (remembered); click a picture to see it full size.
- The AI reads cards in the same JSON format (with every field listed), and can now also describe
  pictures and outfits.
- Applying AI or JSON changes no longer requires the AI switch (it only saves what you approved).

## [0.7.1] - 2026-11-27

### Fixed
- Web version: opening a project showed a stack of "Cannot read properties of null (reading 'includeHidden')"
  messages. Arguments left out by the page reached the server as `null`, which skipped the action's
  defaults; they now arrive as left out, exactly like in the Windows app.
- Web version: when the page can't reach the app (e.g. the `npm run web` window was closed) it now says
  so instead of "Failed to fetch".

## [0.7.0] - 2026-11-27

Web app, home server and more AI providers.

### Added
- **Web version.** The same app runs in a web browser, served by `server/server.cjs`. It reuses the
  desktop app's data code and actions (`electron/handlers.cjs`), so the two can't drift apart.
  - **On your home server** (e.g. Proxmox): password sign-in (30-day session cookie, slowed down after
    5 wrong tries), image uploads with thumbnails, a daily database backup, and a Docker image
    (`Dockerfile`, `docker-compose.yml`) or a systemd service. Step-by-step guide: [docs/SERVER.md](docs/SERVER.md).
  - **On this computer:** `npm run web` opens the web app in your browser using the same library as the
    Windows app. It's only reachable from this computer, so it needs no password.
- **Connect the Windows app to your server** (File → Connect to Server…, or Preferences → Home server).
  The window then shows the server's library; File → Disconnect switches back to this computer's.
- **AI providers:** besides Ollama, the assistant can use **Anthropic (Claude)**, **OpenAI**, **Google Gemini**,
  or any **OpenAI-compatible** service (OpenRouter, LM Studio, …). Choose it in **Preferences → AI**.
  - Claude uses Anthropic's official SDK, defaults to Claude Opus 5.5, and has Anthropic's automatic
    fallback turned on (if Claude declines a request, Anthropic retries it on a suitable fallback model).
  - The model list comes live from the provider; "Check connection" shows whether the key works.
- **API keys** are entered in Preferences → AI and shown only as "Saved ••••1234". On Windows they are
  encrypted with your Windows account; on the server they stay in the server's settings file. Keys are
  never sent to the browser.
- A library can only be open in one program at a time (Windows app, local web app or server), which
  prevents two of them overwriting each other's changes.
- Tests for the server (sign-in, actions, uploads, file access, key privacy, local mode) and the library lock.

### Changed
- Preferences' AI section moved into its own panel (`AiSettings.jsx`) with provider, key, address and model.
- The desktop app's actions now come from the shared `electron/handlers.cjs`; only desktop-only actions
  (folders, file pickers, server connection) stay in `main.cjs`.
- Dropping images onto a card goes through one shared helper for both the desktop and web versions.

## [0.6.0] - 2026-11-27

Series and sequels.

### Added
- **Series** (📚 in the sidebar's Projects heading): a drop-down that holds books in order, like a trilogy.
  Hover a series to add a book (＋), rename it or delete it (its books are kept as standalone projects).
  Existing projects can be moved into or out of a series from their ✏️ Edit form.
- A new book in a series starts with the same categories as the previous book.
- Books show "Series · Book 2 of 3" above their title, and their series on the Home page.
- **📥 Bring from another book**: pick cards from any other book (the previous book is chosen for you) and either
  - **Copy** them: the sequel gets its own version to change (older, new outfits, new fears) without touching the earlier book, or
  - **Share** them: one card used by both books (moved to the Global Library).
  Connections between the cards you bring, your story name tags (e.g. "the scout"), and project-only custom
  categories (e.g. Gods & Pantheon) come along. Cards whose name already exists in the book are marked.
- The card picker gained "Select all".
- Demo: "The Ember Crown" is now Book 1 of **The Ember Cycle**, with Book 2 **The Ashen Throne** built from it.
- Tests for series and importing.

## [0.5.0] - 2026-11-27

The story itself: a place to write, with names that tag themselves.

### Added
- **📖 Story** section in every project (projects now open on it; cards are under **🗂 Story Cards**).
- Nested outline drop-downs, as deep as you like (story → act → chapter → scene): add inside, rename, move up/down,
  delete, open/close. Every level has its own writing page. Autosaves as you type.
- **Automatic name tagging**: card names, first and last names (titles like "Queen" or "Brother" are skipped) and the
  *aliases* field are highlighted as you write.
  - Click a tagged name to open its card.
  - Select any other word or phrase and **Tag as…** a card once; it's remembered for the whole project.
  - Create a new card straight from a selected name.
  - A name that fits several cards gets a dotted underline until you choose.
  - **Don't tag this word** for false matches; **Your tags** lists and undoes your choices.
- "In this section" chips under the text, and **Appears in the story** on each card, linking back to the section.
- Word counts, demo story text, and tests for sections and tagging.

### Changed
- The AI panel and story tagging share one card picker.
- The AI assistant does not read the written story yet.

### Known limits
- A tagged word means the same card everywhere in the project.
- After renaming a card, old text using the previous name is no longer tagged unless you add it as an alias.

## [0.4.0] - 2026-11-27

AI assistant (optional, local) and a demo fantasy story.

### Added
- **AI on/off switch** in the left sidebar and in Preferences. Off by default; nothing is sent to any AI while off.
- **AI Assistant panel** beside your story cards, powered by a local model through [Ollama](https://ollama.com/):
  - **Context list**: the AI only sees and can only change the entries you add. The open entry is included
    automatically (can be turned off); 📌 keeps an entry in context. Connections to entries outside the context
    are not sent.
  - Extra context / instructions box, remembered per project.
  - Ask questions, create new entries (e.g. a character), update fields, or connect entries ("uncle of…").
  - **Review before saving**: every proposed change is listed with before → after, each with a checkbox.
    Attempts to touch anything outside the context are blocked and reported.
  - Open cards refresh as soon as changes are applied; new entries have an "Open new entry" button and stay
    fully editable like any other card.
- Preferences → AI Assistant: Ollama address, model picker and connection check.
- **Demo story "The Ember Crown"** (`npm run demo`) using every feature of the app, with placeholder art.
- Tests for the AI context limits and approval handling.

## [0.3.0] - 2026-11-27

Help icons, new categories, a custom category builder and per-project categories.

### Added
- **ⓘ Info icons** throughout the app explain what each feature does (tags, summary, notes, category, profile,
  sections, connections, outfits, view labels, captions, main image, AI description, Global Library, search,
  storage folder, backups, theme…). Hover over one or click it. All the text lives in `src/help.js`.
- **Races & Species** built-in category with a full template (physical traits, nature, abilities and weaknesses,
  culture, naming conventions, relations with other races, history) and Subraces & Variants image sets.
  It's shared, so races defined in the Global Library are available in every project.
- **Creatures** built-in category (type, size, habitat, danger level, intelligence, diet, behavior, social structure,
  attacks, defenses, weaknesses, ecology and legends) with Variants & Life Stages image sets.
- Genre categories: **Factions & Organizations**, **Magic & Powers**, **Technology**, **Vehicles & Ships**, each with its own template.
- **Pick-from-category fields**: a character's *Species / race* is a dropdown of the races you've created (project +
  global), with ↗ to open the chosen race. A scene's *Location*, a race's *Homeland* and a faction's *Headquarters*
  pick from World & Locations the same way. Custom… still allows typing anything.
- **Custom category builder**: "＋ Category" opens a builder window where you:
  - name the category and pick an icon, and choose "This project only" or "All projects & Global Library"
  - start blank or from a copy of any built-in category
  - add, rename, reorder and remove sections and fields
  - choose each field's type: Short text, Long text, Dropdown, Multi-pick, or Pick from a category (e.g. Race)
  - quick-add common fields (First name, Last name, Race / species, Age, Appearance, Personality…)
  - give any field ⓘ help text
  - optionally turn on image sets with your own name (e.g. "Avatar / Avatars")
  Existing custom categories can be reopened with "✎ Edit Layout". Removing a field keeps whatever was already
  written in it (shown under its old name).
- **Per-project categories**: "🗂 Categories" in a project switches categories on or off, with presets
  (Fantasy, Sci-Fi, Modern / Realistic, Everything). Hidden categories and their entries are only hidden, never deleted.
  The Global Library always shows every category.
- **New Project** asks what kind of story it is and starts with the matching categories.
- Database migration v3: custom category layouts, category descriptions and per-project hidden categories.

### Changed
- Built-in categories are now ordered: Characters, Races & Species, Creatures, World & Locations, Factions,
  Items & Props, Magic & Powers, Technology, Vehicles & Ships, Scenes, Lore & Notes.
- "Add from Global" only offers entries from categories the project uses.

## [0.2.0] - 2026-11-27

In-depth, organized profiles in place of the single "Description" box, plus Outfits for characters.

### Added
- **Structured profiles**: each category has its own set of collapsible sections ("buckets"), with
  dropdowns, multi-pick chips and text fields:
  - **Characters**: Overview, Basics (name, aliases, age, gender, pronouns, species, role, occupation, origin,
    status), Appearance (build, height, hair, eyes, skin, face, marks, posture, voice…), Personality (traits,
    temperament, moral compass, strengths, flaws, fears, desires, values, quirks, likes/dislikes, humor),
    Behavior & Voice (speech style, catchphrases, social style, decision-making, conflict style, and reactions
    under stress, when angry or happy, with strangers and with loved ones), Background, Skills & Abilities, Story Arc.
  - **World & Locations**: Overview, Basics (type of place, located in, size, population, ruler, era), Look & Atmosphere
    (mood chips, palette, lighting, sounds, smells, landmarks), Geography & Environment (terrain, climate,
    plants, creatures), Culture & Society, History, Story Use.
  - **Scenes**: Overview, Basics (chapter, POV, location, time of day, weather), Setting & Atmosphere,
    Story Beats (opening, key events, turning point, closing), Characters in the Scene (goals, conflict,
    emotions, outfits worn), Dialogue, Purpose & Presentation (story function, foreshadowing, shot type, pacing).
  - **Items & Props**: Overview, Basics, Appearance (materials, condition, markings), Function & Powers, History & Lore.
  - **Lore & Notes** and **custom categories** each get a template that fits them.
- Every dropdown has a **"✎ Custom…"** option for values that aren't in the list.
- **"＋ Add a detail"** in any section adds your own named field (e.g. "Favorite food").
- **"＋ Section"** adds a whole custom section to an entry (e.g. "Magic", "Romance").
- Section navigation chips with filled-in counts, a progress bar on each section, and Expand all / Collapse all.
  The app remembers which sections you keep open for each category.
- **Outfits** for characters: named outfits, each with its own images, a description (pieces, colors, materials) and
  when they wear it. Images can be added straight into an outfit or moved between outfits.
  The same feature appears as **Areas & Views** for places, **Shots & Panels** for scenes and **Variants & States** for items.
- **📋 Copy Profile** copies every filled-in detail as neatly formatted text.
- AI-ready profile access (`entries:profile`) that can return just the sections asked for
  (e.g. only `personality` and `behavior`), along with outfits, their images and connections.
- Search now also covers profile details and outfit names and descriptions.
- Copying an entry to a project also copies its profile, custom sections and outfits.

### Changed
- The free-text **Description** box is replaced by the structured profile. Existing descriptions were moved
  automatically into each entry's **Overview** section (database migration v2).
- "Notes" is now "Notes & ideas" and sits below the profile. The one-line summary sits next to the category at the top.
- The image panel stays in view while you scroll through a long profile.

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
