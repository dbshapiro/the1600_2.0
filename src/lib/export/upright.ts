import "server-only";

/**
 * Phones often save a photo sideways plus a hidden "turn me" note (the EXIF
 * orientation). Browsers obey it; PDF makers and some word processors don't.
 * This returns the photo actually turned the right way up.
 */
export async function upright(data: Uint8Array): Promise<Uint8Array> {
  const orientation = jpegOrientation(data);
  if (![3, 6, 8].includes(orientation)) return data; // the others are mirror images, which cameras don't make
  const mupdf = await import("mupdf");
  const image = new mupdf.Image(data);
  const [w, h] = [image.getWidth(), image.getHeight()];
  const [W, H] = orientation === 3 ? [w, h] : [h, w];
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, W, H], false);
  try {
    pixmap.clear(255);
    const device = new mupdf.DrawDevice(mupdf.Matrix.identity, pixmap);
    // Where the image's right edge, bottom edge and top-left corner end up.
    const turn = { 3: [-w, 0, 0, -h, w, h], 6: [0, w, -h, 0, h, 0], 8: [0, -w, h, 0, 0, w] }[orientation] as [number, number, number, number, number, number];
    device.fillImage(image, turn, 1);
    device.close();
    return pixmap.asJPEG(90).slice();
  } finally {
    pixmap.destroy();
    image.destroy();
  }
}

/** The EXIF orientation number, 1 (normal) if there isn't one. */
export function jpegOrientation(d: Uint8Array): number {
  if (d[0] !== 0xff || d[1] !== 0xd8) return 1;
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  try {
    for (let i = 2; d[i] === 0xff && d[i + 1] !== 0xda; i += 2 + v.getUint16(i + 2)) {
      if (d[i + 1] !== 0xe1 || v.getUint32(i + 4) !== 0x45786966) continue; // "Exif"
      const tiff = i + 10;
      const little = v.getUint16(tiff) === 0x4949;
      const ifd = tiff + v.getUint32(tiff + 4, little);
      for (let n = 0; n < v.getUint16(ifd, little); n++) {
        const entry = ifd + 2 + n * 12;
        if (v.getUint16(entry, little) === 0x0112) return v.getUint16(entry + 8, little);
      }
    }
  } catch {
    // cut-off or unusual header: treat as normal
  }
  return 1;
}
