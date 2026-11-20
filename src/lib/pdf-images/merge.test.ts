import { describe, expect, it } from "vitest";
import { appendImages, bodyHasImage, embeddedId, mergeEmbeddedPage, removeImagesBySrc, type FoundImage } from "./merge";
import type { PdfImageEntry } from "./types";

const box = (x: number, y: number, w = 100, h = 50) => ({ x, y, w, h });
const found = (hash: string, page: number, y = 0, url = `/u/${hash}.jpg`): FoundImage => ({
  hash,
  url,
  width: 800,
  height: 400,
  mime: "image/jpeg",
  bytes: 1000,
  small: false,
  cropped: false,
  placements: [{ page, bbox: box(10, y), visibleBbox: box(10, y) }],
});

describe("mergeEmbeddedPage", () => {
  it("adds new images with stable ids and keeps foreign entries", () => {
    const legacy = { id: "old1", page: 1, url: "/u/old.jpg", width: 10, height: 10 };
    const { images, removedUrls } = mergeEmbeddedPage([legacy], 1, [found("aaa", 1, 300), found("bbb", 1, 100)]);
    expect(removedUrls).toEqual([]);
    expect(images[0]).toBe(legacy);
    const mine = images.slice(1) as PdfImageEntry[];
    expect(mine.map((e) => e.id)).toEqual([embeddedId("bbb"), embeddedId("aaa")]); // sorted by position
    expect(mine[0]).toMatchObject({ kind: "embedded", sourceHash: "bbb", page: 1, url: "/u/bbb.jpg" });
  });

  it("is idempotent: re-running a page keeps ids, URLs and send history", () => {
    const first = mergeEmbeddedPage([], 2, [found("aaa", 2)]).images as PdfImageEntry[];
    first[0].sentTo = [{ target: "item", mode: "main", itemId: "i1", title: "T", mediaId: "m", mediaUrl: "/m", at: "now" }];
    const again = mergeEmbeddedPage(first, 2, [found("aaa", 2, 0, "/u/NEW.jpg")]);
    const e = again.images[0] as PdfImageEntry;
    expect(again.images).toHaveLength(1);
    expect(e.url).toBe("/u/aaa.jpg");
    expect(e.sentTo).toHaveLength(1);
    expect(e.placements).toHaveLength(1);
  });

  it("dedupes across pages and removes images no longer on a page", () => {
    let images = mergeEmbeddedPage([], 1, [found("aaa", 1), found("gone", 1, 200)]).images;
    images = mergeEmbeddedPage(images, 3, [found("aaa", 3)]).images;
    let e = (images as PdfImageEntry[]).find((x) => x.sourceHash === "aaa")!;
    expect(e.placements!.map((p) => p.page)).toEqual([1, 3]);
    expect(e.page).toBe(1);

    const res = mergeEmbeddedPage(images, 1, [found("aaa", 1)]);
    expect(res.removedUrls).toEqual(["/u/gone.jpg"]);
    e = (res.images as PdfImageEntry[]).find((x) => x.sourceHash === "aaa")!;
    expect(e.placements).toHaveLength(2);
  });

  it("leaves region captures alone", () => {
    const region = {
      id: "reg_1",
      kind: "region",
      page: 1,
      url: "/u/r.jpg",
      width: 1,
      height: 1,
      sourceHash: "r",
      mime: "image/jpeg",
      bytes: 1,
      createdAt: "x",
    } satisfies PdfImageEntry;
    const res = mergeEmbeddedPage([region], 1, []);
    expect(res.images).toEqual([region]);
    expect(res.removedUrls).toEqual([]);
  });
});

describe("article body helpers", () => {
  const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }] };

  it("appends image nodes after existing content", () => {
    const out = appendImages(doc, ["/a.jpg", "/b.jpg"]);
    expect(out.content).toHaveLength(3);
    expect(out.content![0]).toEqual(doc.content[0]);
    expect(out.content![2]).toEqual({ type: "image", attrs: { src: "/b.jpg", alt: "", title: null } });
    expect(doc.content).toHaveLength(1); // input not mutated
  });

  it("handles a missing or empty body", () => {
    expect(appendImages(null, ["/a.jpg"]).content).toHaveLength(1);
    expect(appendImages({ type: "doc", content: [{ type: "paragraph" }] }, ["/a.jpg"]).content).toEqual([
      { type: "image", attrs: { src: "/a.jpg", alt: "", title: null } },
    ]);
  });

  it("removes images by src and reports presence", () => {
    const withImgs = appendImages(doc, ["/a.jpg", "/b.jpg", "/a.jpg"]);
    expect(bodyHasImage(withImgs, "/a.jpg")).toBe(true);
    const { doc: out, removed } = removeImagesBySrc(withImgs, "/a.jpg");
    expect(removed).toBe(2);
    expect(bodyHasImage(out, "/a.jpg")).toBe(false);
    expect(bodyHasImage(out, "/b.jpg")).toBe(true);
    expect(removeImagesBySrc(appendImages(null, ["/x"]), "/x").doc).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });
});
