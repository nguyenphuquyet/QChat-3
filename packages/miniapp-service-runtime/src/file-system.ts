/**
 * File-system adapters (specification section 8, `wx.getFileSystemManager`).
 *
 * The SDK owns the page-facing `FileSystemManager`, `Stats` and the top-level
 * saved-file APIs. The host owns the real files under the Mini App sandbox; the
 * adapter never sees a path it may not touch, because the host root is applied
 * by the adapter, not by the page.
 *
 * Binary data crosses the bridge as base64 in `api-host.ts`; at this interface
 * it is `Uint8Array` so a host can hand bytes straight to `dart:io` or Node.
 * Text encodings (`utf8`, `base64`, `hex`, `utf16le`, ...) are decoded in the
 * engine by the SDK: the adapter always receives and returns raw bytes, which
 * keeps every host implementation small and identical.
 *
 * Two adapters exist because the runtime has two call shapes:
 * - `FileSystemAdapter` answers the asynchronous manager methods. It is the
 *   only one the device bridge can reach: the QuickJS/JavaScriptCore service
 *   has no synchronous host call, so its operations cross `qchat.fs` as JSON.
 * - `FileSystemSyncAdapter` answers the `*Sync` methods. A host that can call
 *   the platform synchronously (the Node test harness / desktop simulator)
 *   provides it; the device leaves it absent, and the SDK reports
 *   `API_UNSUPPORTED` instead of faking a synchronous read.
 */

export interface FileStat {
  /** POSIX mode bits (`0o040000` for a directory, `0o100000` for a file). */
  mode: number;
  size: number;
  /** Seconds since the Unix epoch, as WeChat reports them. */
  lastAccessedTime: number;
  lastModifiedTime: number;
}

export interface SavedFileInfo {
  filePath: string;
  size: number;
  /** Seconds since the Unix epoch. */
  createTime: number;
}

export interface FileDigestInfo {
  size: number;
  /** Lower-case hex digest; absent when the host cannot compute it. */
  digest?: string;
}

export interface ZipEntryRequest {
  path: string;
  encoding?: string;
  position?: number;
  length?: number;
}

export interface ZipEntryValue {
  /** Raw bytes of the entry; the SDK decodes the page-facing value. */
  data: Uint8Array;
  errMsg?: string;
}

export type ZipEntryTable = Record<string, ZipEntryValue>;

export interface ReadResult {
  bytesRead: number;
  buffer: Uint8Array;
}

export interface WriteResult {
  bytesWritten: number;
}

/** Asynchronous file operations. Every path is relative to the app sandbox. */
export interface FileSystemAdapter {
  access(path: string): Promise<void>;
  appendFile(path: string, data: Uint8Array): Promise<void>;
  close(fd: number): Promise<void>;
  copyFile(srcPath: string, destPath: string): Promise<void>;
  fstat(fd: number): Promise<FileStat>;
  ftruncate(fd: number, length: number): Promise<void>;
  getFileInfo(filePath: string, digestAlgorithm?: string): Promise<FileDigestInfo>;
  getSavedFileList(): Promise<SavedFileInfo[]>;
  getSavedFileInfo(filePath: string): Promise<SavedFileInfo | null>;
  mkdir(dirPath: string, recursive: boolean): Promise<void>;
  open(filePath: string, flag: string): Promise<number>;
  /** Read into `buffer`; returns the same buffer with the bytes in place. */
  read(
    fd: number,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position?: number,
  ): Promise<ReadResult>;
  readCompressedFile(filePath: string, compressionAlgorithm: string): Promise<Uint8Array>;
  readFile(
    filePath: string,
    position?: number,
    length?: number,
  ): Promise<Uint8Array>;
  readZipEntry(
    filePath: string,
    entries: "all" | readonly ZipEntryRequest[],
    encoding?: string,
  ): Promise<ZipEntryTable>;
  readdir(dirPath: string): Promise<string[]>;
  removeSavedFile(filePath: string): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  rmdir(dirPath: string, recursive: boolean): Promise<void>;
  saveFile(tempFilePath: string): Promise<{ savedFilePath: string }>;
  stat(path: string, recursive: boolean): Promise<FileStat>;
  truncate(filePath: string, length: number): Promise<void>;
  unlink(filePath: string): Promise<void>;
  unzip(zipFilePath: string, targetPath: string): Promise<void>;
  write(
    fd: number,
    data: Uint8Array,
    offset: number,
    length: number,
    position?: number,
  ): Promise<WriteResult>;
  writeFile(filePath: string, data: Uint8Array): Promise<void>;
  /** Open the document in the platform viewer; absent means unsupported. */
  openDocument?(filePath: string, fileType?: string, showMenu?: boolean): Promise<void>;
  /** Save to a user-chosen location (PC only); absent means unsupported. */
  saveFileToDisk?(filePath: string): Promise<void>;
}

/** Synchronous file operations, mirroring the manager's `*Sync` methods. */
export interface FileSystemSyncAdapter {
  accessSync(path: string): void;
  appendFileSync(path: string, data: Uint8Array): void;
  closeSync(fd: number): void;
  copyFileSync(srcPath: string, destPath: string): void;
  fstatSync(fd: number): FileStat;
  ftruncateSync(fd: number, length: number): void;
  mkdirSync(dirPath: string, recursive: boolean): void;
  openSync(filePath: string, flag: string): number;
  readSync(
    fd: number,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position?: number,
  ): ReadResult;
  readCompressedFileSync(filePath: string, compressionAlgorithm: string): Uint8Array;
  readFileSync(filePath: string, position?: number, length?: number): Uint8Array;
  readdirSync(dirPath: string): string[];
  renameSync(oldPath: string, newPath: string): void;
  rmdirSync(dirPath: string, recursive: boolean): void;
  saveFileSync(tempFilePath: string): { savedFilePath: string };
  statSync(path: string, recursive: boolean): FileStat;
  truncateSync(filePath: string, length: number): void;
  unlinkSync(filePath: string): void;
  writeSync(
    fd: number,
    data: Uint8Array,
    offset: number,
    length: number,
    position?: number,
  ): WriteResult;
  writeFileSync(filePath: string, data: Uint8Array): void;
}

/** The `mode` bits `Stats.isDirectory()` and `Stats.isFile()` read. */
export const FILE_MODE_DIRECTORY = 0o040000;
export const FILE_MODE_FILE = 0o100000;
export const FILE_MODE_MASK = 0o170000;

/**
 * Bridge operations the SDK may send through `qchat.fs`. The device host and
 * the Node adapter handle the same strings, so a new operation must be added in
 * three places: the SDK, `api-host.ts` and the Dart host.
 */
export const FILE_OPS = [
  "access",
  "appendFile",
  "close",
  "copyFile",
  "fstat",
  "ftruncate",
  "getFileInfo",
  "getSavedFileList",
  "getSavedFileInfo",
  "mkdir",
  "open",
  "read",
  "readCompressedFile",
  "readFile",
  "readZipEntry",
  "readdir",
  "removeSavedFile",
  "rename",
  "rmdir",
  "saveFile",
  "stat",
  "truncate",
  "unlink",
  "unzip",
  "write",
  "writeFile",
  "openDocument",
  "saveFileToDisk",
] as const;

export type FileOp = (typeof FILE_OPS)[number];
