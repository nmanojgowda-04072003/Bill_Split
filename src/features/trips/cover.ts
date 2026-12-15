export const COVERS = ["violet", "teal", "amber", "rose", "blue", "green"] as const;
type CoverSource = { id: string; cover_image_path?: string | null };

/** Preset colour name; trips without a choice get a stable colour derived from their id. */
export function coverColor(trip: CoverSource): string {
  const path = trip.cover_image_path;
  if (path?.startsWith("preset:") && (COVERS as readonly string[]).includes(path.slice(7))) return path.slice(7);
  let hash = 0;
  for (const char of trip.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return COVERS[hash % COVERS.length];
}

export const monogram = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map(word => word[0] ?? "").join("").toUpperCase() || "T";
