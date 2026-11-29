import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import type { Diagnostic } from "@qchat/miniapp-compiler/diagnostics";
import { compileWxml } from "@qchat/miniapp-compiler/wxml-compiler";
import { compileWxss } from "@qchat/miniapp-compiler/wxss";
import { parseWxs } from "@qchat/miniapp-compiler/wxs";
import {
  APP_JSON_SCHEMA,
  PAGE_JSON_SCHEMA,
  WXML_LANGUAGE_CONFIGURATION,
  WXML_LANGUAGE_ID,
  WXML_MONARCH,
  WXSS_LANGUAGE_CONFIGURATION,
  WXSS_LANGUAGE_ID,
  WXSS_MONARCH,
  WXS_LANGUAGE_CONFIGURATION,
  WXS_LANGUAGE_ID,
  WXS_MONARCH,
  componentAttributes,
  componentTags,
  pageGlobalsDts,
  wxmlDirectiveCompletions,
  wxmlTagCompletions,
  wxApiCompletions,
} from "./language-data";

// Monaco 0.57 wires its own language workers with `new URL(..., import.meta.url)`,
// which Vite bundles automatically. No MonacoEnvironment override is required.
loader.config({ monaco });

// Monaco mirrors VS Code's own Dark+ / Light+ palettes so the editor reads the
// same as the surrounding chrome.
monaco.editor.defineTheme("qchat-studio", {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "6a9955", fontStyle: "italic" },
    { token: "keyword", foreground: "569cd6" },
    { token: "keyword.control", foreground: "c586c0" },
    { token: "string", foreground: "ce9178" },
    { token: "number", foreground: "b5cea8" },
    { token: "type.identifier", foreground: "4ec9b0" },
    { token: "delimiter.bracket", foreground: "d4d4d4" },
    { token: "tag", foreground: "569cd6" },
    { token: "attribute.name", foreground: "9cdcfe" },
    { token: "attribute.value", foreground: "ce9178" },
    { token: "variable", foreground: "9cdcfe" },
    { token: "function", foreground: "dcdcaa" },
  ],
  colors: {
    "editor.background": "#1e1e1e",
    "editor.foreground": "#d4d4d4",
    "editorLineNumber.foreground": "#858585",
    "editorLineNumber.activeForeground": "#c6c6c6",
    "editorCursor.foreground": "#aeafad",
    "editor.selectionBackground": "#264f78",
    "editor.inactiveSelectionBackground": "#3a3d41",
    "editor.lineHighlightBackground": "#282828",
    "editor.lineHighlightBorder": "#00000000",
    "editorIndentGuide.background1": "#404040",
    "editorIndentGuide.activeBackground1": "#707070",
    "editorWhitespace.foreground": "#3b3b3b",
    "editorBracketMatch.background": "#0064001a",
    "editorBracketMatch.border": "#888888",
    "editorGutter.background": "#1e1e1e",
    "editorWidget.background": "#252526",
    "editorWidget.border": "#454545",
    "editorSuggestWidget.background": "#252526",
    "editorSuggestWidget.border": "#454545",
    "editorSuggestWidget.selectedBackground": "#04395e",
    "editorHoverWidget.background": "#252526",
    "editorHoverWidget.border": "#454545",
    "input.background": "#313131",
    "input.border": "#3c3c3c",
    "focusBorder": "#0078d4",
    "list.hoverBackground": "#2a2d2e",
    "list.activeSelectionBackground": "#04395e",
    "scrollbarSlider.background": "#79797966",
    "scrollbarSlider.hoverBackground": "#646464b3",
    "scrollbarSlider.activeBackground": "#bfbfbf66",
  },
});

