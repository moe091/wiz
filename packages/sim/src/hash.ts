/** FNV-1a over the bytes of an int32 array. Used to compare states across peers and engines. */
export function hashInt32(data: Int32Array, seed = 0x811c9dc5): number {
  let h = seed | 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i]!;
    h = Math.imul(h ^ (v & 0xff), 0x01000193);
    h = Math.imul(h ^ ((v >>> 8) & 0xff), 0x01000193);
    h = Math.imul(h ^ ((v >>> 16) & 0xff), 0x01000193);
    h = Math.imul(h ^ (v >>> 24), 0x01000193);
  }
  return h >>> 0;
}
