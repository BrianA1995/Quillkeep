import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { Extension, Mark } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findMentions } from '../mentions.mjs';
import { flatten, offsetAt, toHtml } from '../storyText.js';

// What the character is wearing (or which variant/area is meant) at ONE tag. It
// is saved on those words in the story text, so it moves with them, and two tags
// in the same paragraph can differ.
const Wear = Mark.create({
  name: 'wear',
  inclusive: false, // typing after the name doesn't extend it
  addAttributes: () => ({
    card: { default: null, parseHTML: (el) => el.getAttribute('data-wear-card'), renderHTML: (a) => ({ 'data-wear-card': a.card }) },
    group: { default: null, parseHTML: (el) => el.getAttribute('data-wear-group'), renderHTML: (a) => ({ 'data-wear-group': a.group }) },
  }),
  parseHTML: () => [{ tag: 'span[data-wear-group]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes, 0],
});

// The document positions of a mention, and the outfit set on it (if any).
function rangeOf(doc, mention) {
  const { pos } = flatten(doc);
  return [pos[mention.start], pos[mention.end - 1] + 1];
}
function wornOn(doc, from, to) {
  let found = null;
  doc.nodesBetween(from, to, (node) => {
    found ||= node.marks.find((m) => m.type.name === 'wear')?.attrs || null;
  });
  return found;
}

// Draws the automatic name tags (characters, places, outfits…) over the text.
const highlightKey = new PluginKey('nameTags');
const NameTags = Extension.create({
  name: 'nameTags',
  addOptions: () => ({ getTerms: () => [], getOutfitName: () => null }),
  addProseMirrorPlugins() {
    const { getTerms, getOutfitName } = this.options;
    const build = (doc) => {
      const { text, pos } = flatten(doc);
      const decorations = findMentions(text, getTerms()).map((m) => {
        const [from, to] = [pos[m.start], pos[m.end - 1] + 1];
        const worn = wornOn(doc, from, to);
        const wearing = worn && m.entryIds.includes(worn.card) ? getOutfitName(worn.card, worn.group) : null;
        return Decoration.inline(from, to, {
          class: `name-tag ${m.entryIds.length > 1 ? 'unsure' : m.groupId || wearing ? 'outfit' : ''}`,
          ...(wearing ? { title: wearing } : {}),
        });
      });
      return DecorationSet.create(doc, decorations);
    };
    return [
      new Plugin({
        key: highlightKey,
        state: {
          init: (_, state) => build(state.doc),
          apply: (tr, old, _before, state) => (tr.docChanged || tr.getMeta(highlightKey) ? build(state.doc) : old),
        },
        props: { decorations: (state) => highlightKey.getState(state) },
      }),
    ];
  },
});

// Tab indents: in a list it nests the item, elsewhere it types a tab.
const TabIndent = Extension.create({
  name: 'tabIndent',
  addKeyboardShortcuts() {
    return {
      Tab: () => (this.editor.isActive('listItem') ? this.editor.commands.sinkListItem('listItem') || true : this.editor.commands.insertContent('\t')),
      'Shift-Tab': () => (this.editor.isActive('listItem') ? this.editor.commands.liftListItem('listItem') || true : true),
    };
  },
});

function Toolbar({ editor }) {
  const b = (label, title, action, active, disabled = false) => (
    <button
      type="button"
      title={title}
      className={active ? 'active' : ''}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} // keep the selection in the text
      onClick={action}
    >
      {label}
    </button>
  );
  const chain = () => editor.chain().focus();
  const block = editor.isActive('heading', { level: 2 }) ? 'h2' : editor.isActive('heading', { level: 3 }) ? 'h3' : 'p';
  return (
    <div className="editor-toolbar" data-tour="toolbar" role="toolbar" aria-label="Formatting">
      <select
        title="Paragraph style"
        value={block}
        onChange={(e) => {
          const v = e.target.value;
          if (v === 'p') chain().setParagraph().run();
          else chain().setHeading({ level: Number(v[1]) }).run();
        }}
      >
        <option value="p">Normal text</option>
        <option value="h2">Heading</option>
        <option value="h3">Subheading</option>
      </select>
      <span className="sep" />
      {b(<strong>B</strong>, 'Bold (Ctrl+B)', () => chain().toggleBold().run(), editor.isActive('bold'))}
      {b(<em>I</em>, 'Italic (Ctrl+I)', () => chain().toggleItalic().run(), editor.isActive('italic'))}
      {b(<u>U</u>, 'Underline (Ctrl+U)', () => chain().toggleUnderline().run(), editor.isActive('underline'))}
      {b(<s>S</s>, 'Strikethrough', () => chain().toggleStrike().run(), editor.isActive('strike'))}
      <span className="sep" />
      {b('•≡', 'Bullet list', () => chain().toggleBulletList().run(), editor.isActive('bulletList'))}
      {b('1≡', 'Numbered list', () => chain().toggleOrderedList().run(), editor.isActive('orderedList'))}
      {b('⇤', 'Decrease indent (Shift+Tab)', () => chain().liftListItem('listItem').run(), false, !editor.can().liftListItem('listItem'))}
      {b('⇥', 'Increase indent (Tab)', () => (editor.isActive('listItem') ? chain().sinkListItem('listItem').run() : chain().insertContent('\t').run()))}
      {b('❝', 'Quote', () => chain().toggleBlockquote().run(), editor.isActive('blockquote'))}
      <span className="sep" />
      {b('⯇', 'Align left', () => chain().setTextAlign('left').run(), editor.isActive({ textAlign: 'left' }))}
      {b('≡', 'Center', () => chain().setTextAlign('center').run(), editor.isActive({ textAlign: 'center' }))}
      {b('⯈', 'Align right', () => chain().setTextAlign('right').run(), editor.isActive({ textAlign: 'right' }))}
      {b('☰', 'Justify', () => chain().setTextAlign('justify').run(), editor.isActive({ textAlign: 'justify' }))}
      <span className="sep" />
      {b('↶', 'Undo (Ctrl+Z)', () => chain().undo().run(), false, !editor.can().undo())}
      {b('↷', 'Redo (Ctrl+Y)', () => chain().redo().run(), false, !editor.can().redo())}
      {b('⌫', 'Clear formatting', () => chain().unsetBold().unsetItalic().unsetUnderline().unsetStrike().clearNodes().run())}
    </div>
  );
}

// Rich text editor for one story section. Reports changes as (html, plain) and
// the selection as offsets into the plain text, which is what name tagging uses.
export default function StoryEditor({ content, terms, onChange, onSelect, onClickTag, onContext, outfitName, apiRef }) {
  const termsRef = useRef(terms);
  termsRef.current = terms;
  const outfitRef = useRef(outfitName);
  outfitRef.current = outfitName;
  const report = useRef({ onChange, onSelect, onClickTag, onContext });
  report.current = { onChange, onSelect, onClickTag, onContext };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, code: false, codeBlock: false }),
      Underline,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      TabIndent,
      Placeholder.configure({ placeholder: 'Write your story here…' }),
      Wear,
      NameTags.configure({ getTerms: () => termsRef.current, getOutfitName: (card, group) => outfitRef.current?.(card, group) }),
    ],
    content: toHtml(content),
    parseOptions: { preserveWhitespace: 'full' }, // keep tabs typed with the Tab key
    editorProps: {
      attributes: { class: 'story-text', spellcheck: 'true', 'aria-label': 'Story text' },
      // Right-click on highlighted text: our menu (tag it as a card). Elsewhere the normal menu, with spelling.
      handleDOMEvents: {
        contextmenu: (view, event) => {
          if (view.state.selection.empty) return false;
          const handled = report.current.onContext?.({ x: event.clientX, y: event.clientY });
          if (handled) event.preventDefault();
          return !!handled;
        },
      },
      // A mouse click (not typing) on a tagged name opens the tag window.
      handleClick: (view, pos, event) => {
        const flat = flatten(view.state.doc);
        const at = offsetAt(flat.pos, pos);
        const mention = findMentions(flat.text, termsRef.current).find((m) => at >= m.start && at <= m.end);
        report.current.onClickTag?.(mention ? { mention, x: event.clientX, y: event.clientY } : null);
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => report.current.onChange(ed.getHTML(), flatten(ed.state.doc).text),
    onSelectionUpdate: ({ editor: ed }) => {
      const { from, to } = ed.state.selection;
      const { pos } = flatten(ed.state.doc);
      report.current.onSelect(offsetAt(pos, from), offsetAt(pos, to));
    },
  });

  // New or changed tags (e.g. after "Tag as…") redraw the highlights.
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(highlightKey, true));
  }, [editor, terms]);

  // For the tag window: read or set the outfit on one tag (group null = none).
  if (apiRef) {
    apiRef.current = editor && {
      setContent: (html) => editor.commands.setContent(toHtml(html), false, { preserveWhitespace: 'full' }),
      wornAt: (mention) => wornOn(editor.state.doc, ...rangeOf(editor.state.doc, mention)),
      wear: (mention, card, group) => {
        const [from, to] = rangeOf(editor.state.doc, mention);
        const type = editor.schema.marks.wear;
        const tr = editor.state.tr.removeMark(from, to, type);
        if (group) tr.addMark(from, to, type.create({ card, group }));
        editor.view.dispatch(tr);
      },
    };
  }

  if (!editor) return null;
  return (
    <div className="story-editor rich">
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
}
