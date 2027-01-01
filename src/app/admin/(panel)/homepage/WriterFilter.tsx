"use client";
import { useId, useState } from "react";
import { plain } from "@/components/admin/ArticleSearch";
import type { FilterChoice } from "./picker-actions";

const ALL: FilterChoice = { id: "", label: "All writers" };

/**
 * Choose one writer by typing part of a name: a "combobox", a text box with a
 * list under it. (OrderedPicker in Pickers.tsx is for building a byline, with
 * several writers in order.) Arrow keys move, Enter chooses, Escape closes the list.
 */
export function WriterFilter({
  id,
  writers,
  value,
  onChange,
  className,
}: {
  id: string;
  writers: FilterChoice[];
  value: string;
  onChange: (id: string) => void;
  className: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  // What's being typed, or null when nobody is typing and the box shows the chosen writer.
  const [text, setText] = useState<string | null>(null);
  const [active, setActive] = useState(0); // the highlighted row

  const chosen = writers.find((w) => w.id === value);
  const words = plain(text ?? "").split(/\s+/).filter(Boolean);
  const options = words.length ? writers.filter((w) => words.every((word) => plain(w.label).includes(word))) : [ALL, ...writers];

  function show() {
    setActive(Math.max(0, options.findIndex((o) => o.id === value)));
    setOpen(true);
  }
  function close() {
    setOpen(false);
    setText(null);
  }
  function choose(option: FilterChoice | undefined) {
    if (!option) return;
    onChange(option.id);
    close();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return show();
      setActive((a) => Math.min(Math.max(a + (e.key === "ArrowDown" ? 1 : -1), 0), Math.max(options.length - 1, 0)));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault(); // close only this list, not the whole pop-out
      close();
    }
  }

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder={open ? "Type a name…" : ALL.label}
        value={text ?? chosen?.label ?? ""}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onClick={(e) => {
          if (open) return;
          e.currentTarget.select(); // so typing replaces the chosen name
          show();
        }}
        onBlur={() => {
          if (text?.trim() === "") onChange(""); // the name was deleted
          close();
        }}
        onKeyDown={onKeyDown}
        className={className}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Writers"
          onMouseDown={(e) => e.preventDefault()} // keep the keyboard in the text box
          className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded border border-neutral-300 bg-white py-1 shadow-lg"
        >
          {options.map((o, i) => (
            <li
              key={o.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.id === value}
              ref={i === active ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
              onClick={() => choose(o)}
              className={`cursor-pointer px-2 py-1 hover:bg-neutral-100 ${i === active ? "bg-neutral-100" : ""} ${o.id === value ? "font-medium" : ""}`}
            >
              {o.label}
            </li>
          ))}
          {options.length === 0 && <li className="px-2 py-1 text-neutral-500">No writers match.</li>}
        </ul>
      )}
    </div>
  );
}
