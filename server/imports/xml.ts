/** Just enough XML for the files of banks: elements, attributes and text, without namespaces and DTDs. */
import { Refused } from "../household/fields.ts";

export interface Element {
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: Element[];
  text: string;
}

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const plain = (s: string) =>
  s.replace(
    /&(?:#(\d+)|#x([\da-f]+)|(\w+));/giu,
    (whole, dec?: string, hex?: string, name?: string) => {
      if (name) return NAMED[name] ?? whole;
      const code = dec ? Number(dec) : Number.parseInt(hex as string, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    },
  );
const bare = (name: string) => name.slice(name.indexOf(":") + 1);

/** The first element of the file; refuses what is not well formed. */
export function parseXml(text: string): Element | undefined {
  const broken = () => new Refused("file-broken", "content");
  const top: Element = { name: "", attributes: {}, children: [], text: "" };
  const open: Element[] = [top];
  let at = 0;
  const skip = (from: number, end: string) => {
    const to = text.indexOf(end, from);
    if (to < 0) throw broken();
    at = to + end.length;
    return text.slice(from, to);
  };
  while (at < text.length) {
    const here = open[open.length - 1] as Element;
    const next = text.indexOf("<", at);
    if (next < 0) break;
    here.text += plain(text.slice(at, next));
    if (text.startsWith("<!--", next)) skip(next + 4, "-->");
    else if (text.startsWith("<![CDATA[", next)) here.text += skip(next + 9, "]]>");
    else if (text.startsWith("<?", next)) skip(next + 2, "?>");
    else if (text.startsWith("<!", next)) throw broken();
    else if (text[next + 1] === "/") {
      if (open.length < 2 || bare(skip(next + 2, ">").trim()) !== here.name) throw broken();
      open.pop();
    } else {
      const tag = skip(next + 1, ">");
      const name = /^[^\s/]+/u.exec(tag)?.[0];
      if (!name || open.length > 100) throw broken();
      const attributes: Record<string, string> = {};
      for (const m of tag.slice(name.length).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu))
        attributes[bare(m[1] as string)] = plain(m[2] ?? m[3] ?? "");
      const element: Element = { name: bare(name), attributes, children: [], text: "" };
      here.children.push(element);
      if (!tag.endsWith("/")) open.push(element);
    }
  }
  if (open.length > 1) throw broken();
  return top.children[0];
}

export const children = (e: Element | undefined, name: string) =>
  e?.children.filter((c) => c.name === name) ?? [];
export const child = (e: Element | undefined, name: string) =>
  e?.children.find((c) => c.name === name);
export const textAt = (e: Element | undefined, ...path: string[]) =>
  path.reduce(child, e)?.text.trim() ?? "";
