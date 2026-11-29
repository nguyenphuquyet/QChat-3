import assert from "node:assert/strict";
import test from "node:test";

import { compatibilityRoutes } from "../apps/server/src/modules/v1/compatibility/routes";
import {
  contractCompatibilityStore,
  MATRIX_PATH,
  PINNED_REFERENCE,
  RUNTIME_STATUS,
} from "../apps/server/src/modules/v1/compatibility/store";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type { V1Deps } from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";
import {
  BRIDGE_PROTOCOL,
  BRIDGE_VERSION,
  CONTRACT_VERSION,
  MAX_BRIDGE_MESSAGE_BYTES,
  MAX_PACKAGE_PAGES,
  MAX_PAGE_STACK,
  PACKAGE_FORMAT,
  PACKAGE_FORMAT_VERSION,
  RUNTIME_VERSION,
} from "../packages/miniapp-contracts/src/version";
import { PERMISSIONS_VERSION } from "../packages/miniapp-contracts/src/permissions";

process.env.WEB_ORIGIN = "https://qchat.example";

function setup() {
  const deps: V1Deps = {
    authenticate: async () => {
      throw new ApiError(401, "UNAUTHORIZED");
    },
    rateLimit: async () => {},
    isManager: () => false,
    audit: async () => {},
  };
  return createV1Router(
    compatibilityRoutes(contractCompatibilityStore()),
    deps,
  );
}

const get = (path: string) =>
  new Request(`https://api.qchat.example${path}`);

test("the matrix describes the current runtime and its contract versions", async () => {
  const route = setup();

  const response = await route(get("/api/v1/compatibility"));
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.current, RUNTIME_VERSION);
  assert.equal(body.minimum, RUNTIME_VERSION);
  assert.equal(body.pinnedReference, PINNED_REFERENCE);
  assert.equal(body.matrix, MATRIX_PATH);
  assert.equal(body.entries.length, 1);

  assert.deepEqual(body.entries[0], {
    runtimeVersion: RUNTIME_VERSION,
    status: RUNTIME_STATUS,
    contracts: {
      contract: CONTRACT_VERSION,
      bridge: BRIDGE_VERSION,
      packageFormat: PACKAGE_FORMAT_VERSION,
      permissions: PERMISSIONS_VERSION,
    },
    package: { format: PACKAGE_FORMAT, formatVersion: PACKAGE_FORMAT_VERSION },
    bridge: {
      protocol: BRIDGE_PROTOCOL,
      version: BRIDGE_VERSION,
      maxMessageBytes: MAX_BRIDGE_MESSAGE_BYTES,
    },
    limits: { maxPages: MAX_PACKAGE_PAGES, maxPageStack: MAX_PAGE_STACK },
  });
});

test("the current runtime version is supported", async () => {
  const route = setup();

  const response = await route(get(`/api/v1/compatibility/${RUNTIME_VERSION}`));
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.requested, RUNTIME_VERSION);
  assert.equal(body.runtimeVersion, RUNTIME_VERSION);
  assert.equal(body.supported, true);
  assert.equal(body.reason, "current");
  assert.equal(body.minimum, RUNTIME_VERSION);
  assert.equal(body.entry.runtimeVersion, RUNTIME_VERSION);
});

test("an older, newer or prerelease version is a valid negative answer", async () => {
  const route = setup();

  const older = await route(get("/api/v1/compatibility/0.0.9"));
  assert.equal(older.status, 200);
  const olderBody = (await older.json()).data;
  assert.equal(olderBody.supported, false);
  assert.equal(olderBody.reason, "older");
  assert.equal(olderBody.entry, null);

  const newer = await route(get("/api/v1/compatibility/0.2.0"));
  assert.equal(newer.status, 200);
  const newerBody = (await newer.json()).data;
  assert.equal(newerBody.supported, false);
  assert.equal(newerBody.reason, "newer");

  const prerelease = await route(get("/api/v1/compatibility/0.1.0-beta.1"));
  assert.equal(prerelease.status, 200);
  const prereleaseBody = (await prerelease.json()).data;
  assert.equal(prereleaseBody.supported, false);
  assert.equal(prereleaseBody.reason, "unknown");
});

test("a malformed runtime version is a validation error", async () => {
  const route = setup();

  const response = await route(get("/api/v1/compatibility/not-a-version"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
});

test("both routes are public", async () => {
  const route = setup();

  // No Authorization header: the matrix and the check must still answer.
  assert.equal((await route(get("/api/v1/compatibility"))).status, 200);
  assert.equal(
    (await route(get(`/api/v1/compatibility/${RUNTIME_VERSION}`))).status,
    200,
  );
});
