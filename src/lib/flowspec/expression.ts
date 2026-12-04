/**
 * The expression subset (docs/contract.md section 7). The only grammar a
 * generated flow may use; anything else fails rule F8 and validator rule 6.
 *
 *   expr    := ref ( cmp operand )? | literal cmp operand
 *   operand := ref | literal
 *   literal := string | number | "true" | "false" | "null"
 *
 * A lone literal (`{{ '//' }}`) is refused (S3aR-2): a constant expression
 * has no use and could rebuild text the `://` rule refuses.
 *   ref     := "$json" path | "$node[" string "].json" path
 *   path    := ( "." FieldName | "[" string "]" | "[" integer "]" ){1,6}
 *   cmp     := "==" | "!=" | ">" | ">=" | "<" | "<="
 *   string  := single- or double-quoted, at most 100 chars, no quotes,
 *              backslashes, or line breaks inside
 *
 * Hand-written single-pass scanner: every character is visited a bounded
 * number of times, so parsing is linear in the input length. No regular
 * expression with backtracking is used. Pure and runtime-neutral.
 */

export const MAX_PATH_SEGMENTS = 6;
export const MAX_STRING_LENGTH = 100;
export const MAX_FIELD_NAME_LENGTH = 64;
const MAX_NUMBER_LENGTH = 20;
const MAX_INDEX_DIGITS = 6;

/** Property names that reach an object's prototype; never allowed in a path. */
const FORBIDDEN_PROPERTIES: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/** Syntax tree of one accepted `{{ … }}` (walked by the simulator's evaluator, R4-10). */
export type ExpressionPathSegment = string | number;
export type ExpressionOperand =
  | { kind: "ref"; node: string | null; path: ExpressionPathSegment[]; text: string }
  | { kind: "literal"; value: string | number | boolean | null };
export type ExpressionComparator = "==" | "!=" | ">" | ">=" | "<" | "<=";
export interface ExpressionAst {
  left: ExpressionOperand;
  cmp: ExpressionComparator | null;
  right: ExpressionOperand | null;
}

export type TemplateSegment =
  | { kind: "literal"; text: string }
  | { kind: "expression"; text: string /* including the braces */; nodeRefs: string[]; ast: ExpressionAst };

/**
 * One reference inside an expression: `node` is the `$node["<label>"]` label
 * (null for `$json`), `head` the first path segment's name (null when the
 * first segment is an integer index). Used by rule F13 (D-91).
 */
export interface ExpressionRef {
  node: string | null;
  head: string | null;
}

export type TemplateResult =
  | { ok: true; hasExpression: boolean; segments: TemplateSegment[]; nodeRefs: string[]; refs: ExpressionRef[] }
  | { ok: false };

export type ExpressionResult = { ok: true; nodeRefs: string[] } | { ok: false };

