import { useList } from "@/lib/site";

/** A choice from one of the lists an admin can edit. A value that was taken off the list stays visible on records that have it. */
export default function ListSelect({ list, value, onChange, empty, ...more }) {
  const items = useList(list);
  return (
    <select value={value || ""} onChange={(e) => onChange(e.target.value)} {...more}>
      {(empty || !value) && <option value="">{empty || "Choose"}</option>}
      {(value && !items.includes(value) ? [...items, value] : items).map((v) => <option key={v} value={v}>{v}</option>)}
    </select>
  );
}
