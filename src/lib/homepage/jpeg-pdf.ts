/**
 * A one-page PDF holding one JPEG. PDFs can contain JPEG files as they are, so
 * this only writes the few lines around it and needs no PDF library.
 * `pageWidth` and `pageHeight` are in CSS pixels.
 */
export function jpegToPdf(jpeg: Uint8Array, imageWidth: number, imageHeight: number, pageWidth: number, pageHeight: number): Uint8Array<ArrayBuffer> {
  // PDF measures in points (96 px = 72 pt), and no side may be over 14,400.
  const scale = Math.min(0.75, 14_400 / pageHeight);
  const [w, h] = [pageWidth * scale, pageHeight * scale].map((n) => n.toFixed(2));
  const draw = `q ${w} 0 0 ${h} 0 0 cm /Page Do Q`;

  const parts: Uint8Array[] = [];
  let size = 0;
  const add = (data: string | Uint8Array) => {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    parts.push(bytes);
    size += bytes.length;
  };
  const offsets: number[] = [];
  const object = (dict: string, stream?: string | Uint8Array) => {
    offsets.push(size);
    add(`${offsets.length} 0 obj\n${dict}\n`);
    if (stream) {
      add("stream\n");
      add(stream);
      add("\nendstream\n");
    }
    add("endobj\n");
  };

  add("%PDF-1.4\n");
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Page 5 0 R >> >> /Contents 4 0 R >>`);
  object(`<< /Length ${draw.length} >>`, draw);
  object(
    `<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`,
    jpeg,
  );
  // The table at the end says at which byte each object starts.
  const table = size;
  add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);

  const pdf = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    pdf.set(p, at);
    at += p.length;
  }
  return pdf;
}
