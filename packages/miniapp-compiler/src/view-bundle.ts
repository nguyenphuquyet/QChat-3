/**
 * The compiled view bundle: the only build artifact the device reads.
 *
 * The packager compiles WXML and WXSS once and ships `build/view.json`; the host
 * revives it without a compiler. This module holds the shape, the revive
 * function and the package file entry. It deliberately imports no Node.js
 * built-ins, so the device service-host bundle (ADR 039) can share it with the
 * compiler while the compile-and-package pipeline stays Node-only.
 */

import { isWxsBundle, type SubPackage, type WxsBundle } from "@qchat/miniapp-contracts";
import type { CompiledComponent, ComponentStyleIsolation } from "./components.js";
import type { Diagnostic } from "./diagnostics.js";
import type { CompiledWxml, TemplateNode } from "./wxml-compiler.js";
import type { PackageFileInput } from "./package.js";

export const VIEW_BUNDLE_PATH = "build/view.json";
export const VIEW_BUNDLE_FORMAT = "qchat-view-bundle";
export const VIEW_BUNDLE_VERSION = 1;

/** `CompiledWxml` with its `templates` map turned into a plain object. */
export interface SerializedWxml {
  file: string;
  nodes: TemplateNode[];
  templates: Record<string, TemplateNode[]>;
  /** Local component tag to component path. */
  componentTags: Record<string, string>;
  files: string[];
  /** Compiled page-level WXS modules. */
  wxs?: WxsBundle;
}

export interface SerializedComponent {
  path: string;
  wxml: SerializedWxml;
  /** The component's own WXSS, scoped to its wrapper element. */
  css: string;
  styleIsolation: ComponentStyleIsolation;
}

export interface ViewBundlePage {
  /** Compiled WXML for this route. */
  wxml: SerializedWxml;
  /** App WXSS followed by page WXSS, already compiled. */
  css: string;
  /** The page's `json` config, or `{}` when the page has none. */
  config: Record<string, unknown>;
  /** Set when the page belongs to a subpackage. */
  package?: { root: string; name?: string; independent: boolean };
}

export interface ViewBundle {
  format: typeof VIEW_BUNDLE_FORMAT;
  formatVersion: typeof VIEW_BUNDLE_VERSION;
  /** App WXSS on its own, for hosts that apply it to a shared root. */
  appCss: string;
  pages: Record<string, ViewBundlePage>;
  /** Compiled custom component templates, keyed by package path. */
  components: Record<string, SerializedComponent>;
  /** The subpackage grouping declared by `app.json`, when there is one. */
  subPackages?: SubPackage[];
}

export interface BuiltViewBundle {
  bundle: ViewBundle;
  /** Every source file the build read, including `@import` targets. */
  sources: string[];
  diagnostics: Diagnostic[];
}

/** Turn a bundle page back into the compiler's `CompiledWxml` shape. */
export function reviveWxml(
  serialized: SerializedWxml,
  componentTemplates: Readonly<Record<string, CompiledComponent>> = {},
): CompiledWxml {
  if (serialized.wxs !== undefined && !isWxsBundle(serialized.wxs)) {
    throw new Error(`The view bundle for "${serialized.file}" has a malformed WXS bundle.`);
  }
  const compiled: CompiledWxml = {
    file: serialized.file,
    nodes: serialized.nodes,
    templates: new Map(Object.entries(serialized.templates)),
    componentTags: { ...(serialized.componentTags ?? {}) },
    componentTemplates,
    files: serialized.files,
  };
  if (serialized.wxs !== undefined) compiled.wxs = serialized.wxs;
  return compiled;
}

/** The package file entry for a built bundle. */
export function viewBundleFile(bundle: ViewBundle): PackageFileInput {
  return {
    path: VIEW_BUNDLE_PATH,
    bytes: Buffer.from(JSON.stringify(bundle), "utf8"),
  };
}
