# AI Story Telling

A Windows desktop app for building stories visually. Organize **projects** into characters, worlds, items,
scenes and your own categories. Give every entry **multiple images** (front, side, close-up, outfits, day/night…)
so the story can be shown from every angle. Anything can be made **global** so you can reuse it in every project.

An optional, local AI writing assistant can help when you switch it on. A vision model that describes images is the next stage.

## Features

- Optional **AI assistant** (off by default) that only sees and changes the entries you put in its context, and saves nothing until you approve it
- A **Story** section with nested acts, chapters and scenes, where names are tagged to their cards as you write
- **Series** of books (e.g. a trilogy), with "Bring from another book" to carry characters and places into a sequel
- Projects with built-in and custom categories
- In-depth, organized profiles: collapsible sections with dropdowns and trait chips, for characters (appearance,
  personality, behavior & voice, background, abilities, story arc…), places, scenes, items and lore, plus your
  own custom details and sections
- **Outfits** for characters, each with its own set of images (also Areas for places, Shots for scenes, Variants for items)
- Races & Species, Creatures, Factions, Magic, Technology and Vehicles categories; turn categories on/off per project with genre presets
- A custom category builder: design your own sections and fields (text, dropdowns, multi-pick, pick-from-category)
- ⓘ info icons that explain every feature
- Global Library shared by all projects (linked, so an edit shows up everywhere, or copied as a separate version)
- Multi-image galleries with view labels, captions, reordering, a main image and a full-screen viewer
- Drag and drop images from File Explorer
- Connections between entries (e.g. the characters and locations in a scene)
- Scene ordering, tags and full-text search
- A local library folder you can change in **Preferences**, with automatic database backups
- An **Old Book** look by default (parchment and leather), with Light and Dark themes available in Preferences

See [CHANGELOG.md](CHANGELOG.md) for the full list of changes, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it is built.

## Getting started

Requirements: [Node.js](https://nodejs.org/) 22.12 or newer, on Windows 10/11.

```powershell
npm install        # install dependencies
npm run dev        # run with live reload while developing
npm start          # build the UI and run the app
npm test           # run the data-layer tests
npm run dist       # build a Windows installer into release\
```

## AI assistant (optional)

1. Install [Ollama](https://ollama.com/) and run `ollama pull llama3.1` (or another model).
2. Flip the **AI Assistant** switch in the sidebar. Pick the model in **Preferences** if needed.
3. Open a project, add the entries you want it to work with to **Context**, and tell it what you want.

## Demo story

Close the app, then run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\make-demo-art.ps1 -Out demo-art
npm run demo -- "$env:USERPROFILE\Documents\AI Story Telling Library" "$PWD\demo-art"
```

## Where is my data?

By default: `Documents\AI Story Telling Library`. Change it in **Preferences → Change Library Location…**.

```
AI Story Telling Library\
  library.db     all projects, entries, captions, links (SQLite)
  images\        your original images (stored once, named by content hash)
  thumbs\        generated thumbnails
  backups\       automatic database backups (last 10 starts)
```

To back up everything, use **File → Back Up Library…** or copy that folder.
