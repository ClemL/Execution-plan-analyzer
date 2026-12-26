/**
 * Changelog and build times in US Eastern time, to the minute: "Nov 24, 2026,
 * 11:16 PM EST" (EDT in summer). public/updates.txt keeps its UTC stamps, so
 * entries stay sortable and the format the working agreement names; only what
 * a reader sees is converted.
 */
const EASTERN = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

/** "2026-11-25T04:16:00Z", "2026-11-25T04:16:03.512Z" or "2026-11-25 04:16 UTC". */
const STAMP = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z| UTC)$/;

/** A UTC stamp in Eastern time to the minute; anything unreadable comes back as it was. */
export function easternTime(stamp: string): string {
  const [, day, minute] = STAMP.exec(stamp.trim()) ?? [];
  if (!day || !minute) return stamp;
  const date = new Date(`${day}T${minute}:00Z`);
  return Number.isNaN(date.getTime()) ? stamp : EASTERN.format(date);
}

/** A changelog line, "<UTC stamp> - text", with its stamp in Eastern time; other lines unchanged. */
export function formatChangelogEntry(line: string): string {
  const [, stamp, text] = /^(\S+)\s+-\s+(.*)$/.exec(line) ?? [];
  if (!stamp || text === undefined) return line;
  const when = easternTime(stamp);
  return when === stamp ? line : `${when} - ${text}`;
}
