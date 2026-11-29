/**
 * A lexical `require` scan for the build tool.
 *
 * The build must know which package files a page or component loads so it can
 * (a) copy npm modules into the package and (b) keep an independent subpackage
 * inside its own root. A full JavaScript parser is not needed for that: this
 * scanner skips comments, strings and template literals and records every
 * `require("literal")` call. A `require` whose argument is not a plain string
 * literal is reported as `dynamic`, because the runtime cannot resolve it and a
 * silent omission would fail later on the phone.
 *
 * The scanner is deliberately conservative: a `require` that appears inside a
 * regular-expression literal is not distinguished from code. That can only add
 * a literal or mark the file dynamic, so a build fails loudly instead of
 * shipping a module the runtime cannot load.
 */

export interface RequireCall {
  /** The literal argument, unescaped. */
  request: string;
  /** Index of the opening quote in the source. */
  start: number;
  /** Index just past the closing quote. */
  end: number;
}

export interface RequireScan {
  /** Arguments of `require("...")` calls, in source order. */
  literals: string[];
  /** Every literal call with its source span, for a build-time rewrite. */
  calls: RequireCall[];
  /** True when at least one `require(...)` is not a plain string literal. */
  dynamic: boolean;
}

function isIdentifierChar(value: string | undefined): boolean {
  return value !== undefined && /[A-Za-z0-9_$]/.test(value);
}

export function scanRequires(source: string): RequireScan {
  const literals: string[] = [];
  const calls: RequireCall[] = [];
  let dynamic = false;
  let index = 0;
  const length = source.length;

  function skipString(quote: string): void {
    index += 1;
    while (index < length) {
      const character = source[index];
      if (character === "\\") {
        index += 2;
        continue;
      }
      index += 1;
      if (character === quote) return;
    }
  }

  function skipTemplate(): void {
    index += 1;
    while (index < length) {
      const character = source[index];
      if (character === "\\") {
        index += 2;
        continue;
      }
      if (character === "`") {
        index += 1;
        return;
      }
      if (character === "$" && source[index + 1] === "{") {
        index += 2;
        scanCode(true);
        continue;
      }
      index += 1;
    }
  }

  function readRequire(): void {
    let cursor = index + "require".length;
    while (cursor < length && /\s/.test(source[cursor])) cursor += 1;
    if (source[cursor] !== "(") {
      index += "require".length;
      return;
    }
    cursor += 1;
    while (cursor < length && /\s/.test(source[cursor])) cursor += 1;
    const quote = source[cursor];
    if (quote !== "'" && quote !== '"') {
      dynamic = true;
      index += "require".length;
      return;
    }
    let value = "";
    const start = cursor;
    cursor += 1;
    while (cursor < length) {
      const character = source[cursor];
      if (character === "\\") {
        value += source[cursor + 1] ?? "";
        cursor += 2;
        continue;
      }
      if (character === quote) break;
      value += character;
      cursor += 1;
    }
    if (cursor >= length) {
      dynamic = true;
      index += "require".length;
      return;
    }
    cursor += 1;
    const end = cursor;
    while (cursor < length && /\s/.test(source[cursor])) cursor += 1;
    if (source[cursor] === ")") {
      literals.push(value);
      calls.push({ request: value, start, end });
    } else dynamic = true;
    index += "require".length;
  }

  function scanCode(inTemplateExpression = false): void {
    let depth = 0;
    while (index < length) {
      const character = source[index];
      if (inTemplateExpression) {
        if (character === "{") {
          depth += 1;
          index += 1;
          continue;
        }
        if (character === "}") {
          if (depth === 0) {
            index += 1;
            return;
          }
          depth -= 1;
          index += 1;
          continue;
        }
      }
      if (character === "/" && source[index + 1] === "/") {
        index += 2;
        while (index < length && source[index] !== "\n") index += 1;
        continue;
      }
      if (character === "/" && source[index + 1] === "*") {
        index += 2;
        while (index < length && !(source[index] === "*" && source[index + 1] === "/")) index += 1;
        index += 2;
        continue;
      }
      if (character === "'" || character === '"') {
        skipString(character);
        continue;
      }
      if (character === "`") {
        skipTemplate();
        continue;
      }
      if (
        character === "r"
        && source.startsWith("require", index)
        && !isIdentifierChar(source[index - 1])
        && source[index - 1] !== "."
        && !isIdentifierChar(source[index + "require".length])
      ) {
        readRequire();
        continue;
      }
      index += 1;
    }
  }

  scanCode();
  return { literals, calls, dynamic };
}

/**
 * Replace literal `require` arguments for which `resolve` returns a new
 * specifier. Replacements run right-to-left so earlier spans stay valid. A
 * `null` result leaves the call untouched. Dynamic calls are the caller's
 * concern; this function does not rewrite them.
 */
export function rewriteRequires(
  source: string,
  resolve: (request: string) => string | null,
): { code: string; rewritten: number } {
  const { calls } = scanRequires(source);
  let code = source;
  let rewritten = 0;
  for (let index = calls.length - 1; index >= 0; index -= 1) {
    const call = calls[index];
    const replacement = resolve(call.request);
    if (replacement === null || replacement === call.request) continue;
    code = `${code.slice(0, call.start)}${JSON.stringify(replacement)}${code.slice(call.end)}`;
    rewritten += 1;
  }
  return { code, rewritten };
}
