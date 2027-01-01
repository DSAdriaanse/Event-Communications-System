import { later } from "@/lib/later";

/** Editor for formatted text: see RichTextEditor.jsx. To read only: RichView.jsx, which is much smaller. */
export default later(() => import("@/components/RichTextEditor"), "The text editor");
