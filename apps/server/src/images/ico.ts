/**
 * Liest aus einer ICO-Datei das größte eingebettete PNG (übliches Format moderner
 * Favicons). BMP-Einträge werden nicht unterstützt; dann gibt es kein Icon.
 */
export function extractPngFromIco(buf: Uint8Array): Uint8Array | null {
  if (buf.length < 6) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) return null;
  const count = view.getUint16(4, true);
  let best: { size: number; offset: number; length: number } | null = null;
  for (let i = 0; i < count; i++) {
    const base = 6 + i * 16;
    if (base + 16 > buf.length) break;
    const width = buf[base] || 256;
    const length = view.getUint32(base + 8, true);
    const offset = view.getUint32(base + 12, true);
    if (offset + length > buf.length || length < 8) continue;
    const isPng =
      buf[offset] === 0x89 &&
      buf[offset + 1] === 0x50 &&
      buf[offset + 2] === 0x4e &&
      buf[offset + 3] === 0x47;
    if (isPng && (!best || width > best.size)) best = { size: width, offset, length };
  }
  return best ? buf.subarray(best.offset, best.offset + best.length) : null;
}
