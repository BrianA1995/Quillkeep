// Story -> Word document (.docx), keeping the editor's formatting: headings,
// bold/italic/underline/strike, bullet and numbered lists (nested), quotes,
// alignment and tabs. The outline (story, acts, chapters, scenes) becomes Word
// headings, so Word's navigation pane and table of contents work.
import { AlignmentType, Document, HeadingLevel, LevelFormat, Packer, PageBreak, Paragraph, Tab, TextRun } from 'docx';
import { toHtml } from './storyText.js';

const OUTLINE_LEVELS = [HeadingLevel.TITLE, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
const ALIGN = { center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED, left: AlignmentType.LEFT };
const LINE = { single: 240, onehalf: 360, double: 480 };
const NUMBERS = 'story-numbers';
const NUMBER_FORMATS = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN];

// Inline text: marks are inherited down the tree; tabs become real Word tabs.
function runs(el, marks = {}) {
  const out = [];
  for (const n of el.childNodes) {
    if (n.nodeType === 3) {
      n.textContent.split('\t').forEach((part, i) => {
        if (i > 0) out.push(new TextRun({ ...marks, children: [new Tab()] }));
        if (part) out.push(new TextRun({ ...marks, text: part }));
      });
    } else if (n.nodeType === 1) {
      const tag = n.tagName;
      if (tag === 'BR') out.push(new TextRun({ ...marks, break: 1 }));
      else {
        const m = { ...marks };
        if (tag === 'STRONG' || tag === 'B') m.bold = true;
        if (tag === 'EM' || tag === 'I') m.italics = true;
        if (tag === 'U') m.underline = {};
        if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') m.strike = true;
        out.push(...runs(n, m));
      }
    }
  }
  return out;
}

function blocks(container, opts, ctx = { quote: 0 }) {
  const out = [];
  const align = (el) => ALIGN[el.style && el.style.textAlign] || undefined;
  for (const el of container.children) {
    const tag = el.tagName;
    if (tag === 'P') {
      out.push(
        new Paragraph({
          children: runs(el),
          alignment: align(el),
          indent: ctx.quote ? { left: 720 * ctx.quote } : opts.firstLineIndent && !ctx.list ? { firstLine: 360 } : undefined,
          ...(ctx.list ? ctx.list.next() : {}),
        })
      );
    } else if (tag === 'H2' || tag === 'H3') {
      out.push(new Paragraph({ children: runs(el), heading: tag === 'H2' ? HeadingLevel.HEADING_4 : HeadingLevel.HEADING_5, alignment: align(el) }));
    } else if (tag === 'BLOCKQUOTE') {
      out.push(...blocks(el, opts, { ...ctx, quote: ctx.quote + 1, list: null }));
    } else if (tag === 'UL' || tag === 'OL') {
      const level = ctx.level === undefined ? 0 : ctx.level + 1;
      const instance = tag === 'OL' ? ++opts.numberInstance : 0;
      for (const li of el.children) {
        // only the item's first paragraph gets the bullet/number
        let first = true;
        const list = {
          next: () => {
            if (!first) return { indent: { left: 720 * (level + 1) } };
            first = false;
            return tag === 'UL' ? { bullet: { level } } : { numbering: { reference: NUMBERS, level, instance } };
          },
        };
        out.push(...blocks(li, opts, { ...ctx, level, list }));
      }
    } else {
      out.push(...blocks(el, opts, ctx));
    }
  }
  return out;
}

// nodes: the project's story sections (any order); rootIds: what to export.
export function buildDocument({ nodes, rootIds, options }) {
  const opts = { ...options, numberInstance: 0 };
  const kids = (id) => nodes.filter((n) => n.parent_id === id).sort((a, b) => a.sort_order - b.sort_order);
  const parser = new DOMParser();
  const children = [];
  let acts = 0;
  const walk = (node, depth) => {
    if (opts.titles) {
      if (depth === 1 && opts.actPageBreaks && acts++ > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
      children.push(new Paragraph({ text: node.title, heading: OUTLINE_LEVELS[Math.min(depth, OUTLINE_LEVELS.length - 1)] }));
    }
    const html = toHtml(node.content);
    if (html) children.push(...blocks(parser.parseFromString(`<div>${html}</div>`, 'text/html').body.firstChild, opts));
    for (const k of kids(node.id)) walk(k, depth + 1);
  };
  // A section exported on its own starts as if it were a top-level story.
  for (const id of rootIds) walk(nodes.find((n) => n.id === id), 0);

  return new Document({
    creator: 'AI Story Telling',
    title: options.title,
    styles: {
      default: {
        document: {
          run: { font: options.font, size: 24 },
          paragraph: { spacing: { line: LINE[options.spacing] || 360, after: 120 } },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: NUMBERS,
          levels: Array.from({ length: 9 }, (_, level) => ({
            level,
            format: NUMBER_FORMATS[level % 3],
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ children }],
  });
}

export async function exportStory({ nodes, rootIds, options, fileName }) {
  const blob = await Packer.toBlob(buildDocument({ nodes, rootIds, options }));
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: `${fileName.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Story'}.docx` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
