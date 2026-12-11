// The message the AI gets when it fills in one section of a card. Each section has
// its own, so "Personality" is written from the story and connections, not from the
// picture. The writer can change any of them (right-click a section → Edit AI prompt).
const BY_SECTION = {
  overview:
    'Say who or what this is and why it matters to the story: its role, what it wants or does, and how it connects to the people, places and events you are told about. Do not describe how it looks; that belongs in Appearance. Also write the one-line summary.',
  basics:
    'Fill in the basic facts (name, age, role, occupation and so on). Use what is already on the card, its connections and the story. Where a fact is not known, choose one that fits the story and the card. Facts that can be seen, such as apparent age, may come from the pictures.',
  appearance:
    'Describe how it looks using the pictures: build, face, hair, colouring, marks and posture, in short plain phrases. Leave out clothing (outfits have their own place) and anything about the picture itself: background, lighting, style or view.',
  setting:
    'Describe where and when this takes place, using the pictures only for what is really visible. Say what the place is, not what the picture looks like.',
  personality:
    'Write what they are like: traits, values, fears, flaws and quirks. Base it on their role in the story and how they are connected to the others, not on the pictures. Never mention or describe a picture or their looks.',
  behavior:
    'Write how they act and speak: habits, mannerisms, how they talk and to whom. Base it on their role and connections in the story. Never mention a picture or their looks.',
  background:
    'Write where they come from and what shaped them, and how that led to their place in the story. Use the story lines and connections you are given, and invent details that fit where the story says nothing. Never mention a picture or their looks.',
  abilities:
    'Write what they can do and what they cannot, as the story needs it. Base it on their role and background. Never mention a picture or their looks.',
  arc:
    'Write what they want, what stands in their way and how they might change by the end of the story. Base it on their role and connections. Never mention a picture or their looks.',
  history: 'Write what happened here or to them in the past, and how it leads to the story. Never mention a picture.',
  culture: 'Write how the people live: customs, beliefs, work and what they value. Base it on the story. Never mention a picture.',
  goals: 'Write what they are trying to achieve and what they will do for it, in terms of the story. Never mention a picture.',
  relations: 'Write who they work with, who they oppose, and why, using the connections you are given. Never mention a picture.',
};

// Sections whose default is to look at the card's pictures.
const LOOKS = new Set(['appearance', 'setting', 'basics']);

function defaultFor(section) {
  return {
    prompt:
      BY_SECTION[section.key] ||
      `Fill in the "${section.title}" section${section.hint ? ` (${section.hint})` : ''}. Base it on the card, its connections and the story, and say how it matters to the story. Never mention or repeat a picture.`,
    usePictures: LOOKS.has(section.key),
  };
}

module.exports = { defaultFor };
