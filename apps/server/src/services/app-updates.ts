import { db } from "./db";

/**
 * App releases are the rows the admin console manages and the mobile client
 * checks on launch.
 *
 * The client sends the version and build it is running; the newest enabled row
 * for its platform decides whether an update exists. A row marked `force` makes
 * the dialog non-dismissible, and its `url` is the link behind "Cập nhật ngay".
 */
export const releasePlatforms = ["android", "ios"] as const;
export type ReleasePlatform = (typeof releasePlatforms)[number];

export type AppReleaseRow = {
  id: string;
  platform: string;
  version: string;
  build: number;
  url: string;
  notes: string;
  force: boolean;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type AppUpdateCheck = {
  updateAvailable: boolean;
  latest: {
    version: string;
    build: number;
    force: boolean;
    url: string;
    notes: string;
  } | null;
};

export function isReleasePlatform(value: string): value is ReleasePlatform {
  return (releasePlatforms as readonly string[]).includes(value);
}

/** Compare dotted versions, ignoring a leading `v` and any pre-release tail. */
export function compareVersions(a: string, b: string): number {
  const parts = (value: string) =>
    value
      .trim()
      .replace(/^v/i, "")
      .split(/[.+-]/)
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10) || 0);
  const left = parts(a);
  const right = parts(b);
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * A release is newer when its build number is higher, or, when the build
 * numbers do not decide it, when its dotted version is higher. Builds default
 * to 0 for rows created before a build number was entered.
 */
export function isNewerRelease(
  latest: { version: string; build: number },
  current: { version: string; build: number },
): boolean {
  if (latest.build !== current.build) return latest.build > current.build;
  return compareVersions(latest.version, current.version) > 0;
}

export async function checkAppUpdate(
  platform: ReleasePlatform,
  version: string,
  build: number,
): Promise<AppUpdateCheck> {
  const releases = await db.appRelease.findMany({
    where: { platform, enabled: true },
  });
  releases.sort((left, right) =>
    isNewerRelease(left, right) ? -1 : isNewerRelease(right, left) ? 1 : 0,
  );
  const latest = releases[0];
  if (!latest) return { updateAvailable: false, latest: null };
  return {
    updateAvailable: isNewerRelease(latest, { version, build }),
    latest: {
      version: latest.version,
      build: latest.build,
      force: latest.force,
      url: latest.url,
      notes: latest.notes,
    },
  };
}
