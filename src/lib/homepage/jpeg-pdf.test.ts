import { expect, it } from "vitest";
import { jpegToPdf } from "./jpeg-pdf";

it("makes a PDF that opens, with one page showing the picture", async () => {
  const mupdf = await import("mupdf");
  // An 8×4 black picture.
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 8, 4], false);
  pix.clear(0);
  const pdf = jpegToPdf(pix.asJPEG(90, false), 8, 4, 1200, 600);

  const doc = mupdf.Document.openDocument(pdf, "application/pdf");
  expect(doc.countPages()).toBe(1);
  const page = doc.loadPage(0);
  expect(page.getBounds()).toEqual([0, 0, 900, 450]);
  const drawn = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, false, true);
  expect(drawn.getPixels()[drawn.getWidth() * 200 + 400]).toBeLessThan(10);
  expect((doc as InstanceType<typeof mupdf.PDFDocument>).wasRepaired()).toBe(false);
});
