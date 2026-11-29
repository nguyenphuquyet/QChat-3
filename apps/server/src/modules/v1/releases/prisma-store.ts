/**
 * Prisma implementation of `ReleaseStore` (M9 task 8).
 *
 * Every read is scoped through `MiniApp.developerId`. A publish and a rollback
 * run in one transaction: the release row and its event are written together,
 * and the row update is guarded by the `updatedAt` that was read, so two
 * concurrent publishes cannot both "win" and leave an event that describes a
 * state that never existed.
 */

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import {
  planPublish,
  requireReleaseWriter,
  type PublishInput,
  type ReleaseAction,
  type ReleaseCaller,
  type ReleaseChannel,
  type ReleaseEventView,
  type ReleaseStore,
  type ReleaseView,
} from "./store";

const VERSION_SELECT = { id: true, version: true, status: true } as const;

const RELEASE_SELECT = {
  id: true,
  channel: true,
  rolloutPercent: true,
  createdAt: true,
  updatedAt: true,
  miniApp: { select: { appId: true } },
  version: { select: VERSION_SELECT },
  previousVersion: { select: VERSION_SELECT },
} as const;

const EVENT_SELECT = {
  id: true,
  channel: true,
  action: true,
  versionId: true,
  fromVersionId: true,
  rolloutPercent: true,
  actorId: true,
  note: true,
  createdAt: true,
} as const;

type ReleaseRow = {
  id: string;
  channel: string;
  rolloutPercent: number;
  createdAt: Date;
  updatedAt: Date;
  miniApp: { appId: string };
  version: { id: string; version: string; status: string };
  previousVersion: { id: string; version: string; status: string } | null;
};

type EventRow = {
  id: string;
  channel: string;
  action: string;
  versionId: string;
  fromVersionId: string | null;
  rolloutPercent: number;
  actorId: string;
  note: string;
  createdAt: Date;
};

