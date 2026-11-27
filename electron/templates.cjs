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
      icon: '👗',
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
          { key: 'species', label: 'Species / race', type: 'text', placeholder: 'e.g. Human, Elf, Android' },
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
          { key: 'alignment', label: 'Moral compass', type: 'select', options: ['Heroic', 'Good-hearted', 'Neutral', 'Self-serving', 'Morally grey', 'Villainous', 'Chaotic'] },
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
          { key: 'stress', label: 'Under stress', type: 'textarea', rows: 2 },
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
          { key: 'arc_type', label: 'Arc type', type: 'select', options: ['Positive change', 'Negative change', 'Flat (steadfast)', 'Redemption', 'Corruption', 'Coming of age', 'Disillusionment', 'Tragic'] },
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
          { key: 'location', label: 'Location', type: 'text', placeholder: 'Link the place under “In this scene” too' },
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
          { key: 'function', label: 'Story function', type: 'select', options: ['Setup', 'Inciting incident', 'Rising action', 'Midpoint', 'Climax', 'Falling action', 'Resolution', 'Character moment', 'Worldbuilding', 'Transition', 'Flashback'] },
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

module.exports = { TEMPLATES, templateFor };
