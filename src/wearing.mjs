// What characters wear (or which variant/area of a card is meant) through the
// story. Plain module so the tests can load it too.
// Story sections in reading order (each story, then its acts, chapters, scenes…).
export function readingOrder(nodes) {
  const kids = new Map();
  for (const n of nodes) {
    const k = n.parent_id || '';
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k).push(n);
  }
  const out = [];
  const walk = (id) => {
    for (const n of (kids.get(id) || []).sort((a, b) => a.sort_order - b.sort_order)) {
      out.push(n);
      walk(n.id);
    }
  };
  walk('');
  return out;
}

// What each card is wearing (outfit, variant, area…) in a section: the latest
// choice made in that section or any earlier one, in reading order.
// Returns Map entryId -> { groupId (null = nothing in particular), fromId, here }.
export function wearingAt(nodes, wearing, nodeId) {
  const order = readingOrder(nodes);
  const at = order.findIndex((n) => n.id === nodeId);
  const rank = new Map(order.map((n, i) => [n.id, i]));
  const out = new Map();
  for (const w of [...wearing].filter((x) => rank.get(x.node_id) <= at).sort((a, b) => rank.get(a.node_id) - rank.get(b.node_id))) {
    out.set(w.entry_id, { groupId: w.group_id, fromId: w.node_id, here: w.node_id === nodeId });
  }
  return out;
}