function view(row: ReleaseRow): ReleaseView {
  return {
    id: row.id,
    appId: row.miniApp.appId,
    channel: row.channel as ReleaseChannel,
    version: row.version,
    previousVersion: row.previousVersion,
    rolloutPercent: row.rolloutPercent,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function eventView(row: EventRow): ReleaseEventView {
  return {
    id: row.id,
    channel: row.channel,
    action: row.action as ReleaseAction,
    versionId: row.versionId,
    fromVersionId: row.fromVersionId,
    rolloutPercent: row.rolloutPercent,
    actorId: row.actorId,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

async function ownedAppId(appId: string, developerId: string) {
  const app = await db.miniApp.findFirst({
    where: { appId, developerId },
    select: { id: true },
  });
  if (!app) throw new ApiError(404, "NOT_FOUND");
  return app.id;
}

/** A release may not be changed while the app is suspended or revoked. */
function assertAppActive(status: string) {
  if (status === "REVOKED") throw new ApiError(409, "APP_REVOKED");
  if (status === "SUSPENDED") throw new ApiError(409, "APP_SUSPENDED");
}

export function prismaReleaseStore(): ReleaseStore {
  return {
    async list(caller: ReleaseCaller, appId) {
      const miniAppId = await ownedAppId(appId, caller.developerId);
      const [releases, events] = await Promise.all([
        db.miniAppChannelRelease.findMany({
          where: { miniAppId },
          orderBy: { channel: "asc" },
          select: RELEASE_SELECT,
        }),
        db.miniAppReleaseEvent.findMany({
          where: { miniAppId },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: EVENT_SELECT,
        }),
      ]);
      return {
        items: (releases as ReleaseRow[]).map(view),
        events: (events as EventRow[]).map(eventView),
      };
    },

    async publish(caller: ReleaseCaller, appId, input: PublishInput) {
      requireReleaseWriter(caller);
      return db.$transaction(async (tx) => {
        const app = await tx.miniApp.findFirst({
          where: { appId, developerId: caller.developerId },
          select: { id: true, status: true },
        });
        if (!app) throw new ApiError(404, "NOT_FOUND");
        assertAppActive(app.status);

        const target = await tx.miniAppVersionState.findFirst({
          where: { id: input.versionId, miniAppId: app.id },
          select: { id: true, status: true },
        });
        if (!target) throw new ApiError(404, "VERSION_NOT_FOUND");
        if (target.status !== "PUBLISHED")
          throw new ApiError(409, "VERSION_REVOKED");

        const current = await tx.miniAppChannelRelease.findUnique({
          where: {
            miniAppId_channel: { miniAppId: app.id, channel: input.channel },
          },
          select: {
            id: true,
            versionId: true,
            previousVersionId: true,
            rolloutPercent: true,
            updatedAt: true,
          },
        });

        if (input.expectedUpdatedAt !== undefined) {
          const seen = current?.updatedAt.toISOString();
          if (seen !== input.expectedUpdatedAt)
            throw new ApiError(409, "RELEASE_CONFLICT");
        }

        const rollout = input.rolloutPercent ?? 100;
        const plan = planPublish({
          current: current
            ? {
                versionId: current.versionId,
                previousVersionId: current.previousVersionId,
                rolloutPercent: current.rolloutPercent,
              }
            : null,
          targetVersionId: target.id,
          rolloutPercent: rollout,
        });
        if (!plan.ok) throw new ApiError(409, plan.code);

        if (plan.rolloutPercent < 100 && plan.previousVersionId) {
          const previous = await tx.miniAppVersionState.findUnique({
            where: { id: plan.previousVersionId },
            select: { status: true },
          });
          if (!previous || previous.status !== "PUBLISHED")
            throw new ApiError(409, "VERSION_REVOKED");
        }

        const action: ReleaseAction = plan.action;
        let releaseId: string;
        if (current) {
          const updated = await tx.miniAppChannelRelease.updateMany({
            where: { id: current.id, updatedAt: current.updatedAt },
            data: {
              versionId: target.id,
              previousVersionId: plan.previousVersionId,
              rolloutPercent: plan.rolloutPercent,
            },
          });
          if (updated.count !== 1)
            throw new ApiError(409, "RELEASE_CONFLICT");
          releaseId = current.id;
        } else {
          const created = await tx.miniAppChannelRelease.create({
            data: {
              miniAppId: app.id,
              channel: input.channel,
              versionId: target.id,
              previousVersionId: plan.previousVersionId,
              rolloutPercent: plan.rolloutPercent,
            },
            select: { id: true },
          });
          releaseId = created.id;
        }

        await tx.miniAppReleaseEvent.create({
          data: {
            miniAppId: app.id,
            releaseId,
            channel: input.channel,
            action,
            versionId: target.id,
            fromVersionId: current?.versionId ?? null,
            rolloutPercent: plan.rolloutPercent,
            actorId: caller.userId,
            note: input.note ?? "",
          },
        });

        // A first release publishes a DRAFT app (ADR 024 and 030). Suspension,
        // restore and revocation stay operator-only, so only DRAFT moves here.
        // A zero count means the status changed while this publish ran.
        if (app.status === "DRAFT") {
          const published = await tx.miniApp.updateMany({
            where: { id: app.id, status: "DRAFT" },
            data: { status: "PUBLISHED" },
          });
          if (published.count !== 1)
            throw new ApiError(409, "APP_STATUS_CONFLICT");
        }

        const row = await tx.miniAppChannelRelease.findUniqueOrThrow({
          where: { id: releaseId },
          select: RELEASE_SELECT,
        });
        return view(row as ReleaseRow);
      });
    },

    async rollback(caller: ReleaseCaller, releaseId, note) {
      requireReleaseWriter(caller);
      return db.$transaction(async (tx) => {
        const current = await tx.miniAppChannelRelease.findFirst({
          where: {
            id: releaseId,
            miniApp: { developerId: caller.developerId },
          },
          select: {
            id: true,
            miniAppId: true,
            channel: true,
            versionId: true,
            previousVersionId: true,
            updatedAt: true,
            miniApp: { select: { status: true } },
          },
        });
        if (!current) throw new ApiError(404, "RELEASE_NOT_FOUND");
        assertAppActive(current.miniApp.status);
        if (!current.previousVersionId)
          throw new ApiError(409, "NO_ROLLBACK_TARGET");

        const previous = await tx.miniAppVersionState.findUnique({
          where: { id: current.previousVersionId },
          select: { id: true, status: true },
        });
        if (!previous) throw new ApiError(409, "NO_ROLLBACK_TARGET");
        if (previous.status !== "PUBLISHED")
          throw new ApiError(409, "VERSION_REVOKED");

        // Swap the two versions and return to full rollout; the version that
        // was rolled back becomes the target of the next rollback.
        const updated = await tx.miniAppChannelRelease.updateMany({
          where: { id: current.id, updatedAt: current.updatedAt },
          data: {
            versionId: previous.id,
            previousVersionId: current.versionId,
            rolloutPercent: 100,
          },
        });
        if (updated.count !== 1) throw new ApiError(409, "RELEASE_CONFLICT");

        await tx.miniAppReleaseEvent.create({
          data: {
            miniAppId: current.miniAppId,
            releaseId: current.id,
            channel: current.channel,
            action: "ROLLBACK",
            versionId: previous.id,
            fromVersionId: current.versionId,
            rolloutPercent: 100,
            actorId: caller.userId,
            note,
          },
        });

        const row = await tx.miniAppChannelRelease.findUniqueOrThrow({
          where: { id: current.id },
          select: RELEASE_SELECT,
        });
        return view(row as ReleaseRow);
      });
    },
  };
}
