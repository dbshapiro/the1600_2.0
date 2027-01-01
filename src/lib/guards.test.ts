import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Every way into the admin has to check who's asking, for itself. Hiding a link isn't enough,
// and neither is the check in the admin layout: Next can run a page or an action without it.
// If this fails, add `await requireAdmin()` (pages, actions) or `getAdminOrNull()` (API routes).
const files = (pattern: string) => globSync(pattern).map((path) => ({ path, code: readFileSync(path, "utf8") }));

it("checks who's asking on every admin page and preview", () => {
  const pages = [...files("src/app/admin/(panel)/**/page.tsx"), ...files("src/app/**/preview/**/page.tsx")];
  expect(pages.length).toBeGreaterThan(20);
  const open = pages.filter((p) => !/await (requireAdmin|getAdminOrNull)\(/.test(p.code)).map((p) => p.path);
  expect(open).toEqual(["src/app/admin/(panel)/settings/page.tsx"]); // only sends people on to another page
});

it("checks who's asking in every server action", () => {
  const open: string[] = [];
  let count = 0;
  for (const { path, code } of files("src/**/*.ts").filter((f) => /^"use server"/m.test(f.code))) {
    for (const body of code.split(/^export async function /m).slice(1)) {
      count++;
      if (!/await requireAdmin\(/.test(body)) open.push(`${path}: ${body.split("(")[0]}`);
    }
  }
  expect(count).toBeGreaterThan(40);
  expect(open).toEqual([]);
});

it("checks who's asking in every admin API route", () => {
  const open: string[] = [];
  const routes = files("src/app/api/admin/**/route.ts");
  expect(routes.length).toBeGreaterThan(10);
  for (const { path, code } of routes)
    for (const body of code.split(/^export async function /m).slice(1)) if (!/await getAdminOrNull\(/.test(body)) open.push(`${path}: ${body.split("(")[0]}`);
  expect(open).toEqual([]);
});
