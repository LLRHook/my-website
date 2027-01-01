/**
 * Deterministic, tokenizer-aware CSS minifier for build-time inlining.
 * Preserves string literals, `@media ... and (...)`, `calc(...)`, and descendant
 * pseudo-class selectors (never strips whitespace before `:`).
 */
export function minifyCss(input) {
  const tokens = [];
  let i = 0;
  let codeStart = 0;

  const pushCode = (end) => {
    if (end > codeStart) tokens.push({ type: "code", text: input.slice(codeStart, end) });
  };

  while (i < input.length) {
    const ch = input[i];
    if (ch === '"' || ch === "'") {
      pushCode(i);
      const quote = ch;
      let j = i + 1;
      while (j < input.length) {
        if (input[j] === "\\" && j + 1 < input.length) {
          j += 2;
        } else if (input[j] === quote) {
          j++;
          break;
        } else {
          j++;
        }
      }
      tokens.push({ type: "string", text: input.slice(i, j) });
      i = j;
      codeStart = i;
    } else if (ch === "/" && input[i + 1] === "*") {
      pushCode(i);
      const close = input.indexOf("*/", i + 2);
      i = close === -1 ? input.length : close + 2;
      codeStart = i;
    } else {
      i++;
    }
  }
  pushCode(input.length);

  // Merge adjacent code tokens (e.g. separated only by a stripped comment).
  const merged = [];
  for (const token of tokens) {
    const prev = merged[merged.length - 1];
    if (token.type === "code" && prev && prev.type === "code") {
      prev.text += ` ${token.text}`;
    } else {
      merged.push(token);
    }
  }

  let out = "";
  for (let idx = 0; idx < merged.length; idx++) {
    const token = merged[idx];
    if (token.type === "string") {
      out += token.text;
      continue;
    }
    let text = token.text
      .replace(/[\r\n\t ]+/g, " ")
      .replace(/ ?([{}:;,>]) ?/g, (match, punct, offset, full) => {
        // Never drop a space before `:` — preserves descendant pseudo-classes like `.nav :focus`.
        if (punct === ":") return match.startsWith(" ") ? " :" : ":";
        // Keep trailing space when `}`/`{` etc. isn't adjacent? No, whitespace around `{};,>` is always safe to strip.
        void offset;
        void full;
        return punct;
      })
      .replace(/;}/g, "}");
    if (idx === 0) text = text.trimStart();
    if (idx === merged.length - 1) text = text.trimEnd();
    out += text;
  }

  return out;
}

/**
 * Standalone @routes comments mark complete rule groups, never selectors.
 * A star restores shared styling, also used for the 404. Preserve cascade order.
 * @param {string} input
 * @param {string[]} paths
 * @returns {Record<string, string>}
 */
export function pageStyles(input, paths) {
  const lines = new Map(["", ...paths].map(path => [path, []]));
  let group = [...lines.keys()];
  for (const line of input.split(/\r?\n/)) {
    if (line.trimStart().startsWith("/* @routes")) {
      const match = /^\/\* @routes (\*|\/[\w/-]*(?: \/[\w/-]*)*) \*\/$/.exec(line.trim());
      if (!match) throw new Error(`Malformed CSS route marker: ${line}`);
      group = match[1] === "*" ? [...lines.keys()] : match[1].split(" ");
      for (const path of group) {
        if (!lines.has(path)) throw new Error(`Unknown CSS route: ${path}`);
      }
    } else {
      for (const path of group) lines.get(path).push(line);
    }
  }
  return Object.fromEntries([...lines].map(([path, content]) => {
    const css = minifyCss(content.join("\n").trim());
    if (!css || css.includes("</")) throw new Error(`Invalid inline CSS for ${path || "404"}`);
    return [path, css];
  }));
}
