import assert from "node:assert/strict";
import test from "node:test";

import { storeRoutes } from "../apps/server/src/modules/v1/distribution/routes";
import {
  notFound,
  storeDownloadPath,
  STORE_CHANNEL,
  type StoreAppDetail,
  type StoreAppView,
  type StoreDownload,
  type StoreLocation,
  type StoreLocationResolver,
  type StorePackageView,
  type StoreStore,
} from "../apps/server/src/modules/v1/distribution/store";
import {
  resolveReleaseCohort,
  rolloutBucket,
} from "../apps/server/src/modules/v1/shared/rollout";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type {
  V1Auth,
  V1Deps,
} from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";

process.env.WEB_ORIGIN = "https://qchat.example";

const NOW = "2026-11-29T00:00:00.000Z";

const PKG: StorePackageView = {
  format: "qchat-miniapp-bundle",
  baseLibVersion: "2.25.3",
  minRuntimeVersion: "1.4.0",
  entry: "pages/index",
  pages: ["pages/index", "pages/about"],
  permissions: ["network", "storage"],
};

type Package = StorePackageView & {
  version: string;
  storageKey: string;
  sha256: string;
  bytes: number;
};

type App = {
  appId: string;
  name: string;
  description: string;
  iconUrl: string;
  category: string;
  developerName: string;
  supportUrl: string;
  privacyUrl: string;
  status: "PUBLISHED" | "SUSPENDED" | "REVOKED";
  current: Package | null;
  previous: Package | null;
  rolloutPercent: number;
  corrupt?: boolean;
  /// A stable release whose package predates the Slice 6 cutover. Hidden like a
  /// suspended app, while `corrupt` is a current bundle that fails validation.
  legacy?: boolean;
};

function memoryStore() {
  const apps = new Map<string, App>();
  const locations: { key: string; origin: string }[] = [];

  const location: StoreLocationResolver = async (key, origin) => {
    locations.push({ key, origin });
    return {
      url: `https://download.example/${key.split("/").at(-1)}`,
      expiresAt: "2026-11-29T00:02:00.000Z",
    };
  };

  const pick = (app: App, userId: string) => {
    const cohort = resolveReleaseCohort(
      {
        versionId: "current",
        previousVersionId: app.previous ? "previous" : null,
        rolloutPercent: app.rolloutPercent,
      },
      app.appId,
      STORE_CHANNEL,
      userId,
    );
    return {
      cohort: cohort.cohort,
      target:
        cohort.cohort === "previous" && app.previous
          ? app.previous
          : app.current!,
    };
  };

  const visible = (app: App) =>
    app.status === "PUBLISHED" && app.current !== null && !app.legacy;

  const store: StoreStore = {
    async list(): Promise<StoreAppView[]> {
      return [...apps.values()].filter(visible).map((app) => {
        if (app.corrupt) throw new ApiError(500, "PACKAGE_MANIFEST_INVALID");
        return {
          appId: app.appId,
          name: app.name,
          description: app.description,
          iconUrl: app.iconUrl,
          category: app.category,
          developerName: app.developerName,
          version: app.current!.version,
          minRuntimeVersion: app.current!.minRuntimeVersion,
          permissions: app.current!.permissions,
          updatedAt: NOW,
        };
      });
    },

    async detail(appId, userId): Promise<StoreAppDetail> {
      const app = apps.get(appId);
      if (!app || !visible(app)) notFound();
      if (app.corrupt) throw new ApiError(500, "PACKAGE_MANIFEST_INVALID");
      const { cohort, target } = pick(app, userId);
      return {
        appId: app.appId,
        name: app.name,
        description: app.description,
        iconUrl: app.iconUrl,
        category: app.category,
        developerName: app.developerName,
        minRuntimeVersion: target.minRuntimeVersion,
        permissions: target.permissions,
        updatedAt: NOW,
        supportUrl: app.supportUrl,
        privacyUrl: app.privacyUrl,
        version: target.version,
        cohort,
        package: {
          format: target.format,
          baseLibVersion: target.baseLibVersion,
          minRuntimeVersion: target.minRuntimeVersion,
          entry: target.entry,
          pages: target.pages,
          permissions: target.permissions,
        },
        release: {
          channel: STORE_CHANNEL,
          version: app.current!.version,
          previousVersion: app.previous?.version ?? null,
          rolloutPercent: app.rolloutPercent,
          updatedAt: NOW,
        },
        downloadPath: storeDownloadPath(app.appId),
      };
    },

    async download(appId, userId, origin): Promise<StoreDownload> {
      const app = apps.get(appId);
      if (!app || !visible(app)) notFound();
      if (app.corrupt) throw new ApiError(500, "PACKAGE_MANIFEST_INVALID");
      const { cohort, target } = pick(app, userId);
      const download: StoreLocation = await location(target.storageKey, origin);
      return {
        appId: app.appId,
        channel: STORE_CHANNEL,
        version: target.version,
        cohort,
        sha256: target.sha256,
        bytes: target.bytes,
        package: {
          format: target.format,
          baseLibVersion: target.baseLibVersion,
          minRuntimeVersion: target.minRuntimeVersion,
          entry: target.entry,
          pages: target.pages,
          permissions: target.permissions,
        },
        download,
      };
    },
  };

  return {
    store,
    location,
    locations,
    apps,
    add: (options: Partial<App> = {}) => {
      const appId = options.appId ?? "acme.notes";
      const app: App = {
        appId,
        name: "Acme Notes",
        description: "Notes that work offline",
        iconUrl: "https://cdn.example/acme.png",
        category: "productivity",
        developerName: "Acme",
        supportUrl: "https://acme.example/support",
        privacyUrl: "https://acme.example/privacy",
        status: "PUBLISHED",
        current: {
          ...PKG,
          version: "1.2.0",
          storageKey: `artifacts/${appId}/b1/${"a".repeat(64)}.qxpkg`,
          sha256: "a".repeat(64),
          bytes: 8192,
        },
        previous: null,
        rolloutPercent: 100,
        ...options,
      };
      apps.set(appId, app);
      return app;
    },
  };
}

