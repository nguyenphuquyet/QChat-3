/**
 * Media picker adapter (specification section 8, `wx.chooseImage` and
 * `wx.chooseMedia`).
 *
 * The host shows its own picker (the Flutter host uses the WeChat-style picker,
 * ADR 020) and returns files that the Mini App may read through the package
 * sandbox. The runtime never opens the gallery itself: without an adapter both
 * APIs answer `API_UNSUPPORTED`.
 */

export type MediaKind = "image" | "video";
export type MediaSource = "album" | "camera";
export type MediaSize = "original" | "compressed";

export interface MediaFile {
  /** Sandbox path the Mini App may pass to `wx.uploadFile` or `<image>`. */
  path: string;
  /** Byte size of the picked file. */
  size: number;
  kind: MediaKind;
  /** Optional metadata the picker measured; absent fields stay absent. */
  width?: number;
  height?: number;
  /** Video duration in seconds. */
  duration?: number;
}

export interface MediaPickRequest {
  /** `chooseImage` or `chooseMedia`; the host may draw a different title. */
  api: "wx.chooseImage" | "wx.chooseMedia";
  count: number;
  kinds: readonly MediaKind[];
  sources: readonly MediaSource[];
  sizes: readonly MediaSize[];
  /** Video budget in seconds, from `maxDuration`. */
  maxDurationSeconds: number;
  camera: "back" | "front";
}

export interface MediaAdapter {
  /** Resolve with the picked files; reject with `ApiAdapterError`. */
  choose(request: MediaPickRequest): Promise<readonly MediaFile[]>;
}
