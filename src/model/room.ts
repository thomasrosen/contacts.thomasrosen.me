/**
 * The address book on the server (one Durable Object per room). Changing it starts a fresh, empty
 * address book; the old room keeps its data (and backups) untouched as an archive.
 * 2026-12-11: fresh start, previous room "main".
 */
export const ROOM = 'adressbuch-2'