monaco.editor.defineTheme("qchat-studio-light", {
  base: "vs",
  inherit: true,
  rules: [
    { token: "comment", foreground: "008000", fontStyle: "italic" },
    { token: "keyword", foreground: "0000ff" },
    { token: "keyword.control", foreground: "af00db" },
    { token: "string", foreground: "a31515" },
    { token: "number", foreground: "098658" },
    { token: "type.identifier", foreground: "267f99" },
    { token: "delimiter.bracket", foreground: "000000" },
    { token: "tag", foreground: "800000" },
    { token: "attribute.name", foreground: "0451a5" },
    { token: "attribute.value", foreground: "a31515" },
    { token: "variable", foreground: "001080" },
    { token: "function", foreground: "795e26" },
  ],
  colors: {
    "editor.background": "#ffffff",
    "editor.foreground": "#000000",
    "editorLineNumber.foreground": "#237893",
    "editorLineNumber.activeForeground": "#0b216f",
    "editorCursor.foreground": "#000000",
    // 60% alpha: an opaque #add6ff washes out the thin 13px glyphs, so selected
    // code reads as one flat colour. The translucent tint keeps every token
    // colour legible. `editor.selectionForeground` stays unset on purpose -
    // setting it repaints all selected tokens with a single colour.
    "editor.selectionBackground": "#add6ff99",
    "editor.inactiveSelectionBackground": "#e5ebf1",
    "editor.lineHighlightBackground": "#f3f3f3",
    "editor.lineHighlightBorder": "#00000000",
    "editorIndentGuide.background1": "#d3d3d3",
    "editorIndentGuide.activeBackground1": "#939393",
    "editorWhitespace.foreground": "#d3d3d3",
    "editorBracketMatch.background": "#0064001a",
    "editorBracketMatch.border": "#006400",
    "editorGutter.background": "#ffffff",
    "editorWidget.background": "#f3f3f3",
    "editorWidget.border": "#c8c8c8",
    "editorSuggestWidget.background": "#f3f3f3",
    "editorSuggestWidget.border": "#c8c8c8",
    "editorSuggestWidget.selectedBackground": "#0060c0",
    "editorSuggestWidget.selectedForeground": "#ffffff",
    "editorHoverWidget.background": "#f3f3f3",
    "editorHoverWidget.border": "#c8c8c8",
    "input.background": "#ffffff",
    "input.border": "#cecece",
    "focusBorder": "#0090f1",
    "list.hoverBackground": "#f2f2f2",
    "list.activeSelectionBackground": "#0060c0",
    "list.activeSelectionForeground": "#ffffff",
    "scrollbarSlider.background": "#64646466",
    "scrollbarSlider.hoverBackground": "#646464b3",
    "scrollbarSlider.activeBackground": "#00000099",
  },
});

monaco.typescript.typescriptDefaults.setCompilerOptions({
  target: monaco.typescript.ScriptTarget.ES2020,
  module: monaco.typescript.ModuleKind.ESNext,
  moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
  allowNonTsExtensions: true,
  allowSyntheticDefaultImports: true,
  esModuleInterop: true,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  lib: ["es2020"],
});

monaco.typescript.javascriptDefaults.setCompilerOptions({
  target: monaco.typescript.ScriptTarget.ES2020,
  allowNonTsExtensions: true,
  allowSyntheticDefaultImports: true,
  esModuleInterop: true,
  checkJs: true,
  noEmit: true,
  skipLibCheck: true,
  lib: ["es2020"],
});

function registerLanguages(): void {
  const registered = new Set(monaco.languages.getLanguages().map((item) => item.id));

  if (!registered.has(WXML_LANGUAGE_ID)) {
    monaco.languages.register({ id: WXML_LANGUAGE_ID, extensions: [".wxml"] });
  }
  monaco.languages.setLanguageConfiguration(
    WXML_LANGUAGE_ID,
    WXML_LANGUAGE_CONFIGURATION as unknown as monaco.languages.LanguageConfiguration,
  );
  monaco.languages.setMonarchTokensProvider(
    WXML_LANGUAGE_ID,
    WXML_MONARCH as unknown as monaco.languages.IMonarchLanguage,
  );

  if (!registered.has(WXSS_LANGUAGE_ID)) {
    monaco.languages.register({ id: WXSS_LANGUAGE_ID, extensions: [".wxss"] });
  }
  monaco.languages.setLanguageConfiguration(
    WXSS_LANGUAGE_ID,
    WXSS_LANGUAGE_CONFIGURATION as unknown as monaco.languages.LanguageConfiguration,
  );
  monaco.languages.setMonarchTokensProvider(
    WXSS_LANGUAGE_ID,
    WXSS_MONARCH as unknown as monaco.languages.IMonarchLanguage,
  );

  if (!registered.has(WXS_LANGUAGE_ID)) {
    monaco.languages.register({ id: WXS_LANGUAGE_ID, extensions: [".wxs"] });
  }
  monaco.languages.setLanguageConfiguration(
    WXS_LANGUAGE_ID,
    WXS_LANGUAGE_CONFIGURATION as unknown as monaco.languages.LanguageConfiguration,
  );
  monaco.languages.setMonarchTokensProvider(
    WXS_LANGUAGE_ID,
    WXS_MONARCH as unknown as monaco.languages.IMonarchLanguage,
  );
}

