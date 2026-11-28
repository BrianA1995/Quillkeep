// Story text helpers shared by the editor and the Word export.

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const isHtml = (content) => /^\s*</.test(content || '');

// Sections written before formatting existed are plain text: blank lines
// separate paragraphs, single line breaks stay line breaks.
export function plainToHtml(text) {
  if (!text) return '';
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export const toHtml = (content) => (isHtml(content) ? content : plainToHtml(content));

// The editor's document as plain text (one line per paragraph or list item)
// plus, for every character, its position in the document, so name tags found
// in the text can be drawn in the editor and selections mapped back.
export function flatten(doc) {
  let text = '';
  const pos = [];
  let first = true;
  doc.descendants((node, p) => {
    if (node.isTextblock) {
      if (!first) {
        text += '\n';
        pos.push(p);
      }
      first = false;
    } else if (node.isText) {
      for (let i = 0; i < node.text.length; i++) {
        text += node.text[i];
        pos.push(p + i);
      }
    } else if (node.type.name === 'hardBreak') {
      text += '\n';
      pos.push(p);
    }
    return true;
  });
  return { text, pos };
}

// Document position -> index in the flattened text.
export function offsetAt(pos, docPos) {
  let lo = 0;
  let hi = pos.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pos[mid] < docPos) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export const countWords = (text) => (text || '').split(/\s+/).filter(Boolean).length;

