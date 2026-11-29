/**
 * Device adapters (specification section 8, `wx.scanCode` and `wx.getLocation`).
 *
 * Both APIs need a real device surface: a full-screen scanner and the platform
 * location provider. The runtime owns validation and the permission gate; the
 * host owns the screen and the fix. Without an adapter the API answers
 * `API_UNSUPPORTED`.
 */

export interface ScanRequest {
  onlyFromCamera: boolean;
  scanTypes: readonly string[];
}

export interface ScanResult {
  result: string;
  /** `QR_CODE`, `EAN_13`, ... as the scanner reports it. */
  scanType: string;
  charSet?: string;
  /** Sandbox path of the captured image, when the host saved one. */
  path?: string;
}

export interface ScannerAdapter {
  scan(request: ScanRequest): Promise<ScanResult>;
}

export type LocationType = "wgs84" | "gcj02";

export interface LocationRequest {
  type: LocationType;
  highAccuracy: boolean;
  /** Precise-fix budget in milliseconds; absent means the host default. */
  highAccuracyExpireMs?: number;
}

export interface LocationResult {
  latitude: number;
  longitude: number;
  speed?: number;
  accuracy?: number;
  altitude?: number;
  verticalAccuracy?: number;
  horizontalAccuracy?: number;
}

export interface LocationAdapter {
  get(request: LocationRequest): Promise<LocationResult>;
}
