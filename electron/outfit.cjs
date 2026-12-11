// An outfit is a set of pieces (top, bottom, shoes, makeup…) rather than one block of
// text. The pieces are stored as JSON on the outfit; its plain `description` is kept
// in step with them, so everything that reads descriptions (the AI, exports) still works.
const SLOTS = [
  { key: 'top', label: 'Top', hint: 'shirt, blouse, bodice, vest…' },
  { key: 'bottom', label: 'Bottom', hint: 'skirt, trousers, shorts…' },
  { key: 'piece', label: 'One-piece', hint: 'dress, leotard, jumpsuit, robe…' },
  { key: 'outerwear', label: 'Outerwear', hint: 'coat, jacket, cloak, armour…' },
  { key: 'shoes', label: 'Shoes', hint: 'boots, sneakers, sandals…' },
  { key: 'hair', label: 'Hair', hint: 'length, colour, style' },
  { key: 'makeup', label: 'Makeup', hint: 'lips, eyes, face paint…' },
  { key: 'jewellery', label: 'Jewellery', hint: 'rings, necklace, earrings…' },
  { key: 'accessories', label: 'Accessories', hint: 'belt, bag, gloves, hat, glasses, weapon…' },
];

const text = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);

// Whatever was stored (or sent) -> a clean parts object.
function cleanParts(input) {
  let raw = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw || '{}');
    } catch {
      raw = {};
    }
  }
  raw = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  if (raw.onePiece !== undefined) out.onePiece = !!raw.onePiece;
  for (const { key } of SLOTS) if (text(raw[key])) out[key] = text(raw[key]);
  if (String(raw.notes ?? '').trim()) out.notes = String(raw.notes).trim().slice(0, 1000);
  return out;
}

// The slots that apply: a one-piece outfit has no separate top and bottom.
const activeSlots = (parts) => SLOTS.filter((s) => (parts.onePiece ? s.key !== 'top' && s.key !== 'bottom' : s.key !== 'piece'));

function compose(parts) {
  const p = cleanParts(parts);
  const lines = activeSlots(p).filter((s) => p[s.key]).map((s) => `${s.key === 'piece' ? 'One-piece' : s.label}: ${p[s.key]}`);
  if (p.notes) lines.push(p.notes);
  return lines.join('; ');
}

module.exports = { SLOTS, cleanParts, activeSlots, compose };
