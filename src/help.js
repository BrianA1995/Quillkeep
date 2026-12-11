// Explanations shown by the ⓘ info icons throughout the app.
export const HELP = {
  globalLibrary:
    'The Global Library holds characters, races, places and more that you want to reuse. Add them to any project with “Add from Global”. Editing a global entry updates it everywhere it’s used.',
  projectCategories:
    'Turn categories on or off for this project. A sci-fi story might hide Magic & Powers; a fantasy might hide Technology. Hiding a category never deletes anything.',
  categoryTabs: 'Categories group your entries. Click one to see only that kind of entry, or All to see everything.',
  addCategory:
    'Create your own category with the builder: choose the sections and fields (names, dropdowns, links to races…) every entry in it will have.',
  addFromGlobal: 'Bring entries from the Global Library into this project. They stay linked, so edits show up everywhere.',
  search: 'Searches names, summaries, every profile detail, tags, outfits and image captions.',
  reorder: 'Use the ◀ ▶ arrows on a card to change the order. In Scenes, the order is the scene number.',

  category: 'Which category this entry belongs to. Changing it switches the profile layout; nothing you wrote is lost.',
  summary: 'A single line shown under the name on cards. Keep it short, like “Exiled princess turned smuggler”.',
  tags: 'Short keywords for grouping and finding things, e.g. “Act 1”, “villain”, “northern”. Type one and press Enter. Search finds entries by tag.',
  notes: 'A scratchpad for loose ideas, questions and to-dos about this entry. It isn’t part of the profile.',
  profile:
    'The organized description of this entry, split into sections. Fill in as much or as little as you like. Each part is stored separately, so the AI can later look up exactly what it needs (e.g. just personality).',
  addDetail: 'Add your own field to this section, e.g. “Favorite food” or “Recurring dream”.',
  addSection: 'Add a whole new section to this entry only, e.g. “Magic” or “Romance”.',
  customValue: 'Every dropdown has a “Custom…” option, so you’re never limited to the list.',
  connections:
    'Link this entry to others, e.g. the characters and places in a scene, or a character’s allies. Give each link a role. Links show up on both entries.',
  referencedBy: 'Other entries that link to this one.',
  globalBadge: 'Global entries live in the Global Library and can be used in many projects at once.',
  makeGlobal: 'Move this entry to the Global Library so other projects can use it too. It stays in this project.',
  makeCopy: 'Replace the shared global version in this project with a separate copy that only this project uses.',
  copyProfile: 'Copies everything you’ve filled in as neatly formatted text, ready to paste anywhere.',

  groups:
    'Separate sets of images for this entry. For characters, make one per outfit (e.g. “Battle Armor”) and add front, back and side views of each.',
  viewLabel: 'Which view or angle this image shows: front, side, close-up… This helps you (and the AI) pick the right picture.',
  caption: 'Notes about what this specific image shows.',
  mainImage: 'The main image is the cover shown on cards and in lists.',
  mainImages: 'The main pictures of this card. Outfits (or areas, shots, variants) keep their own pictures separately, below. The main image is chosen from these.',
  aiDescription: 'What is in the picture, in words. The AI reads this along with the picture. Write it yourself or use Fill with AI.',

  storage:
    'Everything is saved in this folder: the database (library.db), your images, thumbnails and automatic backups. You can move it, for example to a bigger drive or a synced folder.',
  backup: 'Saves a full copy of your library (database and images) to a folder you choose.',
  theme: 'How the app looks. Old Book is the default parchment and leather style.',
  cardSize: 'How big entry cards appear in the grids.',
  ai:
    'Your writing assistant. It only sees and changes the entries in its Context list, and nothing is saved until you approve it. Turn it off any time with the AI switch in the left sidebar.',
  aiContext:
    'The AI can only read and edit these entries. The one you have open is added automatically. Add others (e.g. two characters to make them related) with “Add entries”. Pin 📌 an entry to keep it in context.',
  aiStoryAccess: 'Whether the AI can read or change your writing. It only gets the parts listed under Story context in the AI panel. Story changes always wait for your approval, even with review off.',
  aiStoryContext:
    'Which parts of your story the AI gets. Add a chapter or scene (with everything inside it) or the whole story, and mark each “see” or “edit”. A part marked inside another wins, so you can let it see the whole story and edit one chapter. With nothing added, it gets the section you have open. To let it add new chapters or scenes, give edit access to the part they go in.',
  storyPictures:
    'Pictures of what this section is about. Pictures are moments in order: 1 happens first, then 2, and so on. If a picture is another view of the one before it (a close-up, a different angle), right-click it and choose “Same moment as the picture before”. It then shares that moment’s number (2, 2b, 2c), so one chapter can mix a sequence with several views of a moment. A short note under a picture (who it is, what happens) helps the AI most. The AI looks at each picture once and saves what it saw, which you can correct. With an online AI, pictures are sent to that company.',
  aiTask:
    'What your request is about. “Write the story” sends a shorter, simpler prompt, which helps small models; “Work on cards” sends the full card fields. “Auto” decides from your wording.',
  aiCardsAccess: 'Whether the AI can read or change story cards. It only gets the cards in its Context list.',
  aiSwitch: 'Turns the AI assistant on or off. While it is off, nothing is sent to any AI.',
  storyOutline:
    'Your story as nested drop-downs: the story, then acts, chapters, scenes, or whatever you like, as deep as you want. Hover a line to add inside it, move it or delete it. Every level can hold writing.',
  storyTags:
    'Card names, first and last names and aliases are tagged as you type. For anything else (“the old man”), select it and choose “Tag as…” once. A dotted underline means more than one card fits. Click a tagged name to open its card or choose what they are wearing (or which variant or area is meant) at that spot. Every tag has its own, so someone can change within a section. Outfits named in the text (purple, dashed) are tagged next to their character too.',
  appearsIn: 'Story sections where this card is named. Click one to jump there.',
  series:
    'Group books into a series (📚), like a trilogy. Add a book with ＋ on the series. In a book, “Bring from another book” carries characters, places and more over from earlier books.',
  aiProvider:
    'Which online AI writes for you. Anthropic (Claude), OpenAI and Google Gemini need an API key from that company and charge per use.',
  aiKey: 'Stored on this computer, encrypted with your Windows account. It is never shown again in full.',
  aiKeyServer: 'Stored on your story server and used only from there; it is never sent back to the browser.',
  aiReview: 'On (recommended): every change the AI suggests is listed with tick boxes, and nothing is saved until you click Save. Off: the AI’s changes are saved straight away.',
  aiSuggestions: 'When on, adding pictures to a card makes the AI look at them and suggest how to fill in the card. When off, use ✨ Fill from Pictures on a card whenever you want.',
  aiPreload: 'Loads the model into memory in the background when the app opens, so the first answer comes quickly. Uses a few GB of memory while loaded.',
  aiVisionModel: 'Leave on “Same model” to use one model for everything. Or choose a second one that only looks at pictures: it describes them in words, and your main model writes from those words, so it can be a text-only story model. On this computer only one is in memory at a time, so switching between them takes a moment.',
  aiLocalModels: 'Models that run on this computer: free, private and offline once downloaded. Every folder in your models folder that holds a .gguf file appears here. Models marked 👁 can look at pictures.',
  fillFromPictures: 'The AI looks at this card’s pictures and suggests what to fill in: looks, clothing, outfits, materials, mood… It knows what kind of card this is and only describes what it can see.',
  cardJson: 'Every field of this card as JSON, the format AI tools read and write. Copy it out, or paste back a filled-in version to update the card (you review the changes first).',
  webBrowser:
    'The app can show this same library in a web browser. "Open in Browser" works on this computer only. "Share on My Network" lets phones, tablets and other computers at home open it too (with a password) while this app stays open.',
  sharing:
    'Network version only. While sharing, anyone on your home network who knows the password can open your stories in a web browser (http://<this computer>:8080). Nothing is reachable from the internet. Sharing stops when you close the app.',
  server:
    'Run Quillkeep on your own server (for example on Proxmox) to use it from any browser. The desktop app can connect to the same server, so everything stays in one library.',
  preset: 'Starts the project with the categories that fit the genre. You can change them any time from the project’s Categories button.',
};