function isAlpha(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function isSpace(code: number): boolean {
  return code === 32 || code === 10;
}

/** Longest first, so `>=` is not read as `>`. */
const COMPARATORS: readonly ExpressionComparator[] = ["==", "!=", ">=", "<=", ">", "<"];

class Scanner {
  pos = 0;
  readonly nodeRefs: string[] = [];
  readonly refs: ExpressionRef[] = [];
  /** The first segment's name of the last path parsed (null for an index). */
  pathHead: string | null = null;
  /** Whether the last operand parsed was a `$json` / `$node` reference. */
  lastWasRef = false;
  /** Segments of the last path parsed. */
  pathSegments: ExpressionPathSegment[] = [];
  /** The last operand parsed. */
  lastOperand: ExpressionOperand | null = null;

  constructor(readonly source: string) {}

  skipSpaces(): void {
    while (this.pos < this.source.length && isSpace(this.source.charCodeAt(this.pos))) this.pos += 1;
  }

  take(literal: string): boolean {
    if (this.source.startsWith(literal, this.pos)) {
      this.pos += literal.length;
      return true;
    }
    return false;
  }

  /** A quoted string; returns its content or null. */
  string(): string | null {
    const quote = this.source[this.pos];
    if (quote !== '"' && quote !== "'") return null;
    const start = this.pos + 1;
    let end = start;
    while (end < this.source.length && end - start <= MAX_STRING_LENGTH) {
      const char = this.source[end];
      if (char === '"' || char === "'") break;
      if (char === "\\" || char === "\n" || char === "\r") return null;
      end += 1;
    }
    if (end >= this.source.length || this.source[end] !== quote) return null;
    if (end - start > MAX_STRING_LENGTH) return null;
    this.pos = end + 1;
    return this.source.slice(start, end);
  }

  fieldName(): string | null {
    const start = this.pos;
    if (start >= this.source.length || !isAlpha(this.source.charCodeAt(start))) return null;
    let end = start + 1;
    while (end < this.source.length && end - start <= MAX_FIELD_NAME_LENGTH) {
      const code = this.source.charCodeAt(end);
      if (!isAlpha(code) && !isDigit(code)) break;
      end += 1;
    }
    if (end - start > MAX_FIELD_NAME_LENGTH) return null;
    this.pos = end;
    return this.source.slice(start, end);
  }

  digits(max: number): boolean {
    const start = this.pos;
    let end = start;
    while (end < this.source.length && end - start <= max && isDigit(this.source.charCodeAt(end))) end += 1;
    if (end === start || end - start > max) return false;
    this.pos = end;
    return true;
  }

  path(): boolean {
    let segments = 0;
    this.pathHead = null;
    this.pathSegments = [];
    for (;;) {
      const char = this.source[this.pos];
      if (char === ".") {
        this.pos += 1;
        const name = this.fieldName();
        if (name === null || FORBIDDEN_PROPERTIES.has(name)) return false;
        if (segments === 0) this.pathHead = name;
        this.pathSegments.push(name);
      } else if (char === "[") {
        this.pos += 1;
        const next = this.source[this.pos];
        if (next === '"' || next === "'") {
          const key = this.string();
          if (key === null || FORBIDDEN_PROPERTIES.has(key)) return false;
          if (segments === 0) this.pathHead = key;
          this.pathSegments.push(key);
        } else {
          const start = this.pos;
          if (!this.digits(MAX_INDEX_DIGITS)) return false;
          this.pathSegments.push(Number(this.source.slice(start, this.pos)));
        }
        if (!this.take("]")) return false;
      } else {
        break;
      }
      segments += 1;
      if (segments > MAX_PATH_SEGMENTS) return false;
    }
    return segments >= 1;
  }

  /** Ends an operand: the next character must not continue an identifier or a call. */
  boundary(): boolean {
    if (this.pos >= this.source.length) return true;
    const code = this.source.charCodeAt(this.pos);
    return !isAlpha(code) && !isDigit(code) && code !== 36 /* $ */ && code !== 40 /* ( */ && code !== 46 /* . */;
  }

  operand(): boolean {
    this.lastWasRef = this.source.startsWith("$json", this.pos) || this.source.startsWith("$node[", this.pos);
    this.lastOperand = null;
    const start = this.pos;
    if (this.take("$json")) {
      if (!this.path() || !this.boundary()) return false;
      this.refs.push({ node: null, head: this.pathHead });
      this.lastOperand = { kind: "ref", node: null, path: this.pathSegments, text: this.source.slice(start, this.pos) };
      return true;
    }
    if (this.take("$node[")) {
      const label = this.string();
      if (label === null) return false;
      if (!this.take("].json")) return false;
      if (!this.path() || !this.boundary()) return false;
      this.nodeRefs.push(label);
      this.refs.push({ node: label, head: this.pathHead });
      this.lastOperand = { kind: "ref", node: label, path: this.pathSegments, text: this.source.slice(start, this.pos) };
      return true;
    }
    const char = this.source[this.pos];
    if (char === '"' || char === "'") {
      const value = this.string();
      if (value === null || !this.boundary()) return false;
      this.lastOperand = { kind: "literal", value };
      return true;
    }
    for (const [word, value] of [["true", true], ["false", false], ["null", null]] as const) {
      if (this.take(word)) {
        if (!this.boundary()) return false;
        this.lastOperand = { kind: "literal", value };
        return true;
      }
    }
    // number := "-"? digits ( "." digits )?
    if (this.source[this.pos] === "-") this.pos += 1;
    if (!this.digits(MAX_NUMBER_LENGTH)) return false;
    if (this.source[this.pos] === ".") {
      this.pos += 1;
      if (!this.digits(MAX_NUMBER_LENGTH)) return false;
    }
    if (this.pos - start > MAX_NUMBER_LENGTH || !this.boundary()) return false;
    this.lastOperand = { kind: "literal", value: Number(this.source.slice(start, this.pos)) };
    return true;
  }

  comparator(): ExpressionComparator | null {
    for (const candidate of COMPARATORS) if (this.take(candidate)) return candidate;
    return null;
  }
}

/** Parses the text between `{{` and `}}`. */
export function parseExpression(source: string): ExpressionResult {
  const scanned = scanExpression(source);
  return scanned === null ? { ok: false } : { ok: true, nodeRefs: scanned.nodeRefs };
}

function scanExpression(source: string): { nodeRefs: string[]; refs: ExpressionRef[]; ast: ExpressionAst } | null {
  const scanner = new Scanner(source);
  scanner.skipSpaces();
  if (!scanner.operand() || scanner.lastOperand === null) return null;
  const left = scanner.lastOperand;
  const firstIsRef = scanner.lastWasRef;
  scanner.skipSpaces();
  // S3aR-2: a literal stands alone never; only inside a comparison.
  if (!firstIsRef && scanner.pos >= source.length) return null;
  let cmp: ExpressionComparator | null = null;
  let right: ExpressionOperand | null = null;
  if (scanner.pos < source.length) {
    cmp = scanner.comparator();
    if (cmp === null) return null;
    scanner.skipSpaces();
    if (!scanner.operand() || scanner.lastOperand === null) return null;
    right = scanner.lastOperand;
    scanner.skipSpaces();
  }
  if (scanner.pos !== source.length) return null;
  return { nodeRefs: scanner.nodeRefs, refs: scanner.refs, ast: { left, cmp, right } };
}

/**
 * Parses a text that may hold `{{ … }}` expressions. Fails on an unbalanced
 * `{{` or `}}`, on nesting, and on any expression outside the grammar.
 */
export function parseTemplate(text: string): TemplateResult {
  const segments: TemplateSegment[] = [];
  const nodeRefs: string[] = [];
  const refs: ExpressionRef[] = [];
  let pos = 0;
  let hasExpression = false;
  while (pos < text.length) {
    const open = text.indexOf("{{", pos);
    if (open === -1) {
      // The rest is literal: a stray `}}` is unbalanced.
      if (text.indexOf("}}", pos) !== -1) return { ok: false };
      segments.push({ kind: "literal", text: text.slice(pos) });
      break;
    }
    const strayClose = text.indexOf("}}", pos);
    if (strayClose !== -1 && strayClose < open) return { ok: false };
    const close = text.indexOf("}}", open + 2);
    if (close === -1) return { ok: false };
    const inner = text.slice(open + 2, close);
    if (inner.includes("{{")) return { ok: false };
    const parsed = scanExpression(inner);
    if (parsed === null) return { ok: false };
    if (open > pos) segments.push({ kind: "literal", text: text.slice(pos, open) });
    segments.push({ kind: "expression", text: text.slice(open, close + 2), nodeRefs: [...parsed.nodeRefs], ast: parsed.ast });
    nodeRefs.push(...parsed.nodeRefs);
    refs.push(...parsed.refs);
    hasExpression = true;
    pos = close + 2;
  }
  return { ok: true, hasExpression, segments, nodeRefs, refs };
}

/** `:` followed by `//`, `/\\`, `\\`, or `\\/`: a scheme separator in any form (D-51, S3aR-2). */
const SCHEME_SEPARATOR = /:(?:\\|\/[\\/])/;

/**
 * True when `text` holds a scheme separator, either as written or once every
 * `{{ … }}` is removed and the literal parts are joined (so
 * `https:/{{ $json.a }}/evil.test` is caught). Shared by `Text` (F8) and
 * validator rule 8. Linear.
 */
export function containsSchemeSeparator(text: string): boolean {
  if (SCHEME_SEPARATOR.test(text)) return true;
  if (!text.includes("{{")) return false;
  const parsed = parseTemplate(text);
  if (!parsed.ok) return false;
  const literal = parsed.segments
    .filter((segment) => segment.kind === "literal")
    .map((segment) => segment.text)
    .join("");
  return SCHEME_SEPARATOR.test(literal);
}
