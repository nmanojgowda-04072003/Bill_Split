import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { compressImage, imageExtension } from "../../lib/image";

export const COVERS = ["violet", "teal", "amber", "rose", "blue", "green"] as const;
type CoverSource = { id: string; cover_image_path?: string | null };

/** Storage path of an uploaded cover photo, or null when the trip uses a colour preset. */
export function coverPhotoPath(trip: CoverSource): string | null {
  const path = trip.cover_image_path;
  return path && !path.startsWith("preset:") ? path : null;
}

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

/** Compress and upload a cover photo; returns its storage path. */
export async function uploadCover(tripId: string, file: File): Promise<string> {
  if (!supabase) throw new Error("Storage is not configured.");
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file for the cover.");
  const image = await compressImage(file, 1400, 0.8);
  if (image.size > 5 * 1024 * 1024) throw new Error("That photo is too large. Choose one under 5 MB.");
  const path = `${tripId}/cover-${crypto.randomUUID()}.${imageExtension(image)}`;
  const { error } = await supabase.storage.from("trip-covers").upload(path, image, { contentType: image.type, upsert: false });
  if (error) throw new Error("The cover photo could not be uploaded.");
  return path;
}

/** Short-lived signed URLs for private cover photos, keyed by storage path. */
export function useCoverUrls(paths: string[]): Record<string, string> {
  const key = [...new Set(paths)].sort().join("|");
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!supabase || !key) return;
    let alive = true;
    supabase.storage.from("trip-covers").createSignedUrls(key.split("|"), 3600).then(({ data }) => {
      if (!alive || !data) return;
      setUrls(Object.fromEntries(data.flatMap(item => (item.signedUrl && item.path ? [[item.path, item.signedUrl] as [string, string]] : []))));
    });
    return () => { alive = false; };
  }, [key]);
  return urls;
}
