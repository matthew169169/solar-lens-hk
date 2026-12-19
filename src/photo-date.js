// Read only DateTimeOriginal (the camera's local calendar date). Never turn the
// camera GPS point into an image origin or use file modification time as capture time.
export function captureDate(data) {
  const view = new DataView(data);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return '';
  for (let at = 2; at + 4 <= view.byteLength;) {
    const marker = view.getUint16(at);
    if (marker === 0xffda || marker === 0xffd9 || marker < 0xff00) break;
    const length = view.getUint16(at + 2);
    const end = at + 2 + length;
    if (length < 2 || end > view.byteLength) break;
    if (marker === 0xffe1 && length >= 16 && view.getUint32(at+4) === 0x45786966 &&
        view.getUint16(at+8) === 0) {
      const start = at + 10;
      const order = view.getUint16(start);
      if (order !== 0x4949 && order !== 0x4d4d) return '';
      const u16 = offset => view.getUint16(offset, order === 0x4949);
      const u32 = offset => view.getUint32(offset, order === 0x4949);
      if (u16(start + 2) !== 42) return '';
      function entry(relative, tag, type, size) {
        const dir = start + relative;
        if (relative < 8 || dir + 2 > end) return null;
        const count = u16(dir);
        if (dir + 2 + count * 12 > end) return null;
        for (let i = 0; i < count; i++) {
          const p = dir + 2 + 12 * i;
          if (u16(p) === tag && u16(p + 2) === type && u32(p + 4) === size) return u32(p + 8);
        }
        return null;
      }
      const exif = entry(u32(start + 4), 0x8769, 4, 1);
      const date = exif && entry(exif, 0x9003, 2, 20);
      if (!date || start + date + 20 > end) return '';
      const value = new TextDecoder().decode(new Uint8Array(data, start + date, 10)).replaceAll(':','-');
      if (!/^(19|20)\d\d-\d\d-\d\d$/.test(value)) return '';
      const time = Date.parse(value);
      return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? value : '';
    }
    at = end;
  }
  return '';
}
