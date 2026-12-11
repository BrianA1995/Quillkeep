// A small example project, made for the first-run walkthrough when the library
// is empty, so there are real cards, an outfit and a formatted story to show.
// It is an ordinary project: the writer can change or delete it.
function createExampleProject(store) {
  const p = store.createProject({
    name: 'Example: The Lantern Keeper',
    description: 'A small example to explore. Change anything, or delete it (⋯ More → Delete this book, top right) when you are ready to start your own.',
    preset: 'fantasy',
  });
  const card = (categoryId, name, summary, details) => {
    const e = store.createEntry({ projectId: p.id, categoryId, name });
    store.updateEntry(e.id, { summary });
    for (const [section, field, value] of details) store.setDetail(e.id, section, field, value);
    return e;
  };

  const mira = card('cat-characters', 'Mira Holt', 'Keeper of the last lighthouse on the Saltmarch coast', [
    ['basics', 'full_name', 'Mira Elspeth Holt'],
    ['basics', 'aliases', ['the Keeper']],
    ['basics', 'age', '34'],
    ['appearance', 'hair', 'Salt-grey braid, far too early'],
    ['appearance', 'eyes', 'Storm blue'],
    ['personality', 'traits', ['Stubborn', 'Patient', 'Wry']],
    ['personality', 'flaws', 'Trusts the sea more than people'],
    ['arc', 'goal', 'Keep the lantern lit until the drowned fleet comes home'],
  ]);
  const coat = store.createGroup(mira.id, 'Storm Oilskins');
  store.updateGroup(coat.id, { description: 'Heavy yellow oilskin coat, sou’wester hat and tar-black boots.', usage: 'Nights at the lantern and every storm' });

  const orrin = card('cat-characters', 'Orrin Vale', 'A boy who washed ashore with no memory and a brass key', [
    ['basics', 'age', '12'],
    ['appearance', 'hair', 'Wet black curls'],
    ['personality', 'traits', ['Curious', 'Quiet']],
  ]);
  const tower = card('cat-world', 'Gull Rock Light', 'The lighthouse at the edge of the world', [
    ['basics', 'type', 'Lighthouse'],
    ['appearance', 'look', 'A white tower streaked with salt, leaning a little toward the sea'],
    ['environment', 'climate', 'Fog, gales and rare silver mornings'],
  ]);
  card('cat-items', 'The Brass Key', 'Fits no lock on the island', [
    ['appearance', 'look', 'A heavy brass key shaped like a gull’s wing'],
    ['basics', 'owner', 'Orrin Vale'],
  ]);
  store.addLink(mira.id, orrin.id, 'guardian of');
  store.addLink(mira.id, tower.id, 'keeper of');

  const node = (parent, title, content = '') => {
    const n = store.createStoryNode({ projectId: p.id, parentId: parent && parent.id, title });
    if (content) store.updateStoryNode(n.id, { content });
    return n;
  };
  const story = node(null, 'The Lantern Keeper', '<p>A short example story. Click a chapter in the outline to read and edit it.</p>');
  const act = node(story, 'Act 1: The Storm');
  node(
    act,
    'Chapter 1: What the Sea Gave Back',
    '<h2>Gull Rock, the night of the great storm</h2>' +
      '<p>\tMira Holt pulled on her <strong>Storm Oilskins</strong> and climbed the hundred and nine steps of Gull Rock Light. The lantern had to burn. It <em>always</em> had to burn.</p>' +
      '<p>\tAt dawn she found the boy on the rocks: Orrin Vale, he said his name was, and nothing else. In his fist was the Brass Key.</p>' +
      '<p>What Mira knew for certain:</p>' +
      '<ul><li><p>No ship had passed in three weeks.</p></li><li><p>The key was warm, as if someone had just let go of it.</p></li></ul>' +
      '<blockquote><p>The lantern keeps the drowned from forgetting the way home.</p></blockquote>' +
      '<p style="text-align: center">* * *</p>'
  );
  node(act, 'Chapter 2: The Lock', '<p>\tOrrin tried the key in every door on the island.</p>');
  return store.getProject(p.id);
}

module.exports = { createExampleProject };
