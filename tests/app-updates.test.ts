import test from "node:test";
import assert from "node:assert/strict";
import {
  compareVersions,
  isNewerRelease,
  isReleasePlatform,
} from "../apps/server/src/services/app-updates";

test("version comparison follows the dotted parts", () => {
  assert.equal(compareVersions("1.2.0", "1.1.9"), 1);
  assert.equal(compareVersions("1.1.0", "1.1.0"), 0);
  assert.equal(compareVersions("v1.0.9", "1.1.0"), -1);
  assert.equal(compareVersions("2.0", "1.9.9"), 1);
});

test("a higher build wins even when the version string is unchanged", () => {
  assert.equal(
    isNewerRelease(
      { version: "1.1.0", build: 7 },
      { version: "1.1.0", build: 6 },
    ),
    true,
  );
  assert.equal(
    isNewerRelease(
      { version: "1.1.0", build: 6 },
      { version: "1.1.0", build: 6 },
    ),
    false,
  );
  assert.equal(
    isNewerRelease(
      { version: "1.1.0", build: 5 },
      { version: "1.1.0", build: 6 },
    ),
    false,
  );
});

test("without builds the version decides", () => {
  assert.equal(
    isNewerRelease(
      { version: "1.1.1", build: 0 },
      { version: "1.1.0", build: 0 },
    ),
    true,
  );
  assert.equal(
    isNewerRelease(
      { version: "1.0.9", build: 0 },
      { version: "1.1.0", build: 0 },
    ),
    false,
  );
});

test("only the two mobile platforms are accepted", () => {
  assert.equal(isReleasePlatform("android"), true);
  assert.equal(isReleasePlatform("ios"), true);
  assert.equal(isReleasePlatform("web"), false);
});
