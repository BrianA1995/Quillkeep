// Structured profile templates per category kind. Each entry is broken into
// sections ("buckets") of fields so details are organized for the writer and
// can be queried precisely by AI later (e.g. just a character's personality).
//
// Field types:
//   text      single line
//   textarea  multi-line
//   select    dropdown (the UI also allows a custom value)
//   multi     several values picked from suggestions or typed (stored as JSON array)
//
// Keys are stored in the database: never rename a key, only add new ones.

const MOODS = ['Eerie', 'Cozy', 'Grand', 'Bleak', 'Bustling', 'Serene', 'Mysterious', 'Hostile', 'Romantic', 'Tense',
  'Melancholic', 'Hopeful', 'Chaotic', 'Sacred', 'Decayed', 'Whimsical', 'Oppressive', 'Peaceful'];

const overview = (placeholder) => ({
  key: 'overview',
  title: 'Overview',
  icon: '📖',
  hint: 'The big picture in your own words.',
  fields: [{ key: 'overview', label: 'Overview', type: 'textarea', rows: 4, placeholder }],
});

const TEMPLATES = {
  characters: {
    groups: {
      singular: 'Outfit',
      plural: 'Outfits',
      icon: '🧥',
      parts: require('./outfit.cjs').SLOTS, // an outfit is a set of pieces: top, bottom, shoes, makeup…
      descriptionLabel: 'Pieces, colors & materials',
      descriptionPlaceholder: 'e.g. Long navy greatcoat with brass buttons, grey scarf, worn leather boots',
      usageLabel: 'When / where they wear it',
      usagePlaceholder: 'e.g. Travelling, formal court events, Act 2 onward',
    },
    sections: [
      overview('Who is this character in a few sentences?'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'full_name', label: 'Full name', type: 'text' },
          { key: 'aliases', label: 'Nicknames / aliases', type: 'multi', options: [] },
          { key: 'age', label: 'Age', type: 'text', placeholder: 'e.g. 34, or "late twenties"' },
          { key: 'gender', label: 'Gender', type: 'select', options: ['Female', 'Male', 'Non-binary', 'Agender', 'Genderfluid', 'Unknown'] },
          { key: 'pronouns', label: 'Pronouns', type: 'select', options: ['she/her', 'he/him', 'they/them', 'she/they', 'he/they', 'it/its'] },
          { key: 'species', label: 'Species / race', type: 'ref', refCategory: 'cat-races', help: 'Pick from the races you created in the Races & Species category, or choose Custom… to type one.' },
          { key: 'role', label: 'Role in story', type: 'select', options: ['Protagonist', 'Antagonist', 'Deuteragonist', 'Supporting', 'Mentor', 'Love interest', 'Sidekick', 'Foil', 'Comic relief', 'Minor', 'Background'] },
          { key: 'occupation', label: 'Occupation', type: 'text' },
          { key: 'origin', label: 'Origin / hometown', type: 'text' },
          { key: 'status', label: 'Status', type: 'select', options: ['Alive', 'Deceased', 'Missing', 'Unknown', 'Undead', 'Imprisoned'] },
        ],
      },
      {
        key: 'appearance',
        title: 'Appearance',
        icon: '👁️',
        hint: 'Their natural look. Clothing goes in Outfits (in the image panel).',
        fields: [
          { key: 'impression', label: 'First impression', type: 'textarea', rows: 2, placeholder: 'What people notice first' },
          { key: 'height', label: 'Height', type: 'select', options: ['Very short', 'Short', 'Average', 'Tall', 'Very tall'] },
          { key: 'build', label: 'Build', type: 'select', options: ['Petite', 'Slender', 'Lean', 'Athletic', 'Average', 'Muscular', 'Stocky', 'Broad', 'Heavyset'] },
          { key: 'skin', label: 'Skin', type: 'text', placeholder: 'Tone, texture, freckles…' },
          { key: 'hair', label: 'Hair', type: 'text', placeholder: 'Color, length, style' },
          { key: 'eyes', label: 'Eyes', type: 'text', placeholder: 'Color, shape, look' },
          { key: 'face', label: 'Face', type: 'textarea', rows: 2, placeholder: 'Shape, features, facial hair' },
          { key: 'marks', label: 'Distinguishing marks', type: 'textarea', rows: 2, placeholder: 'Scars, tattoos, birthmarks, prosthetics' },
          { key: 'posture', label: 'Posture & movement', type: 'textarea', rows: 2 },
          { key: 'voice', label: 'Voice', type: 'text', placeholder: 'Pitch, accent, texture' },
          { key: 'expression', label: 'Typical expression', type: 'text' },
        ],
      },
      {
        key: 'personality',
        title: 'Personality',
        icon: '🧠',
        fields: [
          { key: 'summary', label: 'Personality in brief', type: 'textarea', rows: 2 },
          { key: 'traits', label: 'Core traits', type: 'multi', options: ['Brave', 'Curious', 'Loyal', 'Stubborn', 'Kind', 'Sarcastic', 'Ambitious', 'Cautious', 'Impulsive', 'Honest', 'Secretive', 'Optimistic', 'Cynical', 'Proud', 'Gentle', 'Ruthless', 'Witty', 'Anxious', 'Charming', 'Reckless', 'Patient', 'Jealous', 'Idealistic', 'Pragmatic'] },
          { key: 'temperament', label: 'Temperament', type: 'select', options: ['Calm', 'Cheerful', 'Fiery', 'Melancholic', 'Anxious', 'Stoic', 'Volatile', 'Playful', 'Brooding'] },
          { key: 'alignment', label: 'Moral compass', type: 'select', help: 'Roughly where they sit morally. Useful for keeping their choices consistent.', options: ['Heroic', 'Good-hearted', 'Neutral', 'Self-serving', 'Morally grey', 'Villainous', 'Chaotic'] },
          { key: 'strengths', label: 'Strengths', type: 'textarea', rows: 2 },
          { key: 'flaws', label: 'Flaws', type: 'textarea', rows: 2 },
          { key: 'fears', label: 'Fears', type: 'textarea', rows: 2 },
          { key: 'desires', label: 'Desires & motivations', type: 'textarea', rows: 2 },
          { key: 'values', label: 'Values & beliefs', type: 'textarea', rows: 2 },
          { key: 'quirks', label: 'Quirks & habits', type: 'textarea', rows: 2 },
          { key: 'likes', label: 'Likes', type: 'multi', options: [] },
          { key: 'dislikes', label: 'Dislikes', type: 'multi', options: [] },
          { key: 'humor', label: 'Sense of humor', type: 'select', options: ['None', 'Dry', 'Sarcastic', 'Goofy', 'Dark', 'Witty', 'Gentle', 'Crude'] },
        ],
      },
      {
        key: 'behavior',
        title: 'Behavior & Voice',
        icon: '💬',
        hint: 'How they act and talk. This helps the AI keep them in character.',
        fields: [
          { key: 'speech', label: 'Speech style', type: 'textarea', rows: 2, placeholder: 'Vocabulary, formality, rhythm, accent' },
          { key: 'catchphrases', label: 'Catchphrases / sayings', type: 'multi', options: [] },
          { key: 'social', label: 'Social style', type: 'select', options: ['Introvert', 'Extrovert', 'Ambivert', 'Loner', 'Life of the party'] },
          { key: 'decisions', label: 'Decision-making', type: 'select', options: ['Logical', 'Emotional', 'Impulsive', 'Cautious', 'Intuitive', 'Follows orders', 'Indecisive'] },
          { key: 'conflict', label: 'Handles conflict by', type: 'select', options: ['Confronting', 'Avoiding', 'Negotiating', 'Manipulating', 'Joking it off', 'Shutting down', 'Fighting'] },
          { key: 'stress', label: 'Under stress', type: 'textarea', rows: 2, help: 'How they act when things go wrong. The AI uses this to predict their reactions.' },
          { key: 'angry', label: 'When angry', type: 'textarea', rows: 2 },
          { key: 'happy', label: 'When happy', type: 'textarea', rows: 2 },
          { key: 'strangers', label: 'With strangers', type: 'textarea', rows: 2 },
          { key: 'loved_ones', label: 'With loved ones', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'background',
        title: 'Background',
        icon: '📜',
        fields: [
          { key: 'backstory', label: 'Backstory', type: 'textarea', rows: 4 },
          { key: 'family', label: 'Family', type: 'textarea', rows: 2 },
          { key: 'education', label: 'Education / training', type: 'textarea', rows: 2 },
          { key: 'key_events', label: 'Defining moments', type: 'textarea', rows: 3 },
          { key: 'secrets', label: 'Secrets', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'abilities',
        title: 'Skills & Abilities',
        icon: '⚔️',
        fields: [
          { key: 'skills', label: 'Skills', type: 'multi', options: ['Swordsmanship', 'Archery', 'Stealth', 'Medicine', 'Persuasion', 'Lockpicking', 'Magic', 'Engineering', 'Piloting', 'Hacking', 'Cooking', 'Tracking', 'Languages', 'Leadership'] },
          { key: 'powers', label: 'Powers / special abilities', type: 'textarea', rows: 2 },
          { key: 'weaknesses', label: 'Weaknesses / limits', type: 'textarea', rows: 2 },
          { key: 'gear', label: 'Signature gear', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'arc',
        title: 'Story Arc',
        icon: '🧭',
        fields: [
          { key: 'goal', label: 'Goal in the story', type: 'textarea', rows: 2 },
          { key: 'internal', label: 'Internal conflict', type: 'textarea', rows: 2 },
          { key: 'external', label: 'External conflict', type: 'textarea', rows: 2 },
          { key: 'arc_type', label: 'Arc type', type: 'select', help: 'How the character changes over the story: for the better, for the worse, or staying true to themselves (flat).', options: ['Positive change', 'Negative change', 'Flat (steadfast)', 'Redemption', 'Corruption', 'Coming of age', 'Disillusionment', 'Tragic'] },
          { key: 'start', label: 'Where they start', type: 'textarea', rows: 2 },
          { key: 'end', label: 'Where they end', type: 'textarea', rows: 2 },
        ],
      },
    ],
  },

  world: {
    groups: {
      singular: 'Area',
      plural: 'Areas & Views',
      icon: '🗺️',
      descriptionLabel: 'What this area looks like',
      descriptionPlaceholder: 'e.g. The throne room: black marble, cracked stained glass, a single shaft of light',
      usageLabel: 'Notes (time of day, season, events)',
      usagePlaceholder: 'e.g. At night during the festival',
    },
    sections: [
      overview('What is this place, and why does it matter?'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'type', label: 'Type of place', type: 'select', options: ['Realm / plane', 'Planet', 'Continent', 'Country / kingdom', 'Region', 'City', 'Town', 'Village', 'District', 'Building', 'Room', 'Landmark', 'Wilderness', 'Dungeon / ruin', 'Ship / vehicle'] },
          { key: 'parent', label: 'Located in', type: 'text', placeholder: 'e.g. Northern Reach, Kingdom of Vael' },
          { key: 'size', label: 'Size', type: 'select', options: ['Tiny', 'Small', 'Medium', 'Large', 'Vast'] },
          { key: 'population', label: 'Population', type: 'text' },
          { key: 'ruler', label: 'Ruled / owned by', type: 'text' },
          { key: 'era', label: 'Era / time period', type: 'text' },
        ],
      },
      {
        key: 'appearance',
        title: 'Look & Atmosphere',
        icon: '👁️',
        fields: [
          { key: 'look', label: 'What it looks like', type: 'textarea', rows: 3 },
          { key: 'architecture', label: 'Architecture / style', type: 'textarea', rows: 2 },
          { key: 'palette', label: 'Colors & palette', type: 'text' },
          { key: 'lighting', label: 'Lighting', type: 'text' },
          { key: 'mood', label: 'Mood', type: 'multi', options: MOODS },
          { key: 'sounds', label: 'Sounds', type: 'text' },
          { key: 'smells', label: 'Smells', type: 'text' },
          { key: 'landmarks', label: 'Notable landmarks', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'environment',
        title: 'Geography & Environment',
        icon: '🌿',
        fields: [
          { key: 'terrain', label: 'Terrain', type: 'select', options: ['Plains', 'Forest', 'Jungle', 'Mountains', 'Hills', 'Desert', 'Tundra', 'Swamp', 'Coast', 'Island', 'Underground', 'Urban', 'Floating', 'Underwater', 'Space'] },
          { key: 'climate', label: 'Climate', type: 'select', options: ['Tropical', 'Arid', 'Temperate', 'Cold', 'Arctic', 'Rainy', 'Stormy', 'Magical / unnatural'] },
          { key: 'flora', label: 'Plants', type: 'textarea', rows: 2 },
          { key: 'fauna', label: 'Creatures', type: 'textarea', rows: 2 },
          { key: 'resources', label: 'Resources', type: 'text' },
        ],
      },
      {
        key: 'culture',
        title: 'Culture & Society',
        icon: '🏛️',
        fields: [
          { key: 'inhabitants', label: 'Who lives here', type: 'textarea', rows: 2 },
          { key: 'languages', label: 'Languages', type: 'multi', options: [] },
          { key: 'customs', label: 'Customs & traditions', type: 'textarea', rows: 2 },
          { key: 'religion', label: 'Religion & beliefs', type: 'textarea', rows: 2 },
          { key: 'government', label: 'Government & law', type: 'textarea', rows: 2 },
          { key: 'economy', label: 'Economy & trade', type: 'textarea', rows: 2 },
          { key: 'factions', label: 'Factions', type: 'multi', options: [] },
        ],
      },
      {
        key: 'history',
        title: 'History',
        icon: '📜',
        fields: [
          { key: 'founding', label: 'Origins', type: 'textarea', rows: 2 },
          { key: 'events', label: 'Key events', type: 'textarea', rows: 3 },
          { key: 'legends', label: 'Legends & myths', type: 'textarea', rows: 2 },
          { key: 'current', label: 'Current situation', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'story',
        title: 'Story Use',
        icon: '🧭',
        fields: [
          { key: 'role', label: 'Role in the story', type: 'textarea', rows: 2 },
          { key: 'dangers', label: 'Dangers & threats', type: 'textarea', rows: 2 },
          { key: 'secrets', label: 'Secrets', type: 'textarea', rows: 2 },
          { key: 'rules', label: 'Special rules (magic, laws of nature)', type: 'textarea', rows: 2 },
        ],
      },
    ],
  },

  scenes: {
    groups: {
      singular: 'Shot',
      plural: 'Shots & Panels',
      icon: '🎞️',
      descriptionLabel: 'What this shot shows',
      descriptionPlaceholder: 'e.g. Close-up on Mira as the lantern flickers out',
      usageLabel: 'Framing / camera notes',
      usagePlaceholder: 'e.g. Low angle, wide lens, cold blue light',
    },
    sections: [
      overview('What happens in this scene?'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'chapter', label: 'Chapter / act', type: 'text' },
          { key: 'pov', label: 'Point-of-view character', type: 'text' },
          { key: 'location', label: 'Location', type: 'ref', refCategory: 'cat-world', help: 'Pick a place from World & Locations. Also link it under “In this scene” to connect them.' },
          { key: 'time_of_day', label: 'Time of day', type: 'select', options: ['Dawn', 'Morning', 'Noon', 'Afternoon', 'Dusk', 'Evening', 'Night', 'Midnight'] },
          { key: 'story_time', label: 'When in the story', type: 'text', placeholder: 'e.g. Day 3, Winter of 1204' },
          { key: 'weather', label: 'Weather', type: 'select', options: ['Clear', 'Cloudy', 'Rain', 'Storm', 'Snow', 'Fog', 'Wind', 'Heat wave', 'Indoors'] },
          { key: 'duration', label: 'Duration', type: 'text' },
        ],
      },
      {
        key: 'setting',
        title: 'Setting & Atmosphere',
        icon: '👁️',
        fields: [
          { key: 'description', label: 'What the setting looks like', type: 'textarea', rows: 3 },
          { key: 'mood', label: 'Mood', type: 'multi', options: MOODS },
          { key: 'lighting', label: 'Lighting', type: 'text' },
          { key: 'senses', label: 'Sounds, smells & textures', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'beats',
        title: 'Story Beats',
        icon: '🥁',
        fields: [
          { key: 'opening', label: 'Opening beat', type: 'textarea', rows: 2 },
          { key: 'events', label: 'Key events', type: 'textarea', rows: 4 },
          { key: 'turning_point', label: 'Turning point', type: 'textarea', rows: 2 },
          { key: 'closing', label: 'Closing beat / hook', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'characters',
        title: 'Characters in the Scene',
        icon: '🧑',
        hint: 'Link the characters under “In this scene” below. Describe what they are doing here.',
        fields: [
          { key: 'goals', label: 'What each character wants here', type: 'textarea', rows: 3 },
          { key: 'conflict', label: 'Conflict', type: 'textarea', rows: 2 },
          { key: 'emotions', label: 'Emotional states', type: 'textarea', rows: 2 },
          { key: 'outfits', label: 'Outfits worn', type: 'textarea', rows: 2, placeholder: 'e.g. Mira: Travel Clothes' },
        ],
      },
      {
        key: 'dialogue',
        title: 'Dialogue',
        icon: '💬',
        fields: [
          { key: 'key_lines', label: 'Key lines', type: 'textarea', rows: 3 },
          { key: 'subtext', label: 'Subtext', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'purpose',
        title: 'Purpose & Presentation',
        icon: '🎯',
        fields: [
          { key: 'function', label: 'Story function', type: 'select', help: 'The job this scene does in the plot structure.', options: ['Setup', 'Inciting incident', 'Rising action', 'Midpoint', 'Climax', 'Falling action', 'Resolution', 'Character moment', 'Worldbuilding', 'Transition', 'Flashback'] },
          { key: 'changes', label: 'What changes by the end', type: 'textarea', rows: 2 },
          { key: 'foreshadowing', label: 'Foreshadowing / clues', type: 'textarea', rows: 2 },
          { key: 'shot', label: 'Main shot type', type: 'select', options: ['Establishing', 'Wide', 'Medium', 'Close-up', 'Extreme close-up', 'Over-the-shoulder', 'POV', 'Aerial', 'Low angle', 'High angle'] },
          { key: 'pacing', label: 'Pacing', type: 'select', options: ['Slow', 'Steady', 'Fast', 'Frantic', 'Building'] },
        ],
      },
    ],
  },

  items: {
    groups: {
      singular: 'Variant',
      plural: 'Variants & States',
      icon: '🔁',
      descriptionLabel: 'How this version looks',
      descriptionPlaceholder: 'e.g. Broken: blade snapped halfway, runes dark',
      usageLabel: 'When it looks like this',
      usagePlaceholder: 'e.g. After the battle in chapter 12',
    },
    sections: [
      overview('What is this item and why does it matter?'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'type', label: 'Type', type: 'select', options: ['Weapon', 'Armor', 'Tool', 'Artifact', 'Jewelry', 'Clothing', 'Document / book', 'Key', 'Vehicle', 'Consumable', 'Technology', 'Relic', 'Treasure'] },
          { key: 'owner', label: 'Current owner', type: 'text' },
          { key: 'creator', label: 'Made by', type: 'text' },
          { key: 'rarity', label: 'Rarity', type: 'select', options: ['Common', 'Uncommon', 'Rare', 'Legendary', 'One of a kind'] },
          { key: 'value', label: 'Value', type: 'text' },
          { key: 'location', label: 'Where it is now', type: 'text' },
        ],
      },
      {
        key: 'appearance',
        title: 'Appearance',
        icon: '👁️',
        fields: [
          { key: 'look', label: 'What it looks like', type: 'textarea', rows: 3 },
          { key: 'size', label: 'Size', type: 'select', options: ['Tiny', 'Pocket-sized', 'Hand-held', 'Large', 'Huge'] },
          { key: 'materials', label: 'Materials', type: 'multi', options: ['Steel', 'Iron', 'Gold', 'Silver', 'Wood', 'Leather', 'Bone', 'Glass', 'Crystal', 'Stone', 'Cloth', 'Paper'] },
          { key: 'colors', label: 'Colors', type: 'text' },
          { key: 'condition', label: 'Condition', type: 'select', options: ['Pristine', 'Well kept', 'Worn', 'Damaged', 'Ancient', 'Broken'] },
          { key: 'markings', label: 'Markings & engravings', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'function',
        title: 'Function & Powers',
        icon: '✨',
        fields: [
          { key: 'purpose', label: 'What it does', type: 'textarea', rows: 2 },
          { key: 'how', label: 'How it works', type: 'textarea', rows: 2 },
          { key: 'powers', label: 'Special properties', type: 'textarea', rows: 2 },
          { key: 'limits', label: 'Limits & costs', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'history',
        title: 'History & Lore',
        icon: '📜',
        fields: [
          { key: 'history', label: 'History', type: 'textarea', rows: 3 },
          { key: 'owners', label: 'Past owners', type: 'multi', options: [] },
          { key: 'legends', label: 'Legends', type: 'textarea', rows: 2 },
        ],
      },
    ],
  },

  lore: {
    groups: null,
    sections: [
      overview('Explain this piece of lore.'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'type', label: 'Type', type: 'select', options: ['History', 'Religion', 'Magic system', 'Technology', 'Organization / faction', 'Language', 'Custom / tradition', 'Prophecy', 'Event', 'Species', 'Law'] },
          { key: 'era', label: 'Era', type: 'text' },
          { key: 'known_by', label: 'Who knows about it', type: 'select', options: ['Common knowledge', 'Widely rumored', 'Scholars only', 'A secret few', 'Forgotten'] },
        ],
      },
      {
        key: 'details',
        title: 'Details',
        icon: '🔍',
        fields: [
          { key: 'rules', label: 'Rules / how it works', type: 'textarea', rows: 3 },
          { key: 'key_figures', label: 'Key figures', type: 'multi', options: [] },
          { key: 'impact', label: 'Impact on the world', type: 'textarea', rows: 2 },
          { key: 'contradictions', label: 'Mysteries & contradictions', type: 'textarea', rows: 2 },
        ],
      },
    ],
  },

  races: {
    groups: {
      singular: 'Variant',
      plural: 'Subraces & Variants',
      icon: '🧬',
      descriptionLabel: 'How this variant differs',
      descriptionPlaceholder: 'e.g. Mountain clans: paler skin, broader build, braided beards',
      usageLabel: 'Where they are found',
    },
    sections: [
      overview('Who are these people? What defines them?'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'kind', label: 'Kind', type: 'select', options: ['Humanoid', 'Human variant', 'Elf-like', 'Dwarf-like', 'Beastfolk', 'Alien', 'Synthetic / android', 'Spirit / fey', 'Undead', 'Hybrid'] },
          { key: 'homeland', label: 'Homeland', type: 'ref', refCategory: 'cat-world' },
          { key: 'population', label: 'Population', type: 'select', options: ['Nearly extinct', 'Rare', 'Uncommon', 'Common', 'Dominant'] },
          { key: 'lifespan', label: 'Lifespan', type: 'text', placeholder: 'e.g. 300 years' },
          { key: 'maturity', label: 'Age of adulthood', type: 'text' },
          { key: 'languages', label: 'Languages', type: 'multi', options: [] },
        ],
      },
      {
        key: 'appearance',
        title: 'Physical Traits',
        icon: '👁️',
        hint: 'What is typical for this race. Characters can still differ.',
        fields: [
          { key: 'look', label: 'Typical appearance', type: 'textarea', rows: 3 },
          { key: 'height', label: 'Average height', type: 'select', options: ['Tiny', 'Short', 'Human-sized', 'Tall', 'Giant'] },
          { key: 'build', label: 'Typical build', type: 'select', options: ['Slight', 'Lean', 'Average', 'Sturdy', 'Massive'] },
          { key: 'skin', label: 'Skin / scales / fur', type: 'text' },
          { key: 'hair', label: 'Hair', type: 'text' },
          { key: 'eyes', label: 'Eyes', type: 'text' },
          { key: 'features', label: 'Distinctive features', type: 'textarea', rows: 2, placeholder: 'Pointed ears, horns, tails, markings…' },
        ],
      },
      {
        key: 'nature',
        title: 'Nature & Temperament',
        icon: '🧠',
        fields: [
          { key: 'traits', label: 'Common traits', type: 'multi', options: ['Proud', 'Peaceful', 'Warlike', 'Curious', 'Secretive', 'Honorable', 'Cunning', 'Spiritual', 'Industrious', 'Nomadic', 'Isolationist', 'Joyful'] },
          { key: 'outlook', label: 'Outlook on life', type: 'textarea', rows: 2 },
          { key: 'stereotypes', label: 'How others see them', type: 'textarea', rows: 2, help: 'Stereotypes and reputation. Can differ from the truth.' },
        ],
      },
      {
        key: 'abilities',
        title: 'Abilities & Weaknesses',
        icon: '⚔️',
        fields: [
          { key: 'innate', label: 'Innate abilities', type: 'textarea', rows: 2 },
          { key: 'senses', label: 'Senses', type: 'text', placeholder: 'e.g. Darkvision, keen smell' },
          { key: 'weaknesses', label: 'Weaknesses', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'culture',
        title: 'Culture & Society',
        icon: '🏛️',
        fields: [
          { key: 'society', label: 'Society & government', type: 'textarea', rows: 2 },
          { key: 'customs', label: 'Customs & traditions', type: 'textarea', rows: 2 },
          { key: 'religion', label: 'Religion & beliefs', type: 'textarea', rows: 2 },
          { key: 'naming', label: 'Naming conventions', type: 'textarea', rows: 2, placeholder: 'e.g. Clan name first, three syllables' },
          { key: 'clothing', label: 'Typical clothing', type: 'textarea', rows: 2 },
          { key: 'relations', label: 'Relations with other races', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'history',
        title: 'History',
        icon: '📜',
        fields: [
          { key: 'origin', label: 'Origin', type: 'textarea', rows: 2 },
          { key: 'events', label: 'Key events', type: 'textarea', rows: 2 },
        ],
      },
    ],
  },

  creatures: {
    groups: {
      singular: 'Variant',
      plural: 'Variants & Life Stages',
      icon: '🥚',
      descriptionLabel: 'How this form looks',
      descriptionPlaceholder: 'e.g. Hatchling: soft grey scales, oversized eyes',
      usageLabel: 'When / where',
    },
    sections: [
      overview('What is this creature?'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'type', label: 'Type', type: 'select', options: ['Beast', 'Monster', 'Dragon', 'Undead', 'Spirit', 'Demon', 'Construct', 'Plant', 'Insect / swarm', 'Aquatic', 'Alien', 'Mythical', 'Pet / companion', 'Mount'] },
          { key: 'size', label: 'Size', type: 'select', options: ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Colossal'] },
          { key: 'habitat', label: 'Habitat', type: 'multi', options: ['Forest', 'Mountains', 'Desert', 'Ocean', 'Rivers & lakes', 'Swamp', 'Caves', 'Tundra', 'Skies', 'Cities', 'Ruins', 'Space', 'Other planes'] },
          { key: 'danger', label: 'Danger level', type: 'select', options: ['Harmless', 'Low', 'Moderate', 'Dangerous', 'Deadly', 'Catastrophic'] },
          { key: 'intelligence', label: 'Intelligence', type: 'select', options: ['Mindless', 'Animal', 'Clever', 'Sapient', 'Genius'] },
          { key: 'rarity', label: 'Rarity', type: 'select', options: ['Common', 'Uncommon', 'Rare', 'Legendary', 'Unique'] },
          { key: 'diet', label: 'Diet', type: 'select', options: ['Herbivore', 'Carnivore', 'Omnivore', 'Scavenger', 'Feeds on magic', 'Feeds on emotions', 'Does not eat'] },
        ],
      },
      {
        key: 'appearance',
        title: 'Appearance',
        icon: '👁️',
        fields: [
          { key: 'look', label: 'What it looks like', type: 'textarea', rows: 3 },
          { key: 'covering', label: 'Skin / scales / fur', type: 'text' },
          { key: 'colors', label: 'Colors', type: 'text' },
          { key: 'features', label: 'Distinctive features', type: 'textarea', rows: 2, placeholder: 'Horns, wings, extra eyes, glow…' },
          { key: 'sounds', label: 'Sounds it makes', type: 'text' },
        ],
      },
      {
        key: 'behavior',
        title: 'Behavior',
        icon: '🐾',
        fields: [
          { key: 'temperament', label: 'Temperament', type: 'select', options: ['Docile', 'Shy', 'Curious', 'Territorial', 'Aggressive', 'Predatory', 'Playful', 'Unpredictable'] },
          { key: 'social', label: 'Social structure', type: 'select', options: ['Solitary', 'Pairs', 'Family groups', 'Pack', 'Herd', 'Hive / colony', 'Swarm'] },
          { key: 'activity', label: 'Active during', type: 'select', options: ['Day', 'Night', 'Dawn & dusk', 'Any time', 'Hibernates'] },
          { key: 'hunting', label: 'Hunting / feeding behavior', type: 'textarea', rows: 2 },
          { key: 'humans', label: 'Reaction to people', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'abilities',
        title: 'Abilities & Weaknesses',
        icon: '⚔️',
        fields: [
          { key: 'attacks', label: 'Attacks', type: 'textarea', rows: 2 },
          { key: 'defenses', label: 'Defenses', type: 'textarea', rows: 2 },
          { key: 'special', label: 'Special abilities', type: 'textarea', rows: 2 },
          { key: 'weaknesses', label: 'Weaknesses', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'ecology',
        title: 'Ecology & Lore',
        icon: '🌿',
        fields: [
          { key: 'lifecycle', label: 'Life cycle', type: 'textarea', rows: 2 },
          { key: 'uses', label: 'Uses (hide, meat, taming…)', type: 'textarea', rows: 2 },
          { key: 'legends', label: 'Legends & superstitions', type: 'textarea', rows: 2 },
        ],
      },
    ],
  },

  factions: {
    groups: { singular: 'Emblem', plural: 'Emblems & Uniforms', icon: '🏴', descriptionLabel: 'Description', usageLabel: 'When it is used' },
    sections: [
      overview('Who are they and what do they want?'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'type', label: 'Type', type: 'select', options: ['Kingdom / nation', 'Guild', 'Religious order', 'Military', 'Corporation', 'Criminal group', 'Rebellion', 'Secret society', 'Noble house', 'Tribe / clan', 'Political party', 'Academy'] },
          { key: 'leader', label: 'Leader', type: 'text' },
          { key: 'base', label: 'Headquarters', type: 'ref', refCategory: 'cat-world' },
          { key: 'size', label: 'Size', type: 'select', options: ['Handful', 'Small', 'Medium', 'Large', 'Vast'] },
          { key: 'influence', label: 'Influence', type: 'select', options: ['Local', 'Regional', 'National', 'Global', 'Interplanetary'] },
          { key: 'alignment', label: 'Standing', type: 'select', options: ['Heroic', 'Lawful', 'Neutral', 'Shady', 'Villainous'] },
        ],
      },
      {
        key: 'identity',
        title: 'Identity',
        icon: '🎨',
        fields: [
          { key: 'symbol', label: 'Symbol & colors', type: 'textarea', rows: 2 },
          { key: 'motto', label: 'Motto', type: 'text' },
          { key: 'uniform', label: 'Uniform / look', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'goals',
        title: 'Goals & Methods',
        icon: '🎯',
        fields: [
          { key: 'goals', label: 'Goals', type: 'textarea', rows: 2 },
          { key: 'methods', label: 'Methods', type: 'textarea', rows: 2 },
          { key: 'resources', label: 'Resources', type: 'textarea', rows: 2 },
          { key: 'secrets', label: 'Secrets', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'relations',
        title: 'Structure & Relations',
        icon: '🤝',
        fields: [
          { key: 'ranks', label: 'Ranks & hierarchy', type: 'textarea', rows: 2 },
          { key: 'allies', label: 'Allies', type: 'multi', options: [] },
          { key: 'enemies', label: 'Enemies', type: 'multi', options: [] },
          { key: 'history', label: 'History', type: 'textarea', rows: 2 },
        ],
      },
    ],
  },

  magic: {
    groups: { singular: 'Effect', plural: 'Visual Effects', icon: '✨', descriptionLabel: 'What it looks like', usageLabel: 'When it appears' },
    sections: [
      overview('What is this power or spell?'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'type', label: 'Type', type: 'select', options: ['Magic system', 'School of magic', 'Spell', 'Power / ability', 'Curse', 'Blessing', 'Ritual', 'Enchantment'] },
          { key: 'source', label: 'Source of power', type: 'select', options: ['Innate', 'Learned', 'Divine', 'Elemental', 'Blood', 'Nature', 'Artifact', 'Pact / bargain', 'Technology', 'Unknown'] },
          { key: 'element', label: 'Element / domain', type: 'multi', options: ['Fire', 'Water', 'Earth', 'Air', 'Light', 'Shadow', 'Life', 'Death', 'Mind', 'Time', 'Space', 'Lightning', 'Ice'] },
          { key: 'rarity', label: 'How rare', type: 'select', options: ['Common', 'Uncommon', 'Rare', 'Legendary', 'Forbidden'] },
        ],
      },
      {
        key: 'rules',
        title: 'Rules & Costs',
        icon: '⚖️',
        hint: 'Clear limits make magic feel real.',
        fields: [
          { key: 'how', label: 'How it works', type: 'textarea', rows: 3 },
          { key: 'cost', label: 'Cost / price', type: 'textarea', rows: 2 },
          { key: 'limits', label: 'Limits', type: 'textarea', rows: 2 },
          { key: 'learning', label: 'How it is learned', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'appearance',
        title: 'Look & Feel',
        icon: '👁️',
        fields: [
          { key: 'visuals', label: 'What it looks like', type: 'textarea', rows: 2 },
          { key: 'sensations', label: 'Sounds & sensations', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'world',
        title: 'In the World',
        icon: '🌍',
        fields: [
          { key: 'users', label: 'Known users', type: 'multi', options: [] },
          { key: 'perception', label: 'How society views it', type: 'textarea', rows: 2 },
          { key: 'history', label: 'History', type: 'textarea', rows: 2 },
        ],
      },
    ],
  },

  technology: {
    groups: { singular: 'Model', plural: 'Models & Versions', icon: '🔧', descriptionLabel: 'What is different', usageLabel: 'Notes' },
    sections: [
      overview('What is this technology?'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'type', label: 'Type', type: 'select', options: ['Weapon', 'Tool', 'Medical', 'Computer / AI', 'Cybernetic implant', 'Communication', 'Energy', 'Transport', 'Armor', 'Robot / drone', 'Infrastructure', 'Biotech'] },
          { key: 'maker', label: 'Made by', type: 'text' },
          { key: 'tech_level', label: 'Tech level', type: 'select', options: ['Primitive', 'Industrial', 'Modern', 'Near future', 'Advanced', 'Far future', 'Alien / incomprehensible'] },
          { key: 'availability', label: 'Availability', type: 'select', options: ['Everywhere', 'Common', 'Restricted', 'Military only', 'Prototype', 'One of a kind'] },
        ],
      },
      {
        key: 'appearance',
        title: 'Appearance',
        icon: '👁️',
        fields: [
          { key: 'look', label: 'What it looks like', type: 'textarea', rows: 2 },
          { key: 'size', label: 'Size', type: 'select', options: ['Microscopic', 'Handheld', 'Wearable', 'Furniture-sized', 'Vehicle-sized', 'Building-sized', 'City-sized'] },
          { key: 'interface', label: 'Interface & sounds', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'function',
        title: 'Function',
        icon: '⚙️',
        fields: [
          { key: 'purpose', label: 'What it does', type: 'textarea', rows: 2 },
          { key: 'how', label: 'How it works', type: 'textarea', rows: 2 },
          { key: 'power', label: 'Power source', type: 'text' },
          { key: 'limits', label: 'Limits & risks', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'impact',
        title: 'Impact',
        icon: '🌍',
        fields: [
          { key: 'society', label: 'Effect on society', type: 'textarea', rows: 2 },
          { key: 'history', label: 'History', type: 'textarea', rows: 2 },
        ],
      },
    ],
  },

  vehicles: {
    groups: { singular: 'View', plural: 'Views & Interiors', icon: '🚪', descriptionLabel: 'What this view shows', usageLabel: 'Notes' },
    sections: [
      overview('What is this vehicle?'),
      {
        key: 'basics',
        title: 'Basics',
        icon: '🪪',
        fields: [
          { key: 'type', label: 'Type', type: 'select', options: ['Car', 'Truck', 'Motorcycle', 'Train', 'Boat', 'Sailing ship', 'Submarine', 'Airship', 'Aircraft', 'Starfighter', 'Starship', 'Mech', 'Carriage / wagon', 'Mount-drawn'] },
          { key: 'owner', label: 'Owner / pilot', type: 'text' },
          { key: 'maker', label: 'Make / model', type: 'text' },
          { key: 'crew', label: 'Crew & passengers', type: 'text' },
          { key: 'condition', label: 'Condition', type: 'select', options: ['Brand new', 'Well kept', 'Worn', 'Patched up', 'Damaged', 'Wreck'] },
        ],
      },
      {
        key: 'appearance',
        title: 'Appearance',
        icon: '👁️',
        fields: [
          { key: 'exterior', label: 'Exterior', type: 'textarea', rows: 2 },
          { key: 'interior', label: 'Interior', type: 'textarea', rows: 2 },
          { key: 'colors', label: 'Colors & markings', type: 'text' },
          { key: 'size', label: 'Size', type: 'select', options: ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Colossal'] },
        ],
      },
      {
        key: 'performance',
        title: 'Performance',
        icon: '🚀',
        fields: [
          { key: 'speed', label: 'Speed', type: 'select', options: ['Slow', 'Average', 'Fast', 'Very fast', 'Faster than light'] },
          { key: 'propulsion', label: 'Propulsion', type: 'text' },
          { key: 'weapons', label: 'Weapons & defenses', type: 'textarea', rows: 2 },
          { key: 'quirks', label: 'Quirks', type: 'textarea', rows: 2 },
        ],
      },
      {
        key: 'history',
        title: 'History',
        icon: '📜',
        fields: [{ key: 'history', label: 'History', type: 'textarea', rows: 3 }],
      },
    ],
  },

  custom: {
    groups: { singular: 'Image set', plural: 'Image sets', icon: '🗂️', descriptionLabel: 'Description', usageLabel: 'Notes' },
    sections: [
      overview('Describe it.'),
      {
        key: 'appearance',
        title: 'Appearance',
        icon: '👁️',
        fields: [{ key: 'look', label: 'What it looks like', type: 'textarea', rows: 3 }],
      },
      {
        key: 'details',
        title: 'Details',
        icon: '🔍',
        fields: [
          { key: 'purpose', label: 'Role in the story', type: 'textarea', rows: 2 },
          { key: 'history', label: 'History', type: 'textarea', rows: 2 },
        ],
      },
    ],
  },
};

function templateFor(kind) {
  return TEMPLATES[kind] || TEMPLATES.custom;
}

// Built-in categories (ids are stored in the database; never change them).
const BUILTIN_CATEGORIES = [
  { id: 'cat-characters', name: 'Characters', icon: '🧑', kind: 'characters' },
  { id: 'cat-races', name: 'Races & Species', icon: '🧝', kind: 'races' },
  { id: 'cat-creatures', name: 'Creatures', icon: '🐉', kind: 'creatures' },
  { id: 'cat-world', name: 'World & Locations', icon: '🏰', kind: 'world' },
  { id: 'cat-factions', name: 'Factions & Organizations', icon: '🏴', kind: 'factions' },
  { id: 'cat-items', name: 'Items & Props', icon: '🗝️', kind: 'items' },
  { id: 'cat-magic', name: 'Magic & Powers', icon: '🔮', kind: 'magic' },
  { id: 'cat-technology', name: 'Technology', icon: '🔧', kind: 'technology' },
  { id: 'cat-vehicles', name: 'Vehicles & Ships', icon: '🚀', kind: 'vehicles' },
  { id: 'cat-scenes', name: 'Scenes', icon: '🎬', kind: 'scenes' },
  { id: 'cat-lore', name: 'Lore & Notes', icon: '📜', kind: 'lore' },
];

// Which built-in categories each genre starts with (others are hidden, not deleted).
const PRESETS = [
  {
    key: 'fantasy',
    label: 'Fantasy',
    categories: ['cat-characters', 'cat-races', 'cat-creatures', 'cat-world', 'cat-factions', 'cat-items', 'cat-magic', 'cat-scenes', 'cat-lore'],
  },
  {
    key: 'scifi',
    label: 'Sci-Fi',
    categories: ['cat-characters', 'cat-races', 'cat-creatures', 'cat-world', 'cat-factions', 'cat-items', 'cat-technology', 'cat-vehicles', 'cat-scenes', 'cat-lore'],
  },
  {
    key: 'modern',
    label: 'Modern / Realistic',
    categories: ['cat-characters', 'cat-world', 'cat-factions', 'cat-items', 'cat-vehicles', 'cat-scenes', 'cat-lore'],
  },
  { key: 'all', label: 'Everything', categories: BUILTIN_CATEGORIES.map((c) => c.id) },
];

// ---------- Custom category templates (made with the category builder) ----------
const FIELD_TYPES = ['text', 'textarea', 'select', 'multi', 'ref'];
const KEY_RE = /^[a-z0-9_]{1,60}$/;
const rand = () => Math.random().toString(36).slice(2, 6);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'item';

function toOptions(raw) {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(',');
  return [...new Set(list.map((o) => String(o).trim()).filter(Boolean))].slice(0, 100);
}

// Validates a template from the builder and fills in stable keys. Fields that
// were removed are remembered in `archived` so existing text keeps its label.
function normalizeTemplate(input, previous = null) {
  if (!input || !Array.isArray(input.sections) || input.sections.length === 0) {
    throw new Error('Add at least one section');
  }
  const sectionKeys = new Set();
  const sections = input.sections.map((s) => {
    const title = String(s.title || '').trim().slice(0, 60);
    if (!title) throw new Error('Every section needs a name');
    let key = KEY_RE.test(s.key || '') ? s.key : `${slug(title)}_${rand()}`;
    while (sectionKeys.has(key)) key = `${slug(title)}_${rand()}`;
    sectionKeys.add(key);
    const fieldKeys = new Set();
    const fields = (s.fields || []).map((f) => {
      const label = String(f.label || '').trim().slice(0, 80);
      if (!label) throw new Error(`A field in “${title}” has no name`);
      const type = FIELD_TYPES.includes(f.type) ? f.type : 'text';
      let fkey = KEY_RE.test(f.key || '') ? f.key : `${slug(label)}_${rand()}`;
      while (fieldKeys.has(fkey)) fkey = `${slug(label)}_${rand()}`;
      fieldKeys.add(fkey);
      const field = { key: fkey, label, type };
      if (type === 'select' || type === 'multi') field.options = toOptions(f.options);
      if (type === 'select' && field.options.length === 0) throw new Error(`Dropdown “${label}” needs at least one option`);
      if (type === 'ref') {
        field.refCategory = String(f.refCategory || '');
        if (!field.refCategory) throw new Error(`Choose which category “${label}” picks from`);
      }
      if (type === 'textarea') field.rows = Math.min(Math.max(Number(f.rows) || 3, 2), 10);
      if (f.placeholder) field.placeholder = String(f.placeholder).slice(0, 120);
      if (f.help) field.help = String(f.help).slice(0, 300);
      return field;
    });
    const section = { key, title, icon: String(s.icon || '🔹').slice(0, 8), fields };
    if (s.hint) section.hint = String(s.hint).slice(0, 200);
    return section;
  });

  let groups = null;
  if (input.groups && String(input.groups.singular || '').trim()) {
    const singular = String(input.groups.singular).trim().slice(0, 40);
    groups = {
      singular,
      plural: String(input.groups.plural || '').trim().slice(0, 40) || `${singular}s`,
      icon: String(input.groups.icon || '🗂️').slice(0, 8),
      descriptionLabel: 'Description',
      usageLabel: 'Notes',
    };
  }

  const archived = [...((previous && previous.archived) || [])];
  if (previous && previous.sections) {
    for (const ps of previous.sections) {
      for (const pf of ps.fields || []) {
        const still = sections.some((s) => s.key === ps.key && s.fields.some((f) => f.key === pf.key));
        if (!still && !archived.some((a) => a.section === ps.key && a.key === pf.key)) {
          archived.push({ section: ps.key, key: pf.key, label: pf.label });
        }
      }
    }
  }
  return { sections, groups, archived };
}

module.exports = { TEMPLATES, templateFor, BUILTIN_CATEGORIES, PRESETS, normalizeTemplate };
