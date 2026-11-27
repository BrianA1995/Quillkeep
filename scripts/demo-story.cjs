// Builds the demo fantasy story "The Ember Crown" into a library, using every feature.
// Close the app first, then run:  npm run demo -- "<library folder>" "<art folder>"
// (runs under Electron so thumbnails are generated)
const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const { Library } = require('../electron/library.cjs');
const { createStore } = require('../electron/store.cjs');

const [libraryPath, artDir] = process.argv.slice(-2);

// Written story: nested sections with names the app tags by itself.
function writeStory(s, projectId) {
  if (s.storyData(projectId).nodes.length) return false;
  const add = (parent, title, content = '') => {
    const n = s.createStoryNode({ projectId, parentId: parent && parent.id, title });
    if (content) s.updateStoryNode(n.id, { content });
    return n;
  };
  const story = add(null, 'The Ember Crown', 'A scout with a stolen birthright, a mage who pays for fire with memories, and a queen who no longer remembers why she wanted the Crown.');
  const act1 = add(story, 'Act 1: Smoke');
  add(act1, 'Chapter 1: The Ash-Tithe', 'The Lower Market stank of sulfur and fresh bread when the Ashen Court came for the tithe.\n\nKael pulled his hood low and slid the stolen candles under his coat. “Run first, ask later,” he muttered. Then an inquisitor seized a child by the wrist, and the awnings burst into flame.\n\nAcross the market, a man in a clay mask looked straight into Cinder’s eyes and smiled.');
  const act2 = add(story, 'Act 2: Green Fire');
  add(act2, 'Chapter 6: Into the Whisperwood', 'The Whisperwood did not want him there. Kael could feel it in the murmur of the leaves, and in the two green lanterns following him through the fog. A gloomstalker.\n\nLyra Venn stepped out between the roots, closed her eyes, and burned a memory. “That cost me my mother’s face,” said Lyra. “You had better be worth it.”');
  const act3 = add(story, 'Act 3: The Oath Wall');
  add(act3, 'Chapter 11: The Monk’s Bargain', 'In the Cinder Peaks, Brother Tamsin held a candle to the stone and would not meet Kael’s gaze.\n\n“Your parents carved their oath here,” said Tamsin. “So did I. I swore you would never learn that Queen Morwenna wears what is yours.”');
  const act4 = add(story, 'Act 4: Crown of Ash');
  add(act4, 'Chapter 20: The Fall', 'Morwenna held out the Ember Crown above the glass floor of Emberhold. “It will give you back everything they took.”\n\n“It will take what’s left,” said Kael, and let it fall.');
  return true;
}

// Series: the demo becomes Book 1 of a trilogy, with a short Book 2 built from it.
function addSequel(s, bookOneId) {
  if (s.listSeries().some((x) => x.name === 'The Ember Cycle')) return false;
  const cycle = s.createSeries({ name: 'The Ember Cycle', description: 'Three books about the last Ashborn heir.' });
  s.updateProject(bookOneId, { seriesId: cycle.id });
  const book2 = s.createProject({
    name: 'The Ashen Throne',
    description: 'A year after the Crown fell, its three shards begin to call out to Kael.',
    seriesId: cycle.id,
  });
  const byName = Object.fromEntries(s.listEntries({ projectId: bookOneId }).map((e) => [e.name, e.id]));
  // Kael and Lyra change in Book 2, so they get their own copies; the Crown and city too.
  s.importFromBook(book2.id, bookOneId, ['Kael Ardent', 'Lyra Venn', 'The Ember Crown', 'Emberhold', 'Ashborn'].map((n) => byName[n]), { mode: 'copy' });
  // Tamsin and the races are already shared, so they're simply linked.
  s.importFromBook(book2.id, bookOneId, ['Brother Tamsin', 'Humans', 'Sylvari Elves'].map((n) => byName[n]), { mode: 'link' });
  const kael2 = s.listEntries({ projectId: book2.id }).find((e) => e.name === 'Kael Ardent');
  s.updateEntry(kael2.id, { summary: 'Reluctant guardian of the three shards', tags: ['protagonist', 'Book 2'] });
  s.setDetail(kael2.id, 'basics', 'age', '20');
  s.setDetail(kael2.id, 'personality', 'fears', 'That the Crown is still inside him.');
  const story = s.createStoryNode({ projectId: book2.id, title: 'The Ashen Throne' });
  const act1 = s.createStoryNode({ projectId: book2.id, parentId: story.id, title: 'Act 1: Shards' });
  const ch1 = s.createStoryNode({ projectId: book2.id, parentId: act1.id, title: 'Chapter 1: A Year of Cold Fires' });
  s.updateStoryNode(ch1.id, { content: 'A year after the fall, Emberhold still smelled of smoke. Kael kept the shard wrapped in leather and never looked at it.\n\nLyra found him on the wall at dawn. “It called to me again,” she said. “The scout can’t hide from this one.”' });
  return true;
}

