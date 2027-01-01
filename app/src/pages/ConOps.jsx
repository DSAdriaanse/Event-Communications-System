import { useEvent } from "@/components/EventContext";
import { useAccess } from "@/lib/mode";
import { BookOpen } from "lucide-react";
import RichText from "@/components/RichText";
import { RichView } from "@/components/RichView";
import { SaveButton, SharedTextNotice } from "@/components/SharedTextStatus";
import { useSharedText } from "@/lib/useSharedText";

function RichSection({ title, description, text, canEdit }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <p className="text-xs text-gray-500 mt-0.5">{description}</p>
        </div>
        {canEdit && <SaveButton text={text} />}
      </div>
      <div className="p-4 space-y-4">
        <SharedTextNotice text={text} />
        {canEdit ? (
          <RichText value={text.value} onChange={text.edit} minHeight={300} label={title} placeholder="Enter content here…" />
        ) : (
          <RichView html={text.value} empty="No content yet." className="min-h-[120px]" />
        )}
      </div>
    </div>
  );
}

export default function ConOps() {
  const { activeEvent, activeEventId } = useEvent();
  const { canEdit } = useAccess();

  const text = useSharedText("conops_comms");

  if (!activeEventId) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="text-center text-gray-600">
          <BookOpen className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="text-sm">Select an event to view the Radio Operations Plan.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Concept of Operations</h1>
          <p className="text-gray-500 text-sm mt-1">{activeEvent?.name} — Operational planning documents</p>
        </div>

        {activeEvent && (
          <RichSection
            title="Communications ConOps"
            description="How the frequency plan will work and how communications will be executed. Part of ICS 205A."
            text={text}
            canEdit={canEdit}
          />
        )}
      </div>
    </div>
  );
}