const identity = (userId: string): V1Auth => ({
  userId,
  sessionId: `s-${userId}`,
  role: "USER",
  permissions: [],
});

function setup(extraUsers: string[] = []) {
  const memory = memoryStore();
  const sessions: Record<string, V1Auth> = {
    good: identity("u1"),
    u2: identity("u2"),
  };
  for (const user of extraUsers) sessions[user] = identity(user);
  const deps: V1Deps = {
    authenticate: async (token) => {
      const session = sessions[token];
      if (!session) throw new ApiError(401, "UNAUTHORIZED");
      return session;
    },
    rateLimit: async () => {},
    isManager: () => false,
    audit: async () => {},
  };
  return {
    ...memory,
    route: createV1Router(storeRoutes(memory.store), deps),
  };
}

const get = (path: string, token = "good") =>
  new Request(`https://api.qchat.example${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });

test("the store lists published apps with a stable release", async () => {
  const { route, add } = setup();
  add();
  add({ appId: "acme.timer", name: "Acme Timer" });

  const response = await route(get("/api/v1/store/apps"));
  assert.equal(response.status, 200);
  const body = (await response.json()).data;
  assert.equal(body.items.length, 2);
  assert.deepEqual(body.items[0], {
    appId: "acme.notes",
    name: "Acme Notes",
    description: "Notes that work offline",
    iconUrl: "https://cdn.example/acme.png",
    category: "productivity",
    developerName: "Acme",
    version: "1.2.0",
    minRuntimeVersion: "1.4.0",
    permissions: ["network", "storage"],
    updatedAt: NOW,
  });
});

test("detail discloses permissions and compatibility fields", async () => {
  const { route, add } = setup();
  const app = add();

  const response = await route(get(`/api/v1/store/apps/${app.appId}`));
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.appId, "acme.notes");
  assert.equal(body.version, "1.2.0");
  assert.equal(body.cohort, "current");
  assert.deepEqual(body.package, PKG);
  assert.deepEqual(body.permissions, ["network", "storage"]);
  assert.equal(body.supportUrl, "https://acme.example/support");
  assert.equal(body.privacyUrl, "https://acme.example/privacy");
  assert.deepEqual(body.release, {
    channel: "stable",
    version: "1.2.0",
    previousVersion: null,
    rolloutPercent: 100,
    updatedAt: NOW,
  });
  assert.equal(body.downloadPath, "/api/v1/store/apps/acme.notes/download");
  assert.equal(body.storageKey, undefined);
});

test("a download returns the exact signed URL for the cohort", async () => {
  const { route, add, locations } = setup();
  const app = add();

  const response = await route(get(`/api/v1/store/apps/${app.appId}/download`));
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.appId, "acme.notes");
  assert.equal(body.channel, "stable");
  assert.equal(body.version, "1.2.0");
  assert.equal(body.cohort, "current");
  assert.equal(body.sha256, app.current!.sha256);
  assert.equal(body.bytes, 8192);
  assert.deepEqual(body.package, PKG);
  assert.deepEqual(body.download, {
    url: `https://download.example/${app.current!.sha256}.qxpkg`,
    expiresAt: "2026-11-29T00:02:00.000Z",
  });
  assert.deepEqual(locations, [
    {
      key: app.current!.storageKey,
      origin: "https://api.qchat.example",
    },
  ]);
  assert.equal(body.storageKey, undefined);
});