function completion(
  label: string,
  kind: monaco.languages.CompletionItemKind,
  detail: string,
  insertText: string,
  range: monaco.IRange,
): monaco.languages.CompletionItem {
  return { label, kind, detail, insertText, range };
}

function registerCompletions(): void {
  monaco.languages.registerCompletionItemProvider(WXML_LANGUAGE_ID, {
    triggerCharacters: ["<", " ", ":", "-"],
    provideCompletionItems(model, position) {
      const before = model
        .getLineContent(position.lineNumber)
        .slice(0, position.column - 1);
      const word = model.getWordUntilPosition(position);
      const range: monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const tagName = /<([a-zA-Z][\w-]*)$/.exec(before);
      if (tagName) {
        return {
          suggestions: wxmlTagCompletions().map((item) =>
            completion(
              item.label,
              monaco.languages.CompletionItemKind.Class,
              item.detail,
              item.insertText,
              range,
            ),
          ),
        };
      }
      const insideTag = /<([a-zA-Z][\w-]*)\s[^<>]*$/.exec(before);
      if (!insideTag) return { suggestions: [] };
      const tag = insideTag[1];
      return {
        suggestions: [...componentAttributes(tag), ...wxmlDirectiveCompletions()].map(
          (item) =>
            completion(
              item.label,
              item.kind === "event"
                ? monaco.languages.CompletionItemKind.Event
                : monaco.languages.CompletionItemKind.Property,
              item.detail,
              item.insertText,
              range,
            ),
        ),
      };
    },
  });

  const scriptProvider: monaco.languages.CompletionItemProvider = {
    triggerCharacters: ["."],
    provideCompletionItems(model, position) {
      const before = model
        .getLineContent(position.lineNumber)
        .slice(0, position.column - 1);
      const word = model.getWordUntilPosition(position);
      const range: monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      if (/\bwx\.\w*$/.test(before)) {
        return {
          suggestions: wxApiCompletions().map((item) =>
            completion(
              item.label,
              monaco.languages.CompletionItemKind.Method,
              item.detail,
              item.insertText,
              range,
            ),
          ),
        };
      }
      const partial = /[A-Za-z_$][\w$]*$/.exec(before);
      if (!partial) return { suggestions: [] };
      const globals = ["Page", "Component", "App", "getApp", "getCurrentPages"];
      return {
        suggestions: globals
          .filter((name) => name.startsWith(partial[0]))
          .map((name) =>
            completion(
              name,
              monaco.languages.CompletionItemKind.Function,
              "WXML page global",
              name,
              range,
            ),
          ),
      };
    },
  };
  monaco.languages.registerCompletionItemProvider("javascript", scriptProvider);
  monaco.languages.registerCompletionItemProvider("typescript", scriptProvider);
  monaco.languages.registerCompletionItemProvider(WXS_LANGUAGE_ID, scriptProvider);
}

function markersFor(diagnostics: readonly Diagnostic[]): monaco.editor.IMarkerData[] {
  return diagnostics.map((diagnostic) => ({
    severity: monaco.MarkerSeverity.Error,
    message: `${diagnostic.code}: ${diagnostic.message}`,
    startLineNumber: Math.max(1, diagnostic.line),
    startColumn: Math.max(1, diagnostic.column),
    endLineNumber: Math.max(1, diagnostic.line),
    endColumn: Math.max(1, diagnostic.column + 1),
  }));
}

