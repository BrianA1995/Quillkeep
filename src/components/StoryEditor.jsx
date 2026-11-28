import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findMentions } from '../mentions.mjs';
import { flatten, offsetAt, toHtml } from '../storyText.js';

// Draws the automatic name tags (characters, places, outfits…) over the text.
const highlightKey = new PluginKey('nameTags');
const NameTags = Extension.create({
  name: 'nameTags',
  addOptions: () => ({ getTerms: () => [] }),
  addProseMirrorPlugins() {
    const { getTerms } = this.options;
    const build = (doc) => {
      const { text, pos } = flatten(doc);
      const decorations = findMentions(text, getTerms()).map((m) =>
        Decoration.inline(pos[m.start], pos[m.end - 1] + 1, {
          class: `name-tag ${m.entryIds.length > 1 ? 'unsure' : m.groupId ? 'outfit' : ''}`,
        })
      );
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
      {b('⌫', 'Clear formatting', () => chain().unsetAllMarks().clearNodes().run())}
    </div>
  );
}

// Rich text editor for one story section. Reports changes as (html, plain) and
// the selection as offsets into the plain text, which is what name tagging uses.
export default function StoryEditor({ content, terms, onChange, onSelect, onClickText }) {
  const termsRef = useRef(terms);
  termsRef.current = terms;
  const report = useRef({ onChange, onSelect, onClickText });
  report.current = { onChange, onSelect, onClickText };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, code: false, codeBlock: false }),
      Underline,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      TabIndent,
      Placeholder.configure({ placeholder: 'Write your story here…' }),
      NameTags.configure({ getTerms: () => termsRef.current }),
    ],
    content: toHtml(content),
    parseOptions: { preserveWhitespace: 'full' }, // keep tabs typed with the Tab key
    editorProps: {
      attributes: { class: 'story-text', spellcheck: 'true', 'aria-label': 'Story text' },
      // A mouse click (not typing) on the text: where, for the tag window.
      handleClick: (view, pos, event) => {
        report.current.onClickText?.(offsetAt(flatten(view.state.doc).pos, pos), { x: event.clientX, y: event.clientY });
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

  if (!editor) return null;
  return (
    <div className="story-editor rich">
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
}
