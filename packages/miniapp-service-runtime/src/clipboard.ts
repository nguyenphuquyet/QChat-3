/**
 * Clipboard adapter (specification section 8, `wx.setClipboardData` and
 * `wx.getClipboardData`).
 *
 * The host owns the system clipboard; the runtime only sees text. The adapter
 * is optional: without one both APIs answer `API_UNSUPPORTED`, never a fake
 * in-memory clipboard.
 */

export interface ClipboardAdapter {
  /** Current clipboard text; an empty clipboard is `""`. */
  read(): Promise<string> | string;
  write(text: string): Promise<void> | void;
}

/** Node tests and the desktop simulator; never used on a device. */
export class MemoryClipboardAdapter implements ClipboardAdapter {
  private value = "";

  constructor(initial = "") {
    this.value = initial;
  }

  read(): string {
    return this.value;
  }

  write(text: string): void {
    this.value = text;
  }
}
