import { useEvent } from "@/components/EventContext";
import { useAuth } from "@/components/PinGate";
import { MessageSquareText } from "lucide-react";
import ReactQuill from "react-quill";
import { SaveButton, SharedTextNotice } from "@/components/SharedTextStatus";
import { useSharedText } from "@/lib/useSharedText";
import "react-quill/dist/quill.snow.css";

const quillModules = {
  toolbar: [
    [{ header: [1, 2, 3, false] }],
    ["bold", "italic", "underline", "strike"],
    [{ color: [] }, { background: [] }],
    [{ list: "ordered" }, { list: "bullet" }],
    ["blockquote"],
    ["link", "image"],
    ["clean"],
  ],
};

const quillFormats = [
  "header", "bold", "italic", "underline", "strike",
  "color", "background",
  "list", "bullet",
  "blockquote",
  "link", "image",
];

export default function Discussion() {
  const { activeEvent, activeEventId } = useEvent();
  const { canEdit } = useAuth();
  const text = useSharedText("discussion");

  if (!activeEventId) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="text-center text-gray-600">
          <MessageSquareText className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="text-sm">Select an event to view the discussion.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <style>{`
        .discussion-editor .ql-toolbar.ql-snow {
          background: #1f2937;
          border: 1px solid #374151;
          border-bottom: none;
          border-radius: 8px 8px 0 0;
          padding: 8px;
        }
        .discussion-editor .ql-toolbar.ql-snow .ql-stroke { stroke: #9ca3af; }
        .discussion-editor .ql-toolbar.ql-snow .ql-fill { fill: #9ca3af; }
        .discussion-editor .ql-toolbar.ql-snow .ql-picker { color: #9ca3af; }
        .discussion-editor .ql-toolbar.ql-snow button:hover .ql-stroke,
        .discussion-editor .ql-toolbar.ql-snow button.ql-active .ql-stroke { stroke: #22d3ee; }
        .discussion-editor .ql-toolbar.ql-snow button:hover .ql-fill,
        .discussion-editor .ql-toolbar.ql-snow button.ql-active .ql-fill { fill: #22d3ee; }
        .discussion-editor .ql-toolbar.ql-snow .ql-picker-label:hover,
        .discussion-editor .ql-toolbar.ql-snow .ql-picker-label.ql-active { color: #22d3ee; }
        .discussion-editor .ql-toolbar.ql-snow .ql-picker-options {
          background: #1f2937;
          border: 1px solid #374151;
        }
        .discussion-editor .ql-toolbar.ql-snow .ql-picker-item { color: #d1d5db; }
        .discussion-editor .ql-toolbar.ql-snow .ql-picker-item:hover { color: #22d3ee; }
        .discussion-editor .ql-container.ql-snow {
          background: #111827;
          border: 1px solid #374151;
          border-radius: 0 0 8px 8px;
          font-size: 14px;
        }
        .discussion-editor .ql-editor {
          color: #e5e7eb;
          min-height: 400px;
          line-height: 1.7;
        }
        .discussion-editor .ql-editor.ql-blank::before {
          color: #4b5563;
          font-style: italic;
        }
        .discussion-editor .ql-editor h1,
        .discussion-editor .ql-editor h2,
        .discussion-editor .ql-editor h3 { color: #f9fafb; }
        .discussion-editor .ql-editor a { color: #22d3ee; }
        .discussion-editor .ql-editor blockquote {
          border-left: 4px solid #374151;
          color: #9ca3af;
          margin-left: 0;
          padding-left: 12px;
        }
        .discussion-editor .ql-editor img {
          max-width: 100%;
          border-radius: 6px;
          margin: 8px 0;
        }
      `}</style>

      <div className="max-w-4xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[11rem]">
            <h1 className="text-2xl font-bold text-white">Briefing</h1>
            <p className="text-gray-500 text-sm mt-1">{activeEvent?.name} — Situational Awareness &amp; Briefing</p>
          </div>
          {canEdit && <SaveButton text={text} />}
        </div>

        <p className="text-xs text-gray-600">
          Situational awareness, safety remarks, weather forecasts, course conditions.{canEdit ? " Auto-saves as you type." : ""}
        </p>

        <SharedTextNotice text={text} />
        {activeEvent && (
          canEdit ? (
            <div className="discussion-editor">
              <ReactQuill
                theme="snow"
                value={text.value}
                onChange={(html, _, source) => { if (source === "user") text.edit(html); }}
                modules={quillModules}
                formats={quillFormats}
                placeholder="Enter situational awareness briefing — current event state, safety remarks, anticipated weather, course conditions..."
              />
            </div>
          ) : (
            <div
              className="bg-gray-900 border border-gray-800 rounded-xl p-6 prose prose-invert max-w-none text-gray-200 ql-editor"
              style={{ minHeight: 200 }}
              dangerouslySetInnerHTML={{ __html: text.value || "<p style='color:#4b5563;font-style:italic'>No briefing content yet.</p>" }}
            />
          )
        )}
      </div>
    </div>
  );
}
