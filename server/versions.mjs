// Which saved versions to let go, so the server's history reaches back far instead of only covering the last hour of
// edits (found in a review, 2026-11-05: a version per save, about every second while you edit, filled the 500 places
// in a single session). Every version of the last day stays; older ones: the last of each hour, and after two weeks
// the last of each day.
//   rows: [{ id, saved_at (ISO) }] newest first; now: a time in ms. Returns the ids to delete.
const DAY = 864e5;
export function versionsToDrop(rows, now) {
  const seen = new Set(), drop = [];
  for (const r of rows) {
    const t = Date.parse(r.saved_at);
    if (!Number.isFinite(t) || now - t <= DAY) continue;
    const key = now - t > 14 * DAY ? 'd' + r.saved_at.slice(0, 10) : 'h' + r.saved_at.slice(0, 13);
    if (seen.has(key)) drop.push(r.id); else seen.add(key);
  }
  return drop;
}
