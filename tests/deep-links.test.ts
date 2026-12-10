import test from "node:test";
import assert from "node:assert/strict";
import { resolveDeepLink } from "../apps/server/src/services/deep-links";
import {
  androidAssetLinks,
  androidCertFingerprints,
  appleAppSiteAssociation,
  universalLinkPaths,
} from "../apps/server/src/services/app-links";

const origin = "https://chat.nguyenphuquyet.online";

/// The same split Next hands a `[...rest]` page: decoded path segments plus the
/// query string.
function target(url: string) {
  const parsed = new URL(url, origin);
  const segments = parsed.pathname
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => decodeURIComponent(segment));
  return resolveDeepLink(segments, parsed.searchParams);
}

test("a profile link opens the QChat id lookup", () => {
  const link = target("/u/abc123");
  assert.equal(link?.kind, "user");
  assert.equal(link?.scheme, "qchat://user/abc123");
  assert.equal(target("/user/abc123")?.kind, "user");
});

test("chat, group and the short group alias share one screen", () => {
  for (const path of ["/chat/2f5c", "/group/2f5c", "/g/2f5c"]) {
    const link = target(path);
    assert.equal(link?.kind, "chat", path);
    assert.equal(link?.scheme, "qchat://chat/2f5c", path);
  }
});

test("a Mini App keeps a valid channel and drops an invalid one", () => {
  assert.equal(
    target("/miniapp/qchat.hello?channel=dev")?.scheme,
    "qchat://miniapp/qchat.hello?channel=dev",
  );
  assert.equal(
    target("/miniApps/qchat.hello")?.scheme,
    "qchat://miniapp/qchat.hello",
  );
  assert.equal(
    target("/miniapp/qchat.hello?channel=a%2Fb")?.scheme,
    "qchat://miniapp/qchat.hello",
  );
});

test("a payment link names the recipient", () => {
  assert.equal(target("/pay/abc123")?.kind, "pay");
  assert.equal(target("/pay/abc123")?.scheme, "qchat://pay/abc123");
});

test("moments carries the author only when it is a valid id", () => {
  assert.equal(target("/moments")?.scheme, "qchat://moments");
  assert.equal(
    target("/moments?authorId=abc123")?.scheme,
    "qchat://moments?authorId=abc123",
  );
  assert.equal(
    target("/moments?authorId=a%2Fb")?.scheme,
    "qchat://moments",
  );
});

test("the remaining destinations resolve", () => {
  assert.equal(target("/scan")?.scheme, "qchat://scan");
  assert.equal(target("/settings")?.scheme, "qchat://settings");
  assert.equal(
    target("/settings/display")?.scheme,
    "qchat://settings/display",
  );
  assert.equal(target("/profile")?.scheme, "qchat://profile");
  assert.equal(target("/friends")?.scheme, "qchat://friends");
  assert.equal(target("/stickers")?.scheme, "qchat://stickers");
  assert.equal(target("/stickers/pack-1")?.scheme, "qchat://stickers/pack-1");
  assert.equal(target("/media/m-1")?.scheme, "qchat://media/m-1");
});

test("a link that is not a destination is refused", () => {
  assert.equal(target("/"), null);
  assert.equal(target("/developer"), null);
  assert.equal(target("/u"), null);
  assert.equal(target("/chat"), null);
  assert.equal(target("/pay"), null);
  assert.equal(target("/media"), null);
  assert.equal(target("/unknown/abc"), null);
});

test("an id cannot climb out of its path", () => {
  assert.equal(target("/u/.."), null);
  assert.equal(target("/u/a%2Fb"), null);
  assert.equal(target("/chat/%2e%2e"), null);
});

test("both well-known files claim nothing without signing variables", () => {
  const saved = {
    sha: process.env.ANDROID_APP_LINK_SHA256,
    team: process.env.APPLE_TEAM_ID,
  };
  delete process.env.ANDROID_APP_LINK_SHA256;
  delete process.env.APPLE_TEAM_ID;
  try {
    assert.deepEqual(androidAssetLinks(), []);
    const aasa = appleAppSiteAssociation();
    assert.deepEqual(aasa.applinks.details, []);
  } finally {
    if (saved.sha === undefined) delete process.env.ANDROID_APP_LINK_SHA256;
    else process.env.ANDROID_APP_LINK_SHA256 = saved.sha;
    if (saved.team === undefined) delete process.env.APPLE_TEAM_ID;
    else process.env.APPLE_TEAM_ID = saved.team;
  }
});

test("fingerprints are normalised and several may be listed", () => {
  const saved = process.env.ANDROID_APP_LINK_SHA256;
  const hex = "ab".repeat(32);
  const other = "cd".repeat(32);
  process.env.ANDROID_APP_LINK_SHA256 = `${hex}, ${other} not-a-fingerprint`;
  try {
    const fingerprints = androidCertFingerprints();
    assert.deepEqual(fingerprints, [
      "AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB",
      "CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD:CD",
    ]);
    const assetLinks = androidAssetLinks();
    assert.equal(assetLinks.length, 1);
    assert.equal(
      assetLinks[0].target.package_name,
      "com.nguyenphuquyet.chat",
    );
    assert.equal(assetLinks[0].target.sha256_cert_fingerprints.length, 2);
  } finally {
    if (saved === undefined) delete process.env.ANDROID_APP_LINK_SHA256;
    else process.env.ANDROID_APP_LINK_SHA256 = saved;
  }
});

test("the Apple file names the team and every shared path", () => {
  const saved = process.env.APPLE_TEAM_ID;
  process.env.APPLE_TEAM_ID = "ABCDE12345";
  try {
    const aasa = appleAppSiteAssociation();
    const details = aasa.applinks.details;
    assert.equal(details.length, 1);
    assert.deepEqual(details[0].appIDs, [
      "ABCDE12345.com.nguyenphuquyet.chat",
    ]);
    const paths: string[] = details[0].components.map(
      (component) => component["/"],
    );
    const expected: string[] = [...universalLinkPaths];
    assert.deepEqual(paths, expected);
    for (const path of expected) {
      assert.ok(paths.includes(path), `the Apple file covers ${path}`);
    }
  } finally {
    if (saved === undefined) delete process.env.APPLE_TEAM_ID;
    else process.env.APPLE_TEAM_ID = saved;
  }
});

test("an invalid team id claims no app instead of a broken appID", () => {
  const saved = process.env.APPLE_TEAM_ID;
  process.env.APPLE_TEAM_ID = "not-a-team";
  try {
    assert.deepEqual(appleAppSiteAssociation().applinks.details, []);
  } finally {
    if (saved === undefined) delete process.env.APPLE_TEAM_ID;
    else process.env.APPLE_TEAM_ID = saved;
  }
});