async function main() {
  const lib = await Library.open(libraryPath);
  const s = createStore(() => lib);
  const existing = s.listProjects().find((p) => p.name === 'The Ember Crown');
  if (existing) {
    const added = [writeStory(s, existing.id) && 'the written story', addSequel(s, existing.id) && 'the series and Book 2'].filter(Boolean);
    console.log(added.length ? `Added ${added.join(' and ')} to the demo.` : 'Demo story already exists. Nothing changed.');
    lib.close();
    return;
  }
  const art = (k) => path.join(artDir, `${k}.png`);
  const fill = (e, data) => {
    for (const [section, fields] of Object.entries(data)) {
      for (const [field, value] of Object.entries(fields)) s.setDetail(e.id, section, field, value);
    }
  };
  // images: [artKey, viewLabel, caption]
  const addImages = (e, list, groupId = null) => {
    s.importImages(e.id, list.map((l) => art(l[0])), groupId);
    const imgs = s.getEntry(e.id).images.slice(-list.length);
    imgs.forEach((img, i) => s.updateImage(img.id, { view_label: list[i][1], caption: list[i][2] || '' }));
    return imgs;
  };
  const outfit = (e, name, description, usage, list) => {
    const g = s.createGroup(e.id, name);
    s.updateGroup(g.id, { description, usage });
    return addImages(e, list, g.id);
  };
  const entry = (projectId, categoryId, name, summary, tags = [], notes = '') => {
    const e = s.createEntry({ projectId, categoryId, name });
    s.updateEntry(e.id, { summary, tags, notes });
    return e;
  };

  // ===================== GLOBAL LIBRARY (reusable in any story) =====================
  const humans = entry(null, 'cat-races', 'Humans', 'Short-lived, stubborn and everywhere', ['race', 'common']);
  fill(humans, {
    overview: { overview: 'The most numerous people of the realm. What they lack in years they make up for in ambition.' },
    basics: { kind: 'Humanoid', population: 'Dominant', lifespan: 'About 70 years', maturity: '18', languages: ['Common', 'Old Ember'] },
    appearance: { look: 'Every shape and shade imaginable.', height: 'Human-sized', build: 'Average' },
    nature: { traits: ['Proud', 'Industrious', 'Curious'], stereotypes: 'Elves call them “mayflies”, quick to build and quicker to burn.' },
    culture: { naming: 'Given name + family or trade name (Kael Ardent, Mira the Cooper).' },
  });
  addImages(humans, [['humans', 'Reference', 'Typical townsfolk silhouette']]);

  const elves = entry(null, 'cat-races', 'Sylvari Elves', 'Forest-bound elves who remember the Sundering', ['race', 'elves']);
  fill(elves, {
    overview: { overview: 'An ancient people bound to the old forests. Their memories stretch back to before the Sundering.' },
    basics: { kind: 'Elf-like', population: 'Uncommon', lifespan: 'Around 600 years', maturity: '90', languages: ['Sylvan', 'Common'] },
    appearance: { look: 'Tall and willow-thin, with bark-patterned freckles.', height: 'Tall', build: 'Slight', eyes: 'Leaf-green to silver', features: 'Long ears that twitch with emotion; faint bioluminescent veins at night.' },
    nature: { traits: ['Secretive', 'Spiritual', 'Patient'], outlook: 'Time is a river; humans are pebbles in it.' },
    abilities: { innate: 'Can hear trees “speak” (a slow, wordless pressure).', senses: 'Low-light vision', weaknesses: 'Iron burns their skin.' },
    culture: { naming: 'One flowing given name, plus the tree of their birth-grove.', relations: 'Wary of humans; old allies of the Stonekin.' },
  });
  addImages(elves, [['elves', 'Reference', 'Sylvari in grove-cloak']]);
  const elfVariant = s.createGroup(elves.id, 'Moon-Sylvari');
  s.updateGroup(elfVariant.id, { description: 'Pale, silver-haired line that lives in the high canopy.', usage: 'Northern Whisperwood' });

  const dwarves = entry(null, 'cat-races', 'Stonekin Dwarves', 'Mountain folk who carve memory into stone', ['race', 'dwarves']);
  fill(dwarves, {
    overview: { overview: 'Broad, patient people of the Cinder Peaks who record every oath in stone.' },
    basics: { kind: 'Dwarf-like', population: 'Uncommon', lifespan: 'About 250 years', languages: ['Stonetongue', 'Common'] },
    appearance: { height: 'Short', build: 'Massive', skin: 'Grey to ruddy, often marked by forge-scars', features: 'Braided beards (all genders) with carved stone beads.' },
    nature: { traits: ['Honorable', 'Industrious', 'Proud'] },
    culture: { customs: 'Oaths are carved, never spoken. An uncarved promise means nothing.', religion: 'Reverence for Ithra, the Last Flame.' },
  });
  addImages(dwarves, [['dwarves', 'Reference', 'Stonekin smith']]);

  const drake = entry(null, 'cat-creatures', 'Ashwing Drake', 'Ember-feathered drakes that nest in volcanic vents', ['creature', 'dragon-kin']);
  fill(drake, {
    overview: { overview: 'Horse-sized drakes with feathers like cooling embers. Prized as mounts, feared as wild hunters.' },
    basics: { type: 'Dragon', size: 'Large', habitat: ['Mountains', 'Caves'], danger: 'Dangerous', intelligence: 'Clever', rarity: 'Rare', diet: 'Carnivore' },
    appearance: { look: 'Lean, long-necked drake with ember-tipped feathers instead of scales.', colors: 'Charcoal to glowing orange', sounds: 'A crackling, kettle-like hiss' },
    behavior: { temperament: 'Territorial', social: 'Pairs', activity: 'Dawn & dusk', humans: 'Will bond with a rider who survives its first flame.' },
    abilities: { attacks: 'Ember breath, talons', weaknesses: 'Cold water makes its feathers seize.' },
    ecology: { lifecycle: 'Eggs must be incubated in lava-heat for a year.', legends: 'Said to be Ithra’s sparks given wings.' },
  });
  const stages = s.createGroup(drake.id, 'Life stages');
  s.updateGroup(stages.id, { description: 'From hatchling to adult', usage: 'Hatchlings appear in Act 2' });
  addImages(drake, [['drake-adult', 'Full body', 'Adult in hunting posture'], ['drake-hatchling', 'Hatchling', 'Newly hatched, still soft-feathered']], stages.id);

  // A custom category made with the category builder (shared with every project)
  const gods = s.createCategory({
    projectId: null,
    name: 'Gods & Pantheon',
    icon: '⚡',
    description: 'The deities worshipped (and feared) across the realm.',
    template: {
      sections: [
        { title: 'Identity', icon: '🪪', fields: [
          { label: 'True name', type: 'text' },
          { label: 'Epithet', type: 'text', help: 'The title mortals use, e.g. “the Last Flame”.' },
          { label: 'Domain', type: 'select', options: 'Fire, Sea, Sky, Death, Harvest, War, Memory' },
          { label: 'Worshipped by', type: 'ref', refCategory: 'cat-races' },
          { label: 'Status', type: 'select', options: 'Active, Sleeping, Dead, Forgotten' },
        ] },
        { title: 'Manifestation', icon: '✨', fields: [
          { label: 'Appearance', type: 'textarea' },
          { label: 'Symbols', type: 'multi', options: 'Flame, Crown, Eye, Serpent, Tree' },
        ] },
        { title: 'Faith', icon: '🕯️', fields: [
          { label: 'Commandments', type: 'textarea' },
          { label: 'Rituals', type: 'textarea' },
        ] },
      ],
      groups: { singular: 'Avatar', plural: 'Avatars' },
    },
  });
  const ithra = entry(null, gods.id, 'Ithra, the Last Flame', 'The dying fire-goddess whose heart became the Ember Crown', ['god', 'fire']);
  const gt = s.getEntry(ithra.id).template;
  const f = (si, fi) => [gt.sections[si].key, gt.sections[si].fields[fi].key];
  [[0, 0, 'Ithra'], [0, 1, 'the Last Flame'], [0, 2, 'Fire'], [0, 3, 'Stonekin Dwarves'], [0, 4, 'Sleeping'],
    [1, 0, 'A woman of living flame whose edges flicker into birds.'], [1, 1, ['Flame', 'Crown']],
    [2, 0, 'Keep a flame burning for the dead. Never wear another’s fire.']].forEach(([si, fi, v]) => s.setDetail(ithra.id, ...f(si, fi), v));
  const avatar = s.createGroup(ithra.id, 'The Burning Woman');
  addImages(ithra, [['ithra', 'Concept art', 'Her most common vision']], avatar.id);

  // ===================== PROJECT =====================
  const p = s.createProject({
    name: 'The Ember Crown',
    description: 'A scout with a stolen birthright must reforge a goddess’s crown before an ashen queen burns the realm to keep it.',
    preset: 'fantasy',
  });
  const P = p.id;
  s.linkGlobals(P, [humans.id, elves.id, dwarves.id, drake.id, ithra.id]);

  // project-only race
  const ashborn = entry(P, 'cat-races', 'Ashborn', 'Humans touched by Ithra’s fire', ['race', 'rare']);
  fill(ashborn, {
    overview: { overview: 'Rare humans born with ember-flecked eyes. They can hold the Crown without burning.' },
    basics: { kind: 'Human variant', population: 'Nearly extinct', lifespan: 'Human, but they never feel cold' },
    appearance: { features: 'Ember flecks in the eyes; faint heat-shimmer around the hands when angry.' },
    abilities: { innate: 'Fire does not burn them, it hungers for them.', weaknesses: 'Their emotions kindle flames.' },
  });
  addImages(ashborn, [['ashborn', 'Reference', 'Ashborn heat-shimmer']]);

  // ---------- World ----------
  const emberhold = entry(P, 'cat-world', 'Emberhold', 'Capital city built around a dead volcano', ['city', 'capital', 'Act 1']);
  fill(emberhold, {
    overview: { overview: 'A walled capital terraced into the crater of a dormant volcano. The Ember Crown was forged in its heart.' },
    basics: { type: 'City', parent: 'Kingdom of Vael', size: 'Large', population: '80,000', ruler: 'Queen Morwenna', era: 'Year 412 After Sundering' },
    appearance: { look: 'Red-stone terraces spiraling down to a glowing caldera palace.', palette: 'Rust, soot-black, gold', lighting: 'Permanent orange glow from below', mood: ['Grand', 'Oppressive', 'Bustling'], smells: 'Sulfur, bread, hot iron' },
    environment: { terrain: 'Mountains', climate: 'Arid' },
    culture: { government: 'Absolute monarchy enforced by the Ashen Court', economy: 'Fire-forged steel and drake-trade' },
    story: { role: 'Where the story starts and ends.', dangers: 'Ash-tithe collectors; patrols of the Ashen Court' },
  });
  addImages(emberhold, [['emberhold-wide', 'Establishing shot', 'The city at dusk, crater glowing']]);
  const throne = s.createGroup(emberhold.id, 'Throne Hall');
  s.updateGroup(throne.id, { description: 'Black glass floor over the caldera; the throne sits above open fire.', usage: 'Scene 4' });
  addImages(emberhold, [['emberhold-throne', 'Interior', 'The throne over the fire']], throne.id);
  const market = s.createGroup(emberhold.id, 'Lower Market');
  s.updateGroup(market.id, { description: 'Crowded ring-market on the outer terrace.', usage: 'Daytime, Scene 1' });
  addImages(emberhold, [['emberhold-market', 'Day', 'Market stalls under ash-awnings']], market.id);

  const wood = entry(P, 'cat-world', 'Whisperwood', 'Ancient elven forest where trees remember', ['forest', 'Act 2']);
  fill(wood, {
    overview: { overview: 'A vast old-growth forest. The Sylvari live in its canopy; the trees whisper warnings.' },
    basics: { type: 'Wilderness', parent: 'Northern Vael', size: 'Vast' },
    appearance: { mood: ['Mysterious', 'Serene', 'Eerie'], lighting: 'Green twilight, even at noon', sounds: 'A constant murmur like distant speech' },
    environment: { terrain: 'Forest', climate: 'Temperate', fauna: 'Gloomstalkers, moon-moths' },
    story: { secrets: 'The Moon-Sylvari hold a shard of the Crown.' },
  });
  addImages(wood, [['whisperwood', 'Wide shot', 'The edge of the wood']]);

  const peaks = entry(P, 'cat-world', 'Cinder Peaks', 'Volcanic range, home of the Stonekin', ['mountains', 'Act 3']);
  fill(peaks, {
    basics: { type: 'Region', ruler: 'The Stonekin Moot' },
    appearance: { mood: ['Bleak', 'Grand'], landmarks: 'The Oath Wall, a cliff carved with ten thousand promises' },
    environment: { terrain: 'Mountains', climate: 'Cold' },
  });
  addImages(peaks, [['cinder-peaks', 'Wide shot', 'Smoke over the range']]);

  // ---------- Factions ----------
  const court = entry(P, 'cat-factions', 'The Ashen Court', 'Morwenna’s inquisitors and tax-collectors', ['villains']);
  fill(court, {
    basics: { type: 'Military', leader: 'Queen Morwenna', base: 'Emberhold', size: 'Large', influence: 'National', alignment: 'Villainous' },
    identity: { symbol: 'A crown inside a ring of ash, red on black', motto: '“All fire returns to the Crown.”', uniform: 'Soot-grey cloaks, masks of fired clay' },
    goals: { goals: 'Gather every Ashborn and burn them to fuel the Crown.', methods: 'The ash-tithe, informants, public burnings' },
    relations: { enemies: ['Order of the Quiet Flame'] },
  });
  addImages(court, [['ashen-court', 'Emblem', 'Court sigil']]);
  const order = entry(P, 'cat-factions', 'Order of the Quiet Flame', 'Monks who hide Ashborn children', ['allies', 'secret']);
  fill(order, {
    basics: { type: 'Religious order', leader: 'Brother Tamsin', base: 'Cinder Peaks', size: 'Small', alignment: 'Heroic' },
    identity: { motto: '“A small flame, kept, outlasts a fire.”' },
    goals: { goals: 'Protect the Ashborn and restore Ithra’s true crown.', secrets: 'They know Kael’s parentage.' },
    relations: { allies: ['Sylvari Elves', 'Stonekin Dwarves'], enemies: ['The Ashen Court'] },
  });
  addImages(order, [['quiet-flame', 'Emblem', 'A single candle in a hand']]);

  // ---------- Item & Magic & Lore ----------
  const crown = entry(P, 'cat-items', 'The Ember Crown', 'A crown forged from a goddess’s heart', ['artifact', 'macguffin']);
  fill(crown, {
    overview: { overview: 'Forged from the heart of Ithra. Whoever wears it commands every flame in the realm, at a terrible cost.' },
    basics: { type: 'Artifact', owner: 'Queen Morwenna', creator: 'Ithra (unwillingly)', rarity: 'One of a kind', location: 'Throne Hall, Emberhold' },
    appearance: { materials: ['Gold', 'Crystal'], condition: 'Ancient', markings: 'Seven flame-points, a heart-ruby that beats' },
    function: { powers: 'Commands all fire.', limits: 'It burns away the wearer’s memories, one by one.' },
    history: { owners: ['King Aldric', 'Queen Morwenna'] },
  });
  const intact = s.createGroup(crown.id, 'Intact');
  s.updateGroup(intact.id, { description: 'Whole and burning', usage: 'Acts 1-3' });
  addImages(crown, [['crown-intact', 'Front', 'The heart-ruby glowing']], intact.id);
  const shattered = s.createGroup(crown.id, 'Shattered');
  s.updateGroup(shattered.id, { description: 'Split into three shards', usage: 'After Scene 4' });
  addImages(crown, [['crown-shattered', 'Front', 'After the climax']], shattered.id);

  const weaving = entry(P, 'cat-magic', 'Emberweaving', 'Shaping fire with memory', ['magic system']);
  fill(weaving, {
    basics: { type: 'Magic system', source: 'Divine', element: ['Fire', 'Mind'], rarity: 'Rare' },
    rules: { how: 'The weaver burns a memory to shape a flame. Bigger flames, bigger memories.', cost: 'Lost memories never return.', limits: 'Only Ashborn can weave without the Crown.' },
    appearance: { visuals: 'Flames that briefly show images of the burned memory.' },
  });
  addImages(weaving, [['emberweaving', 'Concept art', 'A flame shaped like a remembered bird']]);

  const sundering = entry(P, 'cat-lore', 'The Sundering', 'The night a goddess was killed for her fire', ['history']);
  fill(sundering, {
    overview: { overview: '412 years ago, King Aldric tore the heart from the sleeping goddess Ithra and forged the Ember Crown.' },
    basics: { type: 'Event', era: 'Year 0', known_by: 'Widely rumored' },
    details: { key_figures: ['King Aldric', 'Ithra'], impact: 'Fire has been rationed and taxed ever since.' },
  });

  // ---------- Creature (project only) ----------
  const stalker = entry(P, 'cat-creatures', 'Gloomstalker', 'Shadow-cat of the Whisperwood', ['creature', 'Act 2']);
  fill(stalker, {
    basics: { type: 'Beast', size: 'Large', habitat: ['Forest'], danger: 'Deadly', intelligence: 'Animal', diet: 'Carnivore' },
    appearance: { look: 'A panther made of dusk, with eyes like green lanterns.' },
    behavior: { temperament: 'Predatory', social: 'Solitary', activity: 'Night' },
    abilities: { special: 'Invisible in shadow', weaknesses: 'Bright firelight' },
  });
  addImages(stalker, [['gloomstalker', 'Front', 'Eyes in the dark']]);

  // ---------- Characters ----------
  const kael = entry(P, 'cat-characters', 'Kael Ardent', 'Ashborn scout and lost heir to the Ember Crown', ['protagonist', 'Ashborn', 'Act 1'], 'Should Kael lose a memory of Lyra in Act 3? Big emotional beat.');
  fill(kael, {
    overview: { overview: 'A wiry outer-terrace scout who has hidden his ember-flecked eyes all his life. He is the last of King Aldric’s line and doesn’t know it.' },
    basics: { full_name: 'Kael Aldric Ardent', aliases: ['Cinder', 'the Scout'], age: '19', gender: 'Male', pronouns: 'he/him', species: 'Ashborn', role: 'Protagonist', occupation: 'Smuggler and scout', origin: 'Lower Market, Emberhold', status: 'Alive' },
    appearance: { impression: 'All elbows and nervous energy; never looks you in the eye.', height: 'Average', build: 'Lean', hair: 'Soot-black, chopped short with a knife', eyes: 'Brown, with hidden ember flecks', marks: 'Burn scar across the left palm', voice: 'Quick, quiet, a market accent' },
    personality: { summary: 'Guarded and funny, kind when he thinks nobody is looking.', traits: ['Curious', 'Reckless', 'Loyal', 'Witty'], temperament: 'Playful', alignment: 'Good-hearted', flaws: 'Lies by reflex, even when the truth would help.', fears: 'Being seen. Fire.', desires: 'To stop hiding.', humor: 'Sarcastic' },
    behavior: { speech: 'Short sentences, street slang, deflects with jokes.', catchphrases: ['“Run first, ask later.”'], social: 'Ambivert', decisions: 'Impulsive', conflict: 'Joking it off', stress: 'Gets very still and very funny.', angry: 'The air around him shimmers; he walks away before something burns.' },
    background: { backstory: 'Left as a baby with the Order of the Quiet Flame, then smuggled to a foster family in the Lower Market.', secrets: 'He is King Aldric’s great-great-grandson.' },
    abilities: { skills: ['Stealth', 'Lockpicking', 'Tracking'], powers: 'Untrained emberweaving', weaknesses: 'His feelings set things on fire.' },
    arc: { goal: 'Steal back the Crown and shatter it.', internal: 'Hiding vs. being seen', arc_type: 'Positive change', start: 'Hides his eyes and his heart.', end: 'Stands in the Throne Hall, eyes blazing, and chooses not to rule.' },
  });
  const food = s.addCustomField(kael.id, 'personality', 'Favorite food');
  s.setDetail(kael.id, 'personality', food.field_key, 'Burnt honey-cakes from the Lower Market');
  const prophecy = s.addSection(kael.id, 'The Prophecy');
  const line = s.addCustomField(kael.id, prophecy.id, 'Prophecy line');
  s.setDetail(kael.id, prophecy.id, line.field_key, '“The last ember will hold the crown and let it fall.”');
  const meaning = s.addCustomField(kael.id, prophecy.id, 'What the Order believes it means');
  s.setDetail(kael.id, prophecy.id, meaning.field_key, 'That an Ashborn heir will destroy the Crown rather than wear it.');
  outfit(kael, 'Scout Leathers', 'Patched brown leathers, soot-grey hood, wrapped hands to hide the scar', 'Everyday, Acts 1-2',
    [['kael-scout-front', 'Front', 'Hood up, ready to run'], ['kael-scout-side', 'Left side', 'Climbing gear on the back']]);
  outfit(kael, 'Coronation Regalia', 'Crimson and gold court robes, borrowed and far too big', 'Scene 4, the false coronation',
    [['kael-regalia-front', 'Front', 'Uncomfortable in silk'], ['kael-regalia-close', 'Close-up', 'Ember-flecked eyes finally showing']]);

  const lyra = entry(P, 'cat-characters', 'Lyra Venn', 'Moon-Sylvari mage who trades memories for fire', ['ally', 'mage']);
  fill(lyra, {
    overview: { overview: 'A 140-year-old elf who left the Whisperwood to study emberweaving and has already burned away her childhood.' },
    basics: { age: '140 (young for an elf)', gender: 'Female', pronouns: 'she/her', species: 'Sylvari Elves', role: 'Deuteragonist', occupation: 'Exiled scholar' },
    appearance: { height: 'Tall', build: 'Slender', hair: 'Silver, worn in a single braid', eyes: 'Pale silver' },
    personality: { traits: ['Proud', 'Curious', 'Honest'], temperament: 'Calm', flaws: 'Treats people like puzzles.', fears: 'Forgetting Kael.' },
    behavior: { speech: 'Precise and formal; uses Kael’s full name when annoyed.', decisions: 'Logical', conflict: 'Negotiating' },
    abilities: { skills: ['Magic', 'Languages'], powers: 'Emberweaving (she pays in memories)' },
  });
  outfit(lyra, 'Wayfarer Robes', 'Moss-green layered robes, silver clasps, satchel of notebooks', 'Travel',
    [['lyra-robes-front', 'Front', ''], ['lyra-robes-back', 'Back', 'Grove-sigil embroidered on the back']]);
  outfit(lyra, 'Moonlit Gown', 'Midnight-blue gown that glows faintly in the dark', 'Scene 4 disguise', [['lyra-gown-front', 'Front', 'Court disguise']]);

  const tamsin = entry(P, 'cat-characters', 'Brother Tamsin', 'Stonekin monk who carved Kael’s secret into stone', ['mentor', 'Order']);
  fill(tamsin, {
    basics: { age: '212', gender: 'Male', species: 'Stonekin Dwarves', role: 'Mentor', occupation: 'Abbot of the Quiet Flame' },
    appearance: { build: 'Broad', marks: 'Oath-beads braided into a white beard' },
    personality: { traits: ['Patient', 'Honest', 'Stubborn'], temperament: 'Stoic', humor: 'Dry' },
    behavior: { speech: 'Answers questions with questions.', stress: 'Starts carving something, anything.' },
  });
  addImages(tamsin, [['tamsin-front', 'Front', 'In monk’s robes'], ['tamsin-side', 'Right side', '']]);

  const morwenna = entry(P, 'cat-characters', 'Queen Morwenna', 'Crowned queen who has burned away her own mercy', ['antagonist', 'Ashen Court']);
  fill(morwenna, {
    overview: { overview: 'Has worn the Ember Crown for thirty years. It has eaten every memory of why she wanted it.' },
    basics: { age: '58', gender: 'Female', species: 'Humans', role: 'Antagonist', occupation: 'Queen of Vael', status: 'Alive' },
    appearance: { impression: 'Utterly still, like a statue someone set on fire.', marks: 'Crown burns at the temples' },
    personality: { traits: ['Ruthless', 'Proud'], temperament: 'Stoic', alignment: 'Villainous', desires: 'To feel something again.' },
    behavior: { speech: 'Slow, gentle, terrifying.', conflict: 'Confronting' },
    arc: { arc_type: 'Tragic' },
  });
  outfit(morwenna, 'Ashen Gown', 'Grey silk that sheds real ash as she walks', 'Always',
    [['morwenna-front', 'Front', ''], ['morwenna-close', 'Close-up', 'The burn-marks under the Crown']]);

  // Brother Tamsin becomes a global character (reusable in sequels)
  s.makeGlobal(tamsin.id, P);

  // ---------- Connections ----------
  s.addLink(kael.id, lyra.id, 'ally, slowly more');
  s.addLink(kael.id, tamsin.id, 'mentor, keeper of his secret');
  s.addLink(kael.id, morwenna.id, 'enemy, distant relative');
  s.addLink(kael.id, ashborn.id, 'his people');
  s.addLink(kael.id, crown.id, 'birthright');
  s.addLink(lyra.id, elves.id, 'her people');
  s.addLink(lyra.id, weaving.id, 'practitioner');
  s.addLink(tamsin.id, order.id, 'abbot');
  s.addLink(morwenna.id, court.id, 'ruler');
  s.addLink(morwenna.id, crown.id, 'wearer');
  s.addLink(crown.id, ithra.id, 'forged from her heart');
  s.addLink(sundering.id, ithra.id, 'victim');

  // ---------- Scenes (in story order) ----------
  const scene = (name, summary, data, links, shots) => {
    const e = entry(P, 'cat-scenes', name, summary, ['scene']);
    fill(e, data);
    for (const [to, role] of links) s.addLink(e.id, to.id, role);
    for (const [key, shotName, desc, framing, view] of shots) {
      const g = s.createGroup(e.id, shotName);
      s.updateGroup(g.id, { description: desc, usage: framing });
      addImages(e, [[key, view, desc]], g.id);
    }
    return e;
  };
  scene('Smoke over Emberhold', 'Kael’s eyes are seen during an ash-tithe raid', {
    overview: { overview: 'During a raid in the Lower Market, Kael’s ember-eyes flare and an Ashen Court inquisitor sees them.' },
    basics: { chapter: 'Act 1, Ch. 1', pov: 'Kael Ardent', location: 'Emberhold', time_of_day: 'Dusk', weather: 'Clear' },
    setting: { mood: ['Bustling', 'Tense'], lighting: 'Orange crater-glow and torch smoke' },
    beats: { opening: 'Kael fences stolen candles.', turning_point: 'A child is grabbed; Kael’s anger lights the awnings.', closing: 'He runs, and the inquisitor smiles.' },
    characters: { outfits: 'Kael: Scout Leathers' },
    purpose: { function: 'Inciting incident', shot: 'Establishing', pacing: 'Building' },
  }, [[kael, 'POV'], [emberhold, 'setting'], [court, 'raiders']], [['scene1', 'Opening wide', 'The market under ash-awnings', 'High angle, smoky', 'Establishing shot']]);

  scene('Into the Whisperwood', 'Kael meets Lyra while fleeing a gloomstalker', {
    basics: { chapter: 'Act 2, Ch. 6', pov: 'Kael Ardent', location: 'Whisperwood', time_of_day: 'Night', weather: 'Fog' },
    setting: { mood: ['Eerie', 'Mysterious'] },
    beats: { events: 'A gloomstalker hunts Kael; Lyra burns a memory to drive it off.' },
    dialogue: { key_lines: 'Lyra: “That cost me my mother’s face. You had better be worth it.”' },
    purpose: { function: 'Rising action', shot: 'Wide', pacing: 'Fast' },
  }, [[kael, 'POV'], [lyra, 'rescuer'], [stalker, 'threat'], [wood, 'setting']], [['scene2', 'The rescue', 'Green fire in the fog', 'Low angle, cold light', 'Wide shot']]);

  scene('The Monk’s Bargain', 'Tamsin reveals Kael’s bloodline', {
    basics: { chapter: 'Act 3, Ch. 11', pov: 'Kael Ardent', location: 'Cinder Peaks', time_of_day: 'Dawn' },
    beats: { turning_point: 'Tamsin shows Kael the carved oath naming his parents.' },
    characters: { emotions: 'Kael: betrayed, then resolved. Tamsin: ashamed.' },
    purpose: { function: 'Midpoint', foreshadowing: 'The prophecy line on the Oath Wall.', shot: 'Medium', pacing: 'Slow' },
  }, [[kael, 'POV'], [tamsin, 'revealer'], [peaks, 'setting'], [order, 'present']], [['scene3', 'At the Oath Wall', 'Candlelight on carved stone', 'Close, warm', 'Medium shot']]);

  scene('Crown of Ash', 'Kael takes the Crown and lets it fall', {
    basics: { chapter: 'Act 4, Ch. 20', pov: 'Kael Ardent', location: 'Emberhold', time_of_day: 'Midnight' },
    setting: { mood: ['Grand', 'Tense'], lighting: 'The caldera roaring beneath the glass floor' },
    beats: { events: 'Disguised at the false coronation, Kael and Lyra reach the throne. Morwenna offers him the Crown.', closing: 'Kael drops the Crown into the caldera; it shatters into three shards.' },
    characters: { outfits: 'Kael: Coronation Regalia. Lyra: Moonlit Gown.', conflict: 'Kael vs. Morwenna, and Kael vs. the Crown’s pull' },
    dialogue: { key_lines: 'Morwenna: “It will give you back everything they took.”\nKael: “It will take what’s left.”' },
    purpose: { function: 'Climax', changes: 'The Crown is broken; fire is free.', shot: 'Low angle', pacing: 'Frantic' },
  }, [[kael, 'POV'], [lyra, 'ally'], [morwenna, 'antagonist'], [crown, 'object of the climax'], [emberhold, 'Throne Hall']], [['scene4', 'The fall', 'The Crown falling into fire', 'Low angle, red light', 'Climax']]);

  writeStory(s, P);
  addSequel(s, P);
  lib.close();
  console.log('Demo story “The Ember Crown” created.');
}

app.whenReady().then(main).catch((err) => {
  console.error(err);
  process.exitCode = 1;
}).finally(() => app.quit());
