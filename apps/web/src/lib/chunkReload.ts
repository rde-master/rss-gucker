export const RELOAD_KEY = 'rssg-chunk-reload';

/** Nach erfolgreichem Laden die Sperre für den automatischen Neuladeversuch aufheben. */
export function clearChunkReloadFlag(): void {
  try {
    sessionStorage.removeItem(RELOAD_KEY);
  } catch {
    /* ohne Speicher nichts zu tun */
  }
}
