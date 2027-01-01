import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { BackgroundColor, Color, TextStyle } from "@tiptap/extension-text-style";
import { Placeholder } from "@tiptap/extensions";
import { Baseline, Bold, Highlighter, ImagePlus, Italic, Link2, List, ListOrdered, Redo2, RemoveFormatting, Strikethrough, Table2, TextQuote, Underline, Undo2 } from "lucide-react";
import { incoming } from "@/components/RichView";

// readable on the dark screen and on white paper
const COLORS = [["Red", "#ef4444"], ["Orange", "#f97316"], ["Green", "#16a34a"], ["Cyan", "#0891b2"], ["Blue", "#3b82f6"], ["Violet", "#8b5cf6"], ["Gray", "#6b7280"]];
const MARKS = [["Yellow", "#fde047"], ["Green", "#86efac"], ["Blue", "#93c5fd"], ["Pink", "#f9a8d4"], ["Red", "#fca5a5"]];
const INK = "#111827";              // text on a marker color
const MAX_IMAGE = 1600;

/** A photo small enough to keep in the text itself. */
async function readImage(file) {
  const bmp = await createImageBitmap(file), f = Math.min(1, MAX_IMAGE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}

/**
 * Editor for formatted text. value: HTML, onChange(html) is called for what the person does, never for a new value from outside.
 * An empty text is "".
 */
export default function RichText({ value, onChange, placeholder = "", images = false, minHeight = 220, label = "Text" }) {
  const latest = useRef(value || ""), change = useRef(onChange), file = useRef(null);
  change.current = onChange;
  const [open, setOpen] = useState("");            // which color menu
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, codeBlock: false, code: false, link: { openOnClick: false, defaultProtocol: "https" } }),
      TextStyle, Color, BackgroundColor, Image.configure({ allowBase64: true }), TableKit.configure({ table: { resizable: false } }), Placeholder.configure({ placeholder }),
    ],
    content: incoming(value || ""),
    editorProps: { attributes: { class: "rich-text", "aria-label": label, role: "textbox", "aria-multiline": "true", style: `min-height:${minHeight}px` } },
    onUpdate: ({ editor: e }) => { latest.current = e.isEmpty ? "" : e.getHTML(); change.current(latest.current); },
  });
  useEffect(() => {
    if (!editor || (value || "") === latest.current) return;
    latest.current = value || "";
    editor.commands.setContent(incoming(latest.current), { emitUpdate: false });
  }, [editor, value]);
  const on = useEditorState({ editor, selector: ({ editor: e }) => (e ? { bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"), ul: e.isActive("bulletList"), ol: e.isActive("orderedList"), quote: e.isActive("blockquote"), link: e.isActive("link"), table: e.isActive("table"), h: [1, 2, 3].find((level) => e.isActive("heading", { level })) || 0, undo: e.can().undo(), redo: e.can().redo() } : {}) }) || {};
  if (!editor) return null;

  const run = (fn) => fn(editor.chain().focus()).run();
  const link = () => {
    const old = editor.getAttributes("link").href || "", url = prompt("Link address (empty removes the link)", old);
    if (url === null) return;
    const href = url.trim() && !/^(https?:|mailto:|tel:)/i.test(url.trim()) ? `https://${url.trim()}` : url.trim();
    if (!href) run((c) => c.extendMarkRange("link").unsetLink());
    else if (editor.state.selection.empty && !old) run((c) => c.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }));
    else run((c) => c.extendMarkRange("link").setLink({ href }));
  };
  const addImage = async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try { const src = await readImage(f); run((c) => c.setImage({ src, alt: f.name })); } catch { alert("This picture cannot be read."); }
  };
  const button = (title, Icon, fn, active, disabled) => (
    <button key={title} type="button" title={title} aria-label={title} aria-pressed={!!active} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={fn}
      className={`p-2 rounded ${active ? "bg-cyan-500/20 text-cyan-400" : "text-gray-400 hover:text-white hover:bg-gray-700"} disabled:opacity-30`}><Icon className="w-4 h-4" /></button>
  );
  const palette = (name, title, Icon, list, set, clear) => (
    <span className="sm:relative">
      {button(title, Icon, () => setOpen(open === name ? "" : name), open === name)}
      {open === name && (
        <span className="absolute z-20 top-full left-2 sm:left-0 mt-1 flex gap-1.5 p-2 rounded-lg bg-gray-800 border border-gray-600 shadow-xl">
          {list.map(([n, hex]) => <button key={hex} type="button" title={n} aria-label={`${title}: ${n}`} onMouseDown={(e) => e.preventDefault()} onClick={() => { set(hex); setOpen(""); }} className="w-6 h-6 rounded-full border border-gray-500" style={{ background: hex }} />)}
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { clear(); setOpen(""); }} className="px-2 text-xs text-gray-300 hover:text-white">None</button>
        </span>)}
    </span>
  );
  const small = "px-2 py-1.5 rounded text-xs text-gray-300 hover:text-white hover:bg-gray-700";
  return (
    <div className="border border-gray-700 rounded-lg bg-gray-900 focus-within:border-cyan-500/50">
      <div role="toolbar" aria-label="Formatting" className="relative flex flex-wrap items-center gap-0.5 p-1.5 bg-gray-800 border-b border-gray-700 rounded-t-lg">
        <select aria-label="Style" value={on.h || 0} onChange={(e) => { const level = Number(e.target.value); run((c) => (level ? c.setHeading({ level }) : c.setParagraph())); }} className="bg-gray-800 text-gray-300 text-sm rounded px-2 py-1.5 focus:outline-none hover:bg-gray-700">
          <option value={0}>Normal</option><option value={1}>Heading 1</option><option value={2}>Heading 2</option><option value={3}>Heading 3</option></select>
        {button("Bold", Bold, () => run((c) => c.toggleBold()), on.bold)}
        {button("Italic", Italic, () => run((c) => c.toggleItalic()), on.italic)}
        {button("Underline", Underline, () => run((c) => c.toggleUnderline()), on.underline)}
        {button("Strikethrough", Strikethrough, () => run((c) => c.toggleStrike()), on.strike)}
        {palette("color", "Text color", Baseline, COLORS, (hex) => run((c) => c.setColor(hex)), () => run((c) => c.unsetColor()))}
        {palette("mark", "Highlight", Highlighter, MARKS, (hex) => run((c) => c.setBackgroundColor(hex).setColor(INK)), () => run((c) => c.unsetBackgroundColor().unsetColor()))}
        {button("Numbered list", ListOrdered, () => run((c) => c.toggleOrderedList()), on.ol)}
        {button("Bullet list", List, () => run((c) => c.toggleBulletList()), on.ul)}
        {button("Quote", TextQuote, () => run((c) => c.toggleBlockquote()), on.quote)}
        {button("Link", Link2, link, on.link)}
        {images && button("Picture", ImagePlus, () => file.current.click())}
        {images && <input ref={file} type="file" accept="image/*" onChange={addImage} className="hidden" />}
        {button("Table", Table2, () => run((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })), on.table, on.table)}
        {button("Clear formatting", RemoveFormatting, () => run((c) => c.unsetAllMarks().clearNodes()))}
        {button("Undo", Undo2, () => run((c) => c.undo()), false, !on.undo)}
        {button("Redo", Redo2, () => run((c) => c.redo()), false, !on.redo)}
        {on.table && (
          <span className="flex flex-wrap basis-full border-t border-gray-700 mt-1 pt-1">
            {[["Add row", (c) => c.addRowAfter()], ["Delete row", (c) => c.deleteRow()], ["Add column", (c) => c.addColumnAfter()], ["Delete column", (c) => c.deleteColumn()], ["Delete table", (c) => c.deleteTable()]].map(([n, fn]) => <button key={n} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => run(fn)} className={small}>{n}</button>)}
          </span>)}
      </div>
      <EditorContent editor={editor} className="p-4" />
    </div>
  );
}
