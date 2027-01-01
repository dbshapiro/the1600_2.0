"use client";
import { useState } from "react";
import { iconBtn, LinkIcon, Tip, UnlinkIcon } from "@/components/admin/icons";
import { currentHex, THEME_COLOR_LABEL, THEME_COLORS, usualHex, type ColorChoice, type ColorRole, type Colors, type ColorSlot, type ThemeColors } from "@/lib/homepage/colors";
import { normalizeHex } from "../appearance/theme";

export type ColorScope = "block" | "page";

/** What's in the Colors box. Changes show on the page right away, and are saved with the rest of the draft. */
export function ColorsPanel({
  scope,
  onScope,
  blockName,
  pageName,
  slots,
  colors,
  inherited,
  theme,
  onChange,
}: {
  scope: ColorScope;
  onScope: (scope: ColorScope) => void;
  /** The selected block, or null if there isn't one. */
  blockName: string | null;
  pageName: string;
  slots: ColorSlot[];
  colors: Colors | undefined;
  /** The page's own colors, which a block has until it gets its own. */
  inherited: Colors | undefined;
  theme: ThemeColors;
  onChange: (role: ColorRole, choice: ColorChoice | undefined) => void;
}) {
  const tab = (on: boolean) => `min-w-0 flex-1 truncate px-3 py-1.5 disabled:text-neutral-400 ${on ? "bg-neutral-900 text-white" : "bg-white enabled:hover:bg-neutral-100"}`;
  return (
    <div className="space-y-4 pb-5">
      <div role="group" aria-label="What to color" className="flex overflow-hidden rounded border border-neutral-300">
        <button type="button" aria-pressed={scope === "block"} disabled={!blockName} onClick={() => onScope("block")} className={`${tab(scope === "block")} border-r border-neutral-300`}>
          {blockName ?? "Nothing selected"}
        </button>
        <button type="button" aria-pressed={scope === "page"} onClick={() => onScope("page")} className={tab(scope === "page")}>
          Whole {pageName}
        </button>
      </div>
      <p className="text-xs text-neutral-500">
        {scope === "page" ? "Blocks with their own colors keep them. " : ""}To color something else, click the page, then click what you want.
      </p>
      <ul className="divide-y divide-neutral-200">
        {slots.map((slot) => (
          <Slot
            key={`${scope}-${blockName}-${slot.role}`}
            slot={slot}
            choice={colors?.[slot.role]}
            usual={usualHex(slot, inherited, theme)}
            theme={theme}
            onChange={(choice) => onChange(slot.role, choice)}
          />
        ))}
      </ul>
    </div>
  );
}

function Slot({
  slot,
  choice,
  usual,
  theme,
  onChange,
}: {
  slot: ColorSlot;
  choice: ColorChoice | undefined;
  usual: string;
  theme: ThemeColors;
  onChange: (choice: ColorChoice | undefined) => void;
}) {
  const hex = (choice ? currentHex(choice, theme) : usual).toLowerCase();
  const picked = choice?.theme;
  const linked = !!picked && !!choice.linked;
  return (
    <li className="py-3 first:pt-0 last:pb-0" role="group" aria-label={slot.label}>
      <div className="mb-2 flex min-h-5 items-baseline justify-between gap-3">
        <span className="font-medium">{slot.label}</span>
        {choice ? (
          <button type="button" onClick={() => onChange(undefined)} className="text-xs text-neutral-600 underline hover:text-neutral-900">
            Use the usual color
          </button>
        ) : (
          <span className="text-xs text-neutral-500">Usual color</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex gap-1.5" role="group" aria-label="Theme colors">
          {THEME_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Theme color: ${THEME_COLOR_LABEL[c]}`}
              aria-pressed={picked === c}
              // Picking another theme color keeps the link the way it was left. A first pick is linked.
              onClick={() => onChange({ hex: theme[c].toLowerCase(), theme: c, linked: picked ? linked : true })}
              className={`has-tip relative size-7 rounded-full border border-neutral-400 outline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-600 ${picked === c ? "ring-2 ring-neutral-900 ring-offset-2" : "hover:scale-110"}`}
              style={{ background: theme[c] }}
            >
              <Tip>{THEME_COLOR_LABEL[c]}</Tip>
            </button>
          ))}
        </div>
        {picked && (
          <button
            type="button"
            aria-label="Link to the theme color"
            aria-pressed={linked}
            // Unlinking keeps the color showing now. Linking again goes back to following the theme.
            onClick={() => onChange({ hex: theme[picked].toLowerCase(), theme: picked, linked: !linked })}
            className={`${iconBtn} ${linked ? "bg-blue-50 text-blue-700 hover:bg-blue-100" : "hover:bg-neutral-200 hover:text-neutral-900"}`}
          >
            {linked ? <LinkIcon /> : <UnlinkIcon />}
            <Tip>{linked ? "Linked to the theme" : "Not linked"}</Tip>
          </button>
        )}
        <Custom hex={hex} active={!!choice && !picked} onChange={(h) => onChange({ hex: h })} />
      </div>
      {picked && (
        <p className="mt-2 text-xs text-neutral-500">
          {linked ? `Changes whenever the theme’s ${THEME_COLOR_LABEL[picked]} color does.` : `Stays ${hex}, even if the theme changes.`}
        </p>
      )}
    </li>
  );
}

/** Any color: the browser's own color picker, or a code typed in. */
function Custom({ hex, active, onChange }: { hex: string; active: boolean; onChange: (hex: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null); // null when not typing
  const invalid = typed !== null && !normalizeHex(typed);
  return (
    <div className={`flex items-center gap-1.5 rounded p-1 ${active ? "ring-2 ring-neutral-900" : ""}`}>
      <input
        type="color"
        aria-label="Custom color"
        title="Custom color"
        value={hex}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-9 cursor-pointer rounded border border-neutral-300 bg-white p-0.5"
      />
      <input
        aria-label="Custom color code"
        aria-invalid={invalid}
        value={typed ?? hex}
        maxLength={7}
        spellCheck={false}
        onChange={(e) => {
          setTyped(e.target.value);
          const h = normalizeHex(e.target.value);
          // Wait for all six digits, or "#abc" would be taken on the way to "#abcdef".
          if (h && e.target.value.replace("#", "").trim().length === 6) onChange(h);
        }}
        onBlur={() => {
          const h = typed !== null && normalizeHex(typed);
          if (h && h !== hex) onChange(h);
          setTyped(null);
        }}
        className={`w-20 rounded border px-1.5 py-1 font-mono text-xs ${invalid ? "border-red-500" : "border-neutral-300"}`}
      />
    </div>
  );
}