/** Compiler diagnostics keyed by package-relative file, shown on open models. */
export function applyCompilerDiagnostics(diagnostics: readonly Diagnostic[]): void {
  const byFile = new Map<string, Diagnostic[]>();
  for (const diagnostic of diagnostics) {
    const file = diagnostic.file.replace(/\\/g, "/").replace(/^\/+/, "");
    const list = byFile.get(file) ?? [];
    list.push(diagnostic);
    byFile.set(file, list);
  }
  for (const model of monaco.editor.getModels()) {
    const path = model.uri.path.replace(/\\/g, "/").replace(/^\/+/, "");
    const match = [...byFile.keys()].find(
      (file) => path === file || path.endsWith(`/${file}`),
    );
    monaco.editor.setModelMarkers(
      model,
      "qchat-compiler",
      markersFor(match ? (byFile.get(match) ?? []) : []),
    );
  }
}

export function clearCompilerDiagnostics(): void {
  applyCompilerDiagnostics([]);
}

const validationTimers = new WeakMap<monaco.editor.ITextModel, number>();

function modelPath(model: monaco.editor.ITextModel): string {
  return model.uri.path.replace(/\\/g, "/").replace(/^\/+/, "") || "untitled";
}

/**
 * Live syntax markers for the three WXML languages. The compiler is the only
 * parser: unknown tags are treated as custom components here so this pass only
 * reports syntax and expression errors; the build resolves `usingComponents`.
 */
function validateModel(model: monaco.editor.ITextModel): void {
  const language = model.getLanguageId();
  if (
    language !== WXML_LANGUAGE_ID &&
    language !== WXSS_LANGUAGE_ID &&
    language !== WXS_LANGUAGE_ID
  ) {
    return;
  }
  const source = model.getValue();
  const file = modelPath(model);
  let diagnostics: Diagnostic[] = [];
  if (language === WXML_LANGUAGE_ID) {
    const tags = Array.from(
      source.matchAll(/<\/?([a-zA-Z][\w-]*)/g),
      (match) => match[1],
    );
    diagnostics = compileWxml(source, file, {
      components: [...componentTags(), ...tags],
      allowWxs: true,
    }).diagnostics;
  } else if (language === WXSS_LANGUAGE_ID) {
    diagnostics = compileWxss(source, file).diagnostics;
  } else {
    diagnostics = parseWxs(source, file).diagnostics;
  }
  monaco.editor.setModelMarkers(model, "qchat-compiler", markersFor(diagnostics));
}

function scheduleValidation(model: monaco.editor.ITextModel): void {
  const existing = validationTimers.get(model);
  if (existing !== undefined) window.clearTimeout(existing);
  validationTimers.set(
    model,
    window.setTimeout(() => {
      validationTimers.delete(model);
      validateModel(model);
    }, 300),
  );
}

function watchModels(): void {
  const watch = (model: monaco.editor.ITextModel) => {
    model.onDidChangeContent(() => scheduleValidation(model));
    model.onWillDispose(() => {
      const timer = validationTimers.get(model);
      if (timer !== undefined) window.clearTimeout(timer);
      validationTimers.delete(model);
    });
    scheduleValidation(model);
  };
  monaco.editor.getModels().forEach(watch);
  monaco.editor.onDidCreateModel(watch);
}

let configured = false;
export function configureMonaco(): void {
  if (configured) return;
  configured = true;
  registerLanguages();
  registerCompletions();
  watchModels();

  const globals = pageGlobalsDts();
  monaco.typescript.typescriptDefaults.addExtraLib(globals, "file:///qchat/page.d.ts");
  monaco.typescript.javascriptDefaults.addExtraLib(globals, "file:///qchat/page.d.ts");

  monaco.json.jsonDefaults.setDiagnosticsOptions({
    validate: true,
    allowComments: false,
    trailingCommas: "error",
    schemas: [
      {
        uri: "https://qchat.local/app.schema.json",
        fileMatch: ["app.json", "**/app.json"],
        schema: APP_JSON_SCHEMA as unknown as Record<string, unknown>,
      },
      {
        uri: "https://qchat.local/page.schema.json",
        fileMatch: ["pages/**/*.json", "**/pages/**/*.json"],
        schema: PAGE_JSON_SCHEMA as unknown as Record<string, unknown>,
      },
    ],
  });
}

export { monaco };
