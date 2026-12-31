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
