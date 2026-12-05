/**
 * Upload/download adapter (specification section 8, `wx.uploadFile` and
 * `wx.downloadFile`).
 *
 * The policy (HTTPS only, domain allowlist, size and timeout) stays in the API
 * host, as it does for `wx.request`; the adapter moves bytes. Without one both
 * APIs answer `API_UNSUPPORTED`. Progress, response headers and abort are
 * optional hooks: an adapter that cannot report one simply never calls it.
 */

export interface TransferProgress {
  /** 0-100, or -1 when the total is unknown. */
  progress: number;
  totalBytesSent: number;
  totalBytesExpectedToSend: number;
}

export interface TransferHooks {
  onProgress?: (progress: TransferProgress) => void;
  /** Response headers, delivered before the body is read. */
  onHeaders?: (header: Record<string, string>) => void;
  signal: AbortSignal;
}

export interface UploadRequest {
  url: string;
  /** Sandbox path, already validated against the package. */
  filePath: string;
  /** Multipart field name. */
  name: string;
  header: Readonly<Record<string, string>>;
  formData: Readonly<Record<string, string>>;
  timeoutMs: number;
  maxBytes: number;
}

export interface UploadResult {
  statusCode: number;
  /** Response body as text; the Mini App parses it. */
  data: string;
}

export interface DownloadRequest {
  url: string;
  header: Readonly<Record<string, string>>;
  timeoutMs: number;
  maxBytes: number;
}

export interface DownloadResult {
  statusCode: number;
  /** Sandbox path of the downloaded file. */
  tempFilePath: string;
  bytes: number;
}

export interface TransferAdapter {
  upload(request: UploadRequest, hooks: TransferHooks): Promise<UploadResult>;
  download(request: DownloadRequest, hooks: TransferHooks): Promise<DownloadResult>;
}
