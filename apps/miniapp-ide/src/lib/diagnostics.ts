/**
 * Lightweight live syntax checks for the three WXML languages.
 *
 * The real build is WeChat's own developer toolchain (`wcc`/`wcsc` run by
 * `sidecar/build.ts` and by the server package). The editor still wants fast
 * markers while typing, so this module checks only the structural mistakes a
 * person makes: an unclosed tag, interpolation or block, a broken string. It is
 * deliberately not a second compiler: a construct it cannot parse is left to
 * the build, which is the only authority.
 */

export type DiagnosticSeverity = "error" | "warning";

export interface Diagnostic {
  code: string;
  message: string;
  file: string;
  line: number;
  column: number;
  severity?: DiagnosticSeverity;
}

interface Point {
  line: number;
  column: number;
}

/** Convert a UTF-16 offset into a 1-based line/column pair. */
function pointAt(source: string, offset: number): Point {
  let line = 1;
  let column = 1;
  for (let index = 0; index < offset && index < source.length; index += 1) {
    if (source[index] === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

function make(
  code: string,
  message: string,
  file: string,
  source: string,
  offset: number,
): Diagnostic {
  const point = pointAt(source, offset);
  return { code, message, file, line: point.line, column: point.column };
}

/** WXML tags that never take a closing tag. */
const VOID_TAGS = new Set(["input", "image", "icon", "progress", "slider", "switch"]);

/**
 * Check tag balance and `{{ }}` interpolation.
 *
 * Unknown tags are treated as custom components, so this pass never reports a
 * missing `usingComponents` entry; the build owns that.
 */
export function lintWxml(source: string, file: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const stack: { name: string; offset: number }[] = [];
  let index = 0;

  while (index < source.length) {
    const open = source.indexOf("<", index);
    if (open === -1) break;
    if (source.startsWith("<!--", open)) {
      const end = source.indexOf("-->", open + 4);
      if (end === -1) {
        diagnostics.push(
          make("WXML_COMMENT_UNCLOSED", "The comment is not closed.", file, source, open),
        );
        break;
      }
      index = end + 3;
      continue;
    }
    const close = source.indexOf(">", open + 1);
    if (close === -1) {
      diagnostics.push(
        make("WXML_TAG_UNCLOSED", "The tag is not closed with `>`.", file, source, open),
      );
      break;
    }
    const raw = source.slice(open + 1, close);
    const closing = raw.startsWith("/");
    const selfClosing = raw.endsWith("/");
    const name = /^\s*\/?\s*([a-zA-Z][\w-]*)/.exec(raw)?.[1];
    if (name) {
      if (closing) {
        const top = stack.pop();
        if (!top) {
          diagnostics.push(
            make(
              "WXML_TAG_UNEXPECTED_CLOSE",
              `</${name}> closes no open tag.`,
              file,
              source,
              open,
            ),
          );
        } else if (top.name !== name) {
          diagnostics.push(
            make(
              "WXML_TAG_MISMATCH",
              `</${name}> closes <${top.name}>.`,
              file,
              source,
              open,
            ),
          );
        }
      } else if (!selfClosing && !VOID_TAGS.has(name)) {
        stack.push({ name, offset: open });
      }
    }
    index = close + 1;
  }

  for (const entry of stack) {
    diagnostics.push(
      make(
        "WXML_TAG_UNCLOSED",
        `<${entry.name}> is not closed.`,
        file,
        source,
        entry.offset,
      ),
    );
  }

  let interpolation = 0;
  for (let offset = 0; offset < source.length; offset += 1) {
    if (source.startsWith("{{", offset)) {
      interpolation += 1;
    } else if (source.startsWith("}}", offset)) {
      if (interpolation === 0) {
        diagnostics.push(
          make("WXML_INTERPOLATION_UNEXPECTED", "`}}` closes no `{{`.", file, source, offset),
        );
      } else {
        interpolation -= 1;
      }
    }
  }
  if (interpolation > 0) {
    diagnostics.push(
      make("WXML_INTERPOLATION_UNCLOSED", "`{{` is not closed.", file, source, source.length),
    );
  }

  return diagnostics;
}

/** Check brace balance in a WXSS file, ignoring comments and strings. */
export function lintWxss(source: string, file: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  let depth = 0;
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (char === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      if (end === -1) {
        diagnostics.push(
          make("WXSS_COMMENT_UNCLOSED", "The comment is not closed.", file, source, index),
        );
        break;
      }
      index = end + 2;
      continue;
    }
    if (char === '"' || char === "'") {
      const end = source.indexOf(char, index + 1);
      if (end === -1) {
        diagnostics.push(
          make("WXSS_STRING_UNCLOSED", "The string is not closed.", file, source, index),
        );
        break;
      }
      index = end + 1;
      continue;
    }
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth < 0) {
        diagnostics.push(
          make("WXSS_BLOCK_UNEXPECTED", "`}` closes no block.", file, source, index),
        );
        depth = 0;
      }
    }
    index += 1;
  }
  if (depth > 0) {
    diagnostics.push(
      make("WXSS_BLOCK_UNCLOSED", "A block is not closed.", file, source, source.length),
    );
  }
  return diagnostics;
}

/** Check brackets, quotes and comments in a WXS module. */
export function lintWxs(source: string, file: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const stack: { char: string; offset: number }[] = [];
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (char === "/" && source[index + 1] === "/") {
      const end = source.indexOf("\n", index + 2);
      index = end === -1 ? source.length : end + 1;
      continue;
    }
    if (char === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      if (end === -1) {
        diagnostics.push(
          make("WXS_COMMENT_UNCLOSED", "The comment is not closed.", file, source, index),
        );
        break;
      }
      index = end + 2;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      const end = source.indexOf(char, index + 1);
      if (end === -1) {
        diagnostics.push(
          make("WXS_STRING_UNCLOSED", "The string is not closed.", file, source, index),
        );
        break;
      }
      index = end + 1;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") {
      stack.push({ char, offset: index });
    } else if (char === ")" || char === "]" || char === "}") {
      const top = stack.pop();
      if (!top) {
        diagnostics.push(
          make("WXS_BRACKET_UNEXPECTED", `\`${char}\` closes no bracket.`, file, source, index),
        );
      } else if (top.char !== pairs[char]) {
        diagnostics.push(
          make(
            "WXS_BRACKET_MISMATCH",
            `\`${char}\` closes \`${top.char}\`.`,
            file,
            source,
            index,
          ),
        );
      }
    }
    index += 1;
  }
  for (const entry of stack) {
    diagnostics.push(
      make("WXS_BRACKET_UNCLOSED", `\`${entry.char}\` is not closed.`, file, source, entry.offset),
    );
  }
  return diagnostics;
}
