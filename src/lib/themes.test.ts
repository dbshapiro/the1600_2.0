import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { activeTheme } from "@/app/admin/(panel)/appearance/theme";
import { planThemes, type ThemeRow } from "./export/restore-themes";
import { themeVars } from "./theme-vars";
import { DEFAULT_THEME, themeName } from "./themes";

const row = (id: string, name: string, changes: object = {}): ThemeRow => ({ id, name, ...DEFAULT_THEME, createdAt: new Date(0), ...changes });
const names = (rows: ThemeRow[]) => rows.map((t) => `${t.id}=${t.name}`);

it("tidies theme names and refuses blank or long ones", () => {
  expect(themeName.parse('  Spirit\n "Week" <b> 🎉 ')).toBe('Spirit "Week" <b> 🎉');
  for (const bad of ["", "   ", "\u200b", "x".repeat(61), 5]) expect(themeName.safeParse(bad).success).toBe(false);
});

it("highlights the clicked theme when two look the same, and none when it can't tell", () => {
  const themes = [row("a", "A"), row("b", "B"), row("c", "C", { colorBg: "#000000" })];
  expect(activeTheme(themes, DEFAULT_THEME, "b")?.id).toBe("b");
  expect(activeTheme(themes, DEFAULT_THEME, null)).toBeNull();
  expect(activeTheme(themes, { ...DEFAULT_THEME, colorBg: "#000000" }, "b")?.id).toBe("c");
});

describe("restoring themes from a backup", () => {
  it("changes nothing for backups from before themes existed", () => {
    expect(planThemes(null, [row("a", "A")], true)).toEqual({ create: [], update: [], alreadyThere: 0, notes: [] });
  });

  it("only adds to a site in use, renaming when a name is taken", () => {
    const plan = planThemes([row("a", "Changed"), row("b", "navy"), row("c", "New")], [row("a", "A"), row("z", "Navy"), row("y", "Navy 2")], false);
    expect(names(plan.create)).toEqual(["b=navy 3", "c=New"]);
    expect(plan.update).toEqual([]);
    expect(plan.alreadyThere).toBe(1);
    expect(plan.notes).toHaveLength(1);
  });

  it("lets the backup's names and values win on a new site, without deleting any theme", () => {
    const plan = planThemes([row("a", "B"), row("b", "A", { colorBg: "#000000" }), row("mine", "C")], [row("a", "A"), row("b", "B"), row("c", "C")], true);
    expect(names(plan.update)).toEqual(["a=B", "b=A", "c=C 2"]);
    expect(plan.update[1].colorBg).toBe("#000000");
    expect(names(plan.create)).toEqual(["mine=C"]);
  });

  it("leaves out themes that could break or attack the site", () => {
    const evil = [
      row("a", "Bad font", { headingFont: 'Inter";}</style><script>alert(1)</script>' }),
      row("b", "Bad color", { colorBg: "red;}body{display:none" }),
      row("c", ""),
      row("../d", "Bad id"),
      null,
      "text",
    ];
    for (const fresh of [true, false]) {
      const plan = planThemes([...evil, row("ok", "Fine")], [], fresh);
      expect(names(plan.create)).toEqual(["ok=Fine"]);
      expect(plan.notes).toHaveLength(evil.length);
    }
    expect(planThemes({ not: "a list" }, [], true).create).toEqual([]);
  });

  it("keeps made-up names within the length limit", () => {
    const long = "x".repeat(60);
    expect(planThemes([row("b", long)], [row("a", long)], false).create[0].name).toBe("x".repeat(58) + " 2");
  });
});

it("starts new sites with a Default theme that matches Reset to defaults", () => {
  const sql = readFileSync("prisma/migrations/20261230200000_themes/migration.sql", "utf8");
  const line = sql.split("\n").find((l) => l.includes("'theme-default'"))!;
  expect([...line.matchAll(/'([^']*)'/g)].map((m) => m[1]).slice(3, 12)).toEqual(Object.values(DEFAULT_THEME));
});

it("never puts anything but a hex color or a plain font name into the CSS", () => {
  const vars = themeVars({ ...DEFAULT_THEME, colorBg: "red;}body{display:none", headingFont: 'X"}</style>' });
  expect(vars["--c-bg"]).toBe("#000000");
  expect(vars["--f-heading"]).toBe("Georgia, serif");
  expect(themeVars({ ...DEFAULT_THEME, bodyFont: "Lora" })["--f-body"]).toBe('"Lora", Georgia, serif');
});
