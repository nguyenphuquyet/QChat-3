/**
 * Runtime color-scheme control (specification section 4.4, ADR 006 item 2).
 *
 * The developer declares `qxColorScheme`; the QChat-namespaced
 * `qchat.setColorScheme` changes that declaration at run time. The host owns
 * the declaration, the resolved theme and the view update; the API host only
 * validates the value and forwards it, so the runtime has one owner of the
 * theme (ADR 006 "one place").
 */

import type { ColorScheme, MiniAppError, ResolvedTheme } from "@qchat/miniapp-contracts";

export interface ThemeControl {
  /**
   * Apply the new declaration for this app. The host re-resolves the current
   * page, updates the view root and pushes `wx.onThemeChange` itself.
   */
  setColorScheme(scheme: ColorScheme):
    | { ok: true; theme: ResolvedTheme }
    | { ok: false; error: MiniAppError };
}
