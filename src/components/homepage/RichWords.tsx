import Link from "next/link";
import { segments, type Mark } from "@/lib/homepage/rich";

/** A text block's words, with their bold, italic, underline and links. */
export function RichWords({ text, marks }: { text: string; marks?: Mark[] }) {
  return segments(text, marks).map(({ text: words, bold, italic, underline, href }, i) => {
    let node: React.ReactNode = words;
    if (bold) node = <strong>{node}</strong>;
    if (italic) node = <em>{node}</em>;
    if (underline) node = <u>{node}</u>;
    if (href) {
      const look = "text-accent underline underline-offset-2";
      node = href.startsWith("/") ? <Link href={href} className={look}>{node}</Link> : <a href={href} className={look}>{node}</a>;
    }
    return <span key={i}>{node}</span>;
  });
}
