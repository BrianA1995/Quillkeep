# Quillkeep

<h2 align="center">⬇ Download Quillkeep for Windows ⬇</h2>

<p align="center">
  <a href="https://github.com/BrianA1995/Quillkeep/releases/download/v0.8.2/Quillkeep-Windows.zip"><img src="https://img.shields.io/badge/%E2%AC%87%20DOWNLOAD%20HERE-Windows-2ea44f?style=for-the-badge&logo=windows&logoColor=white&labelColor=1f7a37" alt="DOWNLOAD HERE" height="70"></a>
</p>

<p align="center"><strong>Windows 10 and 11 only</strong> · version 0.8.2 pre-release · PDF user guide included</p>

Download the zip, extract it, and double-click **Quillkeep.exe**. Nothing to install. The PDF user guide is inside.

A Windows desktop app for building stories visually. Organize **projects** into characters, worlds, items,
scenes and your own categories. Give every entry **multiple images** (front, side, close-up, outfits, day/night…)
so the story can be shown from every angle. Anything can be made **global** so you can reuse it in every project.

An optional AI assistant, on your computer or online, can help when you switch it on.

**Windows is the only version available today.** It is a pre-release, so it is not ready for production use:
keep backups of your writing (**File → Back Up Library…**).

## Roadmap

**Available now (0.8.2 pre-release, Windows, single person)**
- [x] Story cards with profiles, pictures, outfits and variants
- [x] Story writing with formatting, automatic name tags and an outfit per tag
- [x] Word export, first-run walkthrough and PDF user guide
- [x] Start-up screen and story book app icon
- [x] Optional AI assistant, including filling in cards from pictures

**Next: getting to 1.0**
- [ ] Test the pre-release and fix the problems found
- [ ] New user guide screenshots showing the Quillkeep name
- [ ] First full (production) release for Windows

**Later**
- [ ] Network version: share a library on your home network, protected by a password

## Features

- Optional **AI assistant** (off by default) that only sees and changes the entries you put in its context, and by default saves nothing until you approve it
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
- Pictures on chapters and scenes (moments in order, or views of one scene) that the optional AI can write from
- Saved AI chats with a memory meter and compaction, and `@` tags for cards and outfits
- An **Old Book** look by default (parchment and leather), with Light and Dark themes available in Preferences

See [CHANGELOG.md](CHANGELOG.md) for the full list of changes, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it is built.

## For developers

Everything below is for running Quillkeep from its source code. You don’t need it to use the download.

Requirements: [Node.js](https://nodejs.org/) 22.12 or newer, on Windows 10/11.

```powershell
npm install        # install dependencies
npm run dev        # run with live reload while developing
npm start          # build the UI and run the app
npm test           # run the data-layer tests
npm run package    # build the portable Windows .exe and zip into release\
npm run web        # use it as a web app in your browser on this computer
```

## Web app and home server (from source, not part of the download)

- **On this computer:** close the Windows app and run `npm run web`. It opens in your browser at
  `http://localhost:5180`, using the same library, and can't be reached from other machines.
- **On your server (e.g. Proxmox):** run it with Docker and a password, then use it from any browser
  or connect the Windows app to it (File → Connect to Server…). See [docs/SERVER.md](docs/SERVER.md).

## AI assistant (optional)

1. Choose a provider in **Preferences → AI**:
   - **On this computer** (free, private): get the engine once (below), then click **Download** on a model.
   - **Anthropic (Claude)**, **OpenAI** or **Google Gemini**: paste an API key from that company.
   - Any **OpenAI-compatible** service (OpenRouter, LM Studio, Ollama, …): enter its address and key.
2. Flip the **AI Assistant** switch in the sidebar and pick a model.
3. Open a project, add the entries you want it to work with to **Context**, and tell it what you want.

### Models on this computer

One model can do everything. Or choose a second **Model for looking at pictures** in Preferences → AI:
it only describes pictures, and your main model, which may be a text-only story model such as Muse 12B,
writes the story, fills in the cards and checks the writing. Only one model is in memory at a time.

**📚 Create full story** (AI panel, with Story set to "Can see and edit"): say what the story is about and what each
chapter is about (with pictures and tags if you like), and the AI plans and writes every scene as its own new section
for you to edit.

Quillkeep runs models with [llama.cpp](https://github.com/ggml-org/llama.cpp/releases)'s `llama-server`,
which is not included. On 64-bit Windows, **Download engine** in Preferences → AI fetches a fixed release,
checks it and unpacks it into `models\llama.cpp\`. You can also unzip one there yourself, or point
Preferences → AI to your own copy.

The `models` folder is in the project folder when run from source, and next to `Quillkeep.exe` in the
download. It is ignored by Git. Each subfolder holding a `.gguf` file is a model; add its `mmproj` file
so it can see pictures.

## Demo story

Close the app, then run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\make-demo-art.ps1 -Out demo-art
npm run demo -- "$env:USERPROFILE\Documents\Quillkeep Library" "$PWD\demo-art"
```

## Where is my data?

By default: `Documents\Quillkeep Library`. Change it in **Preferences → Change Library Location…**.

```
Quillkeep Library\
  library.db     all projects, entries, captions, links (SQLite)
  images\        your original images (stored once, named by content hash)
  thumbs\        generated thumbnails
  backups\       automatic database backups (last 10 starts)
```

To back up everything, use **File → Back Up Library…** or copy that folder.

Preferences are kept separately by each copy of the app, in a `quillkeep-settings` folder next to
`Quillkeep.exe` (or in the project folder when run from source). A new copy starts with the default
preferences, using the library in `Documents\Quillkeep Library`. To move your preferences to a new version, copy that folder.
