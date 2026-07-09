import type { OutboundPayload, MediaItem } from '../db/schema';

/**
 * Builds the list of OutboundPayload rows to insert for a single "send".
 *
 * Rules:
 *   - mediaItemsJson (array) takes precedence over the legacy single mediaUrl/mediaType pair.
 *   - 0 media items → one text-only row (empty string if no text).
 *   - 1 media item + text → one row with type=media and caption (preserves original behaviour).
 *   - 1 media item, no text → one media-only row.
 *   - 2+ media items → text row first (if text), then one row per media item.
 */
export function buildPayloads(
  text: string | null | undefined,
  singleUrl: string | null | undefined,
  singleType: 'image' | 'audio' | 'video' | null | undefined,
  mediaItems: MediaItem[] | null | undefined,
): OutboundPayload[] {
  const items: MediaItem[] =
    mediaItems && mediaItems.length > 0
      ? mediaItems
      : singleUrl && singleType
        ? [{ url: singleUrl, type: singleType }]
        : [];

  if (items.length === 0) {
    return [{ type: 'text', text: text || '' }];
  }

  if (items.length === 1) {
    return [{ type: items[0].type, url: items[0].url, text: text || undefined }];
  }

  const payloads: OutboundPayload[] = [];
  if (text) payloads.push({ type: 'text', text });
  for (const item of items) {
    payloads.push({ type: item.type, url: item.url });
  }
  return payloads;
}