test("a partial rollout sends each cohort to its version", async () => {
  const users = Array.from({ length: 100 }, (_, index) => `user-${index}`);
  const low = users.find(
    (user) => rolloutBucket("acme.notes", STORE_CHANNEL, user) < 50,
  )!;
  const high = users.find(
    (user) => rolloutBucket("acme.notes", STORE_CHANNEL, user) >= 50,
  )!;

  const { route, add, locations } = setup([low, high]);
  const app = add({
    rolloutPercent: 50,
    previous: {
      ...PKG,
      version: "1.1.0",
      storageKey: `artifacts/acme.notes/b0/${"b".repeat(64)}.qxpkg`,
      sha256: "b".repeat(64),
      bytes: 4096,
    },
  });

  const current = await route(
    get(`/api/v1/store/apps/${app.appId}/download`, low),
  );
  assert.equal(current.status, 200);
  const currentBody = (await current.json()).data;
  assert.equal(currentBody.version, "1.2.0");
  assert.equal(currentBody.cohort, "current");
  assert.equal(
    currentBody.download.url,
    `https://download.example/${"a".repeat(64)}.qxpkg`,
  );

  const previous = await route(
    get(`/api/v1/store/apps/${app.appId}/download`, high),
  );
  assert.equal(previous.status, 200);
  const previousBody = (await previous.json()).data;
  assert.equal(previousBody.version, "1.1.0");
  assert.equal(previousBody.cohort, "previous");
  assert.equal(
    previousBody.download.url,
    `https://download.example/${"b".repeat(64)}.qxpkg`,
  );

  assert.deepEqual(locations, [
    { key: app.current!.storageKey, origin: "https://api.qchat.example" },
    { key: app.previous!.storageKey, origin: "https://api.qchat.example" },
  ]);
});

test("a suspended, revoked or unknown app is APP_NOT_FOUND", async () => {
  const { route, add } = setup();
  const suspended = add({ appId: "acme.suspended", status: "SUSPENDED" });
  const revoked = add({ appId: "acme.revoked", status: "REVOKED" });

  for (const appId of ["acme.suspended", "acme.revoked", "acme.missing"]) {
    const detail = await route(get(`/api/v1/store/apps/${appId}`));
    assert.equal(detail.status, 404);
    assert.equal((await detail.json()).error.code, "APP_NOT_FOUND");

    const download = await route(get(`/api/v1/store/apps/${appId}/download`));
    assert.equal(download.status, 404);
    assert.equal((await download.json()).error.code, "APP_NOT_FOUND");
  }

  assert.equal(suspended.status, "SUSPENDED");
  assert.equal(revoked.status, "REVOKED");
});

test("a corrupt manifest fails loudly", async () => {
  const { route, add } = setup();
  add({ appId: "acme.corrupt", corrupt: true });

  const response = await route(get("/api/v1/store/apps/acme.corrupt"));
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error.code, "PACKAGE_MANIFEST_INVALID");
});

test("a legacy pre-cutover release is hidden, never fatal", async () => {
  const { route, add } = setup();
  add();
  add({ appId: "acme.legacy", name: "Legacy", legacy: true });

  // The listing must still answer for the apps the current runtime can
  // install, instead of failing the whole catalogue on one old package.
  const list = await route(get("/api/v1/store/apps"));
  assert.equal(list.status, 200);
  const items = (await list.json()).data.items;
  assert.deepEqual(
    items.map((item: { appId: string }) => item.appId),
    ["acme.notes"],
  );

  // Hidden means indistinguishable from unknown, exactly like a suspended app.
  for (const path of [
    "/api/v1/store/apps/acme.legacy",
    "/api/v1/store/apps/acme.legacy/download",
  ]) {
    const response = await route(get(path));
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, "APP_NOT_FOUND");
  }
});

test("the store needs a QChat session and a valid app id", async () => {
  const { route } = setup();

  const anonymous = await route(
    new Request("https://api.qchat.example/api/v1/store/apps"),
  );
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).error.code, "UNAUTHORIZED");

  const invalid = await route(get("/api/v1/store/apps/Not%20An%20App"));
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, "VALIDATION_ERROR");
});
