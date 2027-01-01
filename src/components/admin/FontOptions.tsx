export type FontChoices = { serif: string[]; sans: string[]; added: string[] };

/** The fonts this site has, as the inside of a <select>. */
export function FontOptions({ fonts }: { fonts: FontChoices }) {
  const groups = [["Added fonts", fonts.added], ["Serif", fonts.serif], ["Sans-serif", fonts.sans]] as const;
  return groups.map(
    ([label, names]) =>
      names.length > 0 && (
        <optgroup key={label} label={label}>
          {names.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </optgroup>
      ),
  );
}
