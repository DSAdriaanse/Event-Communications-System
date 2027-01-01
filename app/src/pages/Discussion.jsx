import { useEvent } from "@/components/EventContext";
import { useAccess } from "@/lib/mode";
import { MessageSquareText } from "lucide-react";
import RichText from "@/components/RichText";
import { RichView } from "@/components/RichView";
import { SaveButton, SharedTextNotice } from "@/components/SharedTextStatus";
import { useSharedText } from "@/lib/useSharedText";

export default function Discussion() {
  const { activeEvent, activeEventId } = useEvent();
  const { canEdit } = useAccess();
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
            <RichText value={text.value} onChange={text.edit} images minHeight={400} label="Briefing" placeholder="Current state of the event, safety remarks, expected weather, course conditions…" />
          ) : (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 min-h-[200px]"><RichView html={text.value} empty="No briefing yet." /></div>
          )
        )}
      </div>
    </div>
  );
}
