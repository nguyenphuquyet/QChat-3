/**
 * Language data for the WXML project model.
 *
 * The IDE never invents a tag, an attribute, an event or a `wx.*` name: every
 * completion comes from the shared contracts (`COMPONENT_REGISTRY`,
 * `API_REGISTRY`). This module is plain data with no Monaco import so it can be
 * tested in Node; `monaco.ts` registers it with the editor.
 */

import {
  API_REGISTRY,
  COMPONENT_REGISTRY,
  PERMISSIONS,
} from "@qchat/miniapp-contracts";

export const WXML_LANGUAGE_ID = "wxml";
export const WXSS_LANGUAGE_ID = "wxss";
export const WXS_LANGUAGE_ID = "wxs";

/** Directives every page may use, in addition to component attributes. */
export const WXML_DIRECTIVES = [
  "wx:if",
  "wx:elif",
  "wx:else",
  "wx:for",
  "wx:for-item",
  "wx:for-index",
  "wx:key",
  "class",
  "style",
  "id",
  "hidden",
  "data-*",
  "aria-label",
] as const;

export const WXML_LANGUAGE_CONFIGURATION = {
  comments: { blockComment: ["<!--", "-->"] },
  brackets: [
    ["<", ">"],
    ["{{", "}}"],
    ["(", ")"],
    ["[", "]"],
  ],
  autoClosingPairs: [
    { open: "<!--", close: "-->" },
    { open: "{{", close: "}}" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
    { open: "(", close: ")" },
    { open: "[", close: "]" },
  ],
  surroundingPairs: [
    { open: "<!--", close: "-->" },
    { open: "{{", close: "}}" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
    { open: "(", close: ")" },
    { open: "[", close: "]" },
  ],
  wordPattern: /(-?\d*\.\d\w*)|([^\s<>"'=]+)/g,
} as const;

export const WXSS_LANGUAGE_CONFIGURATION = {
  comments: { blockComment: ["/*", "*/"] },
  brackets: [
    ["{", "}"],
    ["(", ")"],
    ["[", "]"],
  ],
  autoClosingPairs: [
    { open: "{", close: "}" },
    { open: "(", close: ")" },
    { open: "[", close: "]" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
  surroundingPairs: [
    { open: "{", close: "}" },
    { open: "(", close: ")" },
    { open: "[", close: "]" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
} as const;

export const WXS_LANGUAGE_CONFIGURATION = {
  comments: {
    lineComment: "//",
    blockComment: ["/*", "*/"],
  },
  brackets: [
    ["{", "}"],
    ["[", "]"],
    ["(", ")"],
  ],
  autoClosingPairs: [
    { open: "{", close: "}" },
    { open: "[", close: "]" },
    { open: "(", close: ")" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
  surroundingPairs: [
    { open: "{", close: "}" },
    { open: "[", close: "]" },
    { open: "(", close: ")" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
} as const;

export const WXML_MONARCH = {
  defaultToken: "",
  tokenPostfix: ".wxml",
  tokenizer: {
    root: [
      [/<!--/, "comment", "@comment"],
      [/<\/?[\w-]+/, "tag"],
      [/\{\{/, "delimiter.bracket", "@expression"],
      [/[\w:-]+(?=\s*=)/, "attribute.name"],
      [/"[^"]*"/, "attribute.value"],
      [/'[^']*'/, "attribute.value"],
      [/[<>/]+/, "delimiter"],
    ],
    comment: [
      [/-->/, "comment", "@pop"],
      [/./, "comment"],
    ],
    expression: [
      [/\}\}/, "delimiter.bracket", "@pop"],
      [/[^}]+/, "variable"],
      [/}/, "variable"],
    ],
  },
} as const;

export const WXSS_MONARCH = {
  defaultToken: "",
  tokenPostfix: ".wxss",
  tokenizer: {
    root: [
      [/\/\*/, "comment", "@comment"],
      [/@[\w-]+/, "keyword"],
      [/#[\w-]+/, "tag"],
      [/\.[\w-]+/, "attribute.name"],
      [/[\w-]+(?=\s*:)/, "attribute.name"],
      [/"[^"]*"/, "string"],
      [/'[^']*'/, "string"],
      [/\d+(\.\d+)?(rpx|px|em|rem|%|vh|vw|s|ms)?/, "number"],
      [/[{}()]/, "delimiter.bracket"],
      [/:/, "delimiter"],
    ],
    comment: [
      [/\*\//, "comment", "@pop"],
      [/./, "comment"],
    ],
  },
} as const;

export const WXS_MONARCH = {
  defaultToken: "",
  tokenPostfix: ".wxs",
  keywords: [
    "function",
    "var",
    "let",
    "const",
    "if",
    "else",
    "for",
    "while",
    "return",
    "new",
    "this",
    "typeof",
    "true",
    "false",
    "null",
    "undefined",
    "module",
    "exports",
    "require",
  ],
  tokenizer: {
    root: [
      [/\/\/.*$/, "comment"],
      [/\/\*/, "comment", "@comment"],
      [/"(?:[^"\\]|\\.)*"/, "string"],
      [/'(?:[^'\\]|\\.)*'/, "string"],
      [
        /[a-zA-Z_$][\w$]*/,
        {
          cases: {
            "@keywords": "keyword",
            "@default": "identifier",
          },
        },
      ],
      [/\b\d+(\.\d+)?\b/, "number"],
      [/[{}()[\]]/, "delimiter.bracket"],
    ],
    comment: [
      [/\*\//, "comment", "@pop"],
      [/./, "comment"],
    ],
  },
} as const;

/** The `app.json` schema: pages, window, tabBar, custom components and theme. */
export const APP_JSON_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  required: ["pages"],
  additionalProperties: true,
  properties: {
    pages: {
      type: "array",
      minItems: 1,
      maxItems: 64,
      uniqueItems: true,
      items: {
        type: "string",
        pattern: "^(?!/)(?!.*\\.\\.)[A-Za-z0-9_./-]+$",
        description: "Package-relative page route, without an extension.",
      },
    },
    subPackages: {
      type: "array",
      description: "Subpackage roots and their pages.",
      items: {
        type: "object",
        required: ["root", "pages"],
        additionalProperties: true,
        properties: {
          root: { type: "string" },
          name: { type: "string" },
          independent: { type: "boolean" },
          pages: { type: "array", items: { type: "string" } },
        },
      },
    },
    subpackages: { type: "array" },
    window: {
      type: "object",
      additionalProperties: true,
      properties: {
        navigationBarTitleText: { type: "string", maxLength: 64 },
        navigationBarBackgroundColor: { type: "string", pattern: "^#" },
        navigationBarTextStyle: { enum: ["black", "white"] },
        backgroundColor: { type: "string", pattern: "^#" },
        backgroundTextStyle: { enum: ["dark", "light"] },
      },
    },
    tabBar: {
      type: "object",
      additionalProperties: true,
      properties: {
        color: { type: "string", pattern: "^#" },
        selectedColor: { type: "string", pattern: "^#" },
        backgroundColor: { type: "string", pattern: "^#" },
        borderStyle: { enum: ["black", "white"] },
        list: {
          type: "array",
          minItems: 2,
          maxItems: 5,
          items: {
            type: "object",
            required: ["pagePath", "text"],
            additionalProperties: true,
            properties: {
              pagePath: { type: "string" },
              text: { type: "string" },
              iconPath: { type: "string" },
              selectedIconPath: { type: "string" },
            },
          },
        },
      },
    },
    usingComponents: {
      type: "object",
      description: "Local custom component tag to package path.",
      additionalProperties: { type: "string" },
    },
    qxColorScheme: {
      enum: ["light", "dark", "auto"],
      description: "Default QChat color scheme for this Mini App.",
    },
  },
} as const;

/** The per-page `.json` schema. */
export const PAGE_JSON_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  additionalProperties: true,
  properties: {
    navigationBarTitleText: { type: "string", maxLength: 64 },
    usingComponents: {
      type: "object",
      additionalProperties: { type: "string" },
    },
    disableScroll: { type: "boolean" },
  },
} as const;

export interface WxmlCompletion {
  label: string;
  kind: "tag" | "attribute" | "event" | "directive";
  detail: string;
  insertText: string;
}

/** In-page component tags the native runtime implements. */
export function componentTags(): string[] {
  return COMPONENT_REGISTRY.map((component) => component.name);
}

/** Component attributes, `bind*` events and directives for one tag. */
export function componentAttributes(tag: string): WxmlCompletion[] {
  const component = COMPONENT_REGISTRY.find((item) => item.name === tag);
  if (!component) return [];
  return [
    ...component.properties.map((property) => ({
      label: property,
      kind: "attribute" as const,
      detail: `${component.name} property`,
      insertText: property,
    })),
    ...component.events.map((event) => ({
      label: `bind${event}`,
      kind: "event" as const,
      detail: `${component.name} event`,
      insertText: `bind${event}`,
    })),
  ];
}

/** Tag completions, with the contract status in the detail line. */
export function wxmlTagCompletions(): WxmlCompletion[] {
  return COMPONENT_REGISTRY.map((component) => ({
    label: component.name,
    kind: "tag",
    detail: `${component.priority} · ${component.status}`,
    insertText: component.name,
  }));
}

export function wxmlDirectiveCompletions(): WxmlCompletion[] {
  return WXML_DIRECTIVES.map((directive) => ({
    label: directive,
    kind: "directive",
    detail: "WXML directive",
    insertText: directive,
  }));
}

/** `wx.*` API names for JS/TS/WXS completion. */
export function wxApiCompletions(): WxmlCompletion[] {
  return API_REGISTRY.map((api) => ({
    label: api.name.replace(/^wx\./, ""),
    kind: "attribute",
    detail: `${api.summary} (${api.status})`,
    insertText: api.name.replace(/^wx\./, ""),
  }));
}

/** Declared permission names, for `permission` fields and docs. */
export function permissionNames(): string[] {
  return [...PERMISSIONS];
}

/**
 * The globals a page/component script may use. They are intentionally loose:
 * the runtime validates the call, the editor only needs the names and arity.
 */
export function pageGlobalsDts(): string {
  const wx = API_REGISTRY.map(
    (api) => `  ${api.name.replace(/^wx\./, "")}: (...args: any[]) => any;`,
  ).join("\n");
  return `declare function App(options: Record<string, any>): void;
declare function Page(options: Record<string, any>): void;
declare function Component(options: Record<string, any>): void;
declare function getApp<T = any>(): T;
declare function getCurrentPages(): any[];
declare const wx: {
${wx}
};
declare const __wxConfig: Record<string, any>;
`;
}
