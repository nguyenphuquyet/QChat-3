/**
 * Audio playback adapter (`wx.createInnerAudioContext` and
 * `wx.getBackgroundAudioManager`, PHASE 6).
 *
 * The page object lives in the engine; the host owns the real player. One
 * context is one task id (`a1`, `b1`), and every event the player emits crosses
 * the bridge through the same task channel the socket tasks use. A host without
 * an audio backend answers `API_UNSUPPORTED`; it never reports a play that did
 * not happen.
 */

/** A request to start (or restart) playback for one context. */
export interface AudioPlayRequest {
  /** Sandbox path or http(s) URL, exactly as the page set it. */
  src: string;
  /** Seconds to start from; 0 means the beginning. */
  startTime: number;
  loop: boolean;
  /** 0–1. */
  volume: number;
  /** 0.5–2. */
  playbackRate: number;
  /** Whether the device mute switch silences this context. */
  obeyMuteSwitch: boolean;
  /** `getBackgroundAudioManager` contexts keep playing in the background. */
  background: boolean;
}

/** Options from `wx.setInnerAudioOption`. */
export interface AudioOptionRequest {
  mixWithOther?: boolean;
  obeyMuteSwitch?: boolean;
  speakerOn?: boolean;
}

/** The events a player reports; each maps to an `on*` SDK method. */
export type AudioEventName =
  | "canplay"
  | "play"
  | "pause"
  | "stop"
  | "ended"
  | "timeUpdate"
  | "error"
  | "seeking"
  | "seeked"
  | "waiting";

export interface AudioHandle {
  /** Load (when `src` changed) and play. */
  play(request: AudioPlayRequest): Promise<void> | void;
  pause(): Promise<void> | void;
  stop(): Promise<void> | void;
  seek(positionSeconds: number): Promise<void> | void;
  /** Release the native player. Called by `destroy` and session teardown. */
  destroy(): Promise<void> | void;
}

/** Emits one task event into the engine. */
export type AudioEmitter = (event: AudioEventName, data: Record<string, unknown>) => void;

export interface AudioAdapter {
  /**
   * Allocate one player. `contextId` is the task id, used only for logging; the
   * returned handle is the only way to drive it.
   */
  open(contextId: string, background: boolean, emit: AudioEmitter): Promise<AudioHandle> | AudioHandle;
  /** Apply global playback options; absent means the API is unsupported. */
  setOption?(options: AudioOptionRequest): Promise<void> | void;
  /** Audio sources this device can record from; absent means unsupported. */
  sources?(): Promise<readonly string[]> | readonly string[];
}
