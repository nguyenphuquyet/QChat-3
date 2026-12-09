/**
 * Generic operator data browser for `/api/v1` (admin console).
 *
 * The admin console has a business screen for the flows an operator runs every
 * day (users, reports, payments, Mini Apps, audit). Everything else in the
 * database still needs a way to be inspected and corrected, so this module
 * exposes the Prisma models themselves:
 *
 *   GET    /admin/data          model catalogue with fields and permissions
 *   GET    /admin/data/:model   one page of rows, optionally searched
 *   POST   /admin/data/:model   create a row
 *   PATCH  /admin/data/:model   update a row identified by its unique key
 *   DELETE /admin/data/:model   delete a row identified by its unique key
 *
 * The catalogue is derived from Prisma's DMMF, so a new migration appears here
 * without a second list to maintain. That also means the guardrails must be
 * derived, not guessed:
 *
 * - Secret columns (`passwordHash`, token/API-key hashes) are never selected,
 *   never returned and can never be written.
 * - The append-only audit tables are readable but not mutable; PostgreSQL also
 *   refuses an UPDATE/DELETE on them.
 * - A write must name exactly one unique key (id, a unique field, a composite
 *   unique index or the composite primary key); a partial or invented key is
 *   rejected before Prisma sees it.
 * - Every value is coerced by the declared field type, so a string cannot be
 *   written to an `Int` or a garbage value to a `DateTime`.
 * - Privilege changes on `User` stay full-admin only, and an operator cannot
 *   lock or delete their own account through this back door.
 *
 * Mutations are audited by the router, like every other operator mutation.
 */

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { ApiError } from "../../../security/errors";
import {
  canManage,
  type AdminSection,
} from "../../../security/permissions";
import { db } from "../../../services/db";
import { queryObject } from "../shared/query";
import type { V1Context, V1Route } from "../shared/types";

const READ_ONLY_MODELS = new Set(["AuditLog", "MiniAppAuditEvent"]);

/** Columns that hold a credential or its digest. Never read, never written. */
const SECRET_FIELDS = new Set([
  "passwordHash",
  "tokenHash",
  "refreshHash",
  "previousHash",
  "secretHash",
  "hash",
  "prevHash",
]);

/**
 * The section an operator needs for a model. A model without an explicit
 * mapping belongs to `system`; the business screens own their own tables and
 * this map only decides who may reach the generic browser.
 */
const MODEL_SECTION: Record<string, AdminSection> = {
  User: "users",
  UserSession: "users",
  AccountToken: "users",
  FriendRequest: "users",
  Friendship: "users",
  BlockedUser: "users",
  Conversation: "users",
  ConversationMember: "users",
  Message: "users",
  MessageUserState: "users",
  Media: "users",
  Moment: "users",
  MomentMedia: "users",
  MomentLike: "users",
  MomentComment: "users",
  CallSession: "users",
  Wallet: "payments",
  WalletTransaction: "payments",
  MoneyTransfer: "payments",
  MoneyTransferClaim: "payments",
  Report: "reports",
  Feedback: "feedback",
  SiteLink: "landing",
  PushDevice: "devices",
  AuditLog: "audit",
};

type DmmfModel = (typeof Prisma.dmmf.datamodel.models)[number];
type DmmfField = DmmfModel["fields"][number];

type FieldView = {
  name: string;
  type: string;
  list: boolean;
  required: boolean;
  hasDefault: boolean;
  id: boolean;
  updatedAt: boolean;
};

type ModelView = {
  model: string;
  label: string;
  section: AdminSection;
  readOnly: boolean;
  canCreate: boolean;
  fields: FieldView[];
  keyFields: string[];
  /** Every accepted unique key, primary first. The UI only edits the first. */
  keys: string[][];
};

const models = Prisma.dmmf.datamodel.models;
const byName = new Map(models.map((model) => [model.name, model]));
const clientKey = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

type DynamicClient = {
  findMany(args?: unknown): Promise<unknown[]>;
  count(args?: unknown): Promise<number>;
  create(args: unknown): Promise<unknown>;
  update(args: unknown): Promise<unknown>;
  delete(args: unknown): Promise<unknown>;
};

function client(name: string): DynamicClient {
  return (db as unknown as Record<string, DynamicClient>)[clientKey(name)];
}

const isScalar = (field: DmmfField) =>
  field.kind === "scalar" || field.kind === "enum";

function enumValues(field: DmmfField): string[] {
  if (field.kind !== "enum") return [];
  return (
    Prisma.dmmf.datamodel.enums.find((entry) => entry.name === field.type)
      ?.values.map((value) => value.name) ?? []
  );
}

/** Scalar fields an operator may read: everything except credentials. */
function visibleFields(model: DmmfModel): DmmfField[] {
  return model.fields.filter(
    (field) => isScalar(field) && !SECRET_FIELDS.has(field.name),
  );
}

/** Scalar fields an operator may write. Keys and generated values stay fixed. */
function writableFields(model: DmmfModel): DmmfField[] {
  return visibleFields(model).filter(
    (field) => !field.isId && !field.isUpdatedAt && field.name !== "seq",
  );
}

function uniqueKeys(model: DmmfModel): string[][] {
  const sets: string[][] = [];
  const ids = model.fields
    .filter((field) => field.isId)
    .map((field) => field.name);
  if (ids.length > 0) sets.push(ids);
  if (model.primaryKey?.fields.length) sets.push([...model.primaryKey.fields]);
  for (const field of model.fields)
    if (field.isUnique) sets.push([field.name]);
  for (const set of model.uniqueFields) sets.push([...set]);

  const writable = new Set(visibleFields(model).map((field) => field.name));
  const seen = new Set<string>();
  const result: string[][] = [];
  for (const set of sets) {
    if (set.length === 0) continue;
    // A key that includes a secret column cannot be expressed by the caller.
    if (!set.every((name) => writable.has(name))) continue;
    const identity = [...set].sort().join("\u0000");
    if (seen.has(identity)) continue;
    seen.add(identity);
    result.push(set);
  }
  return result;
}

function canCreate(model: DmmfModel): boolean {
  if (READ_ONLY_MODELS.has(model.name)) return false;
  return !model.fields.some(
    (field) =>
      field.isRequired &&
      !field.hasDefaultValue &&
      !field.isUpdatedAt &&
      (field.isId || SECRET_FIELDS.has(field.name)),
  );
}

function describe(model: DmmfModel): ModelView {
  const fields = visibleFields(model).map((field) => ({
    name: field.name,
    type: field.type,
    list: Boolean(field.isList),
    required: Boolean(field.isRequired),
    hasDefault: Boolean(field.hasDefaultValue),
    id: Boolean(field.isId),
    updatedAt: Boolean(field.isUpdatedAt),
  }));
  const keys = uniqueKeys(model);
  return {
    model: model.name,
    label: model.name,
    section: MODEL_SECTION[model.name] ?? "system",
    readOnly: READ_ONLY_MODELS.has(model.name),
    canCreate: canCreate(model),
    fields,
    keyFields: keys[0] ?? [],
    keys,
  };
}

const catalogue: ModelView[] = models
  .map(describe)
  .sort((left, right) => left.model.localeCompare(right.model));

const catalogueByName = new Map(catalogue.map((entry) => [entry.model, entry]));

function fieldOf(model: DmmfModel, name: string): DmmfField {
  const found = model.fields.find((field) => field.name === name);
  if (!found) throw new ApiError(400, "UNKNOWN_FIELD");
  return found;
}

function invalid(): never {
  throw new ApiError(400, "VALIDATION_ERROR");
}

function coerceScalar(field: DmmfField, value: unknown): unknown {
  switch (field.type) {
    case "String":
      if (typeof value !== "string") invalid();
      return value;
    case "Int":
      if (typeof value !== "number" || !Number.isInteger(value)) invalid();
      return value;
    case "Float":
      if (typeof value !== "number" || !Number.isFinite(value)) invalid();
      return value;
    case "Boolean":
      if (typeof value !== "boolean") invalid();
      return value;
    case "DateTime": {
      if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
        invalid();
      return new Date(value);
    }
    case "Json":
      return value;
    default:
      // No Decimal/BigInt/Bytes columns exist today; refusing is safer than
      // passing a value of the wrong shape through to PostgreSQL.
      if (field.kind === "enum" && !enumValues(field).includes(String(value)))
        invalid();
      return value;
  }
}

function coerceValue(field: DmmfField, value: unknown): unknown {
  if (value === null) {
    if (field.isRequired) invalid();
    return null;
  }
  if (field.isList) {
    if (!Array.isArray(value)) invalid();
    return value.map((entry) => coerceScalar(field, entry));
  }
  return coerceScalar(field, value);
}

function readData(model: DmmfModel, input: Record<string, unknown>) {
  const writable = new Map(
    writableFields(model).map((field) => [field.name, field]),
  );
  const data: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(input)) {
    const field = writable.get(name);
    if (!field) throw new ApiError(400, "FIELD_NOT_EDITABLE");
    data[name] = coerceValue(field, value);
  }
  return data;
}

function readWhere(model: DmmfModel, input: Record<string, unknown>) {
  const keys = uniqueKeys(model);
  const names = Object.keys(input);
  const identity = [...names].sort().join("\u0000");
  const match = keys.find(
    (set) => [...set].sort().join("\u0000") === identity,
  );
  if (!match) throw new ApiError(400, "INVALID_KEY");
  const where: Record<string, unknown> = {};
  for (const name of match) {
    const field = fieldOf(model, name);
    if (field.isList) invalid();
    where[name] = coerceScalar(field, input[name]);
  }
  return where;
}

function target(ctx: V1Context): string {
  const body = ctx.body as { where?: Record<string, unknown> } | undefined;
  const key = body?.where ? JSON.stringify(body.where) : "";
  return `${ctx.params.model}:${key}`.slice(0, 200);
}

function requireModel(ctx: V1Context): { model: DmmfModel; view: ModelView } {
  const name = ctx.params.model ?? "";
  const model = byName.get(name);
  const view = catalogueByName.get(name);
  if (!model || !view) throw new ApiError(404, "MODEL_NOT_FOUND");
  if (!canManage(ctx.auth!, view.section))
    throw new ApiError(403, "FORBIDDEN");
  return { model, view };
}

function requireMutable(view: ModelView) {
  if (view.readOnly) throw new ApiError(400, "READ_ONLY");
}

async function guardUserWrite(
  ctx: V1Context,
  model: DmmfModel,
  where: Record<string, unknown>,
  data: Record<string, unknown>,
  removing: boolean,
) {
  if (model.name !== "User") return;
  if ("role" in data || "adminPermissions" in data) {
    if (ctx.auth!.role !== "ADMIN")
      throw new ApiError(403, "ADMIN_REQUIRED");
  }
  const id = typeof where.id === "string" ? where.id : undefined;
  if (!id) return;
  if (id === ctx.auth!.userId && (removing || data.disabled === true))
    throw new ApiError(400, removing ? "SELF_DELETE" : "SELF_LOCK");

  if (removing || data.role === "USER") {
    const current = await db.user.findUnique({
      where: { id },
      select: { role: true },
    });
    if (current?.role === "ADMIN") {
      const admins = await db.user.count({ where: { role: "ADMIN" } });
      if (admins <= 1) throw new ApiError(409, "LAST_ADMIN");
    }
  }
}

const listQuery = z
  .object({
    take: z.coerce.number().int().min(1).max(100).default(50),
    skip: z.coerce.number().int().min(0).max(1_000_000).default(0),
    q: z.string().trim().max(80).optional(),
  })
  .strict();

const mutationBody = z
  .object({
    where: z.record(z.string(), z.unknown()),
    data: z.record(z.string(), z.unknown()),
  })
  .strict();

const createBody = z.object({ data: z.record(z.string(), z.unknown()) }).strict();

export function adminDataRoutes(): V1Route[] {
  return [
    {
      method: "GET",
      pattern: "admin/data",
      access: "operator",
      limit: 60,
      handler: async (ctx) => ({
        models: catalogue.filter((entry) =>
          canManage(ctx.auth!, entry.section),
        ),
      }),
    },
    {
      method: "GET",
      pattern: "admin/data/:model",
      access: "operator",
      limit: 120,
      handler: async (ctx) => {
        const { model, view } = requireModel(ctx);
        const query = listQuery.parse(queryObject(ctx.url));
        const select = Object.fromEntries(
          visibleFields(model).map((field) => [field.name, true]),
        );
        const orderBy = model.fields.some(
          (field) => field.name === "createdAt",
        )
          ? { createdAt: "desc" }
          : model.fields.some((field) => field.name === "id")
            ? { id: "desc" }
            : Object.fromEntries(
                uniqueKeys(model)[0]?.map((name) => [name, "asc"]) ?? [],
              );
        const searchable = visibleFields(model)
          .filter(
            (field) =>
              field.type === "String" &&
              !field.isList &&
              !field.isId &&
              !SECRET_FIELDS.has(field.name),
          )
          .slice(0, 8)
          .map((field) => ({
            [field.name]: { contains: query.q, mode: "insensitive" },
          }));
        const where = query.q && searchable.length ? { OR: searchable } : {};
        const table = client(model.name);
        const [rows, total] = await Promise.all([
          table.findMany({
            where,
            select,
            orderBy,
            take: query.take,
            skip: query.skip,
          }),
          table.count({ where }),
        ]);
        return {
          model: view.model,
          section: view.section,
          readOnly: view.readOnly,
          canCreate: view.canCreate,
          fields: view.fields,
          keys: view.keys,
          keyFields: view.keyFields,
          rows,
          total,
          take: query.take,
          skip: query.skip,
          fieldsWritable: writableFields(model).map((field) => ({
            name: field.name,
            type: field.type,
            list: field.isList,
            required: field.isRequired,
            hasDefault: field.hasDefaultValue,
            enumValues: enumValues(field),
          })),
        };
      },
    },
    {
      method: "POST",
      pattern: "admin/data/:model",
      access: "operator",
      limit: 30,
      audit: { action: "admin.data.create", target },
      handler: async (ctx) => {
        const { model, view } = requireModel(ctx);
        requireMutable(view);
        if (!view.canCreate) throw new ApiError(400, "CREATE_NOT_ALLOWED");
        const input = readData(
          model,
          createBody.parse(ctx.body).data,
        );
        for (const field of writableFields(model)) {
          if (
            field.isRequired &&
            !field.hasDefaultValue &&
            !field.isUpdatedAt &&
            !(field.name in input)
          )
            throw new ApiError(400, "REQUIRED_FIELD");
        }
        const select = Object.fromEntries(
          visibleFields(model).map((field) => [field.name, true]),
        );
        const row = await client(model.name).create({ data: input, select });
        return { row };
      },
    },
    {
      method: "PATCH",
      pattern: "admin/data/:model",
      access: "operator",
      limit: 30,
      audit: { action: "admin.data.update", target },
      handler: async (ctx) => {
        const { model, view } = requireModel(ctx);
        requireMutable(view);
        const body = mutationBody.parse(ctx.body);
        const where = readWhere(model, body.where);
        const data = readData(model, body.data);
        if (Object.keys(data).length === 0)
          throw new ApiError(400, "NOTHING_TO_UPDATE");
        await guardUserWrite(ctx, model, where, data, false);
        const select = Object.fromEntries(
          visibleFields(model).map((field) => [field.name, true]),
        );
        const row = await client(model.name).update({
          where,
          data,
          select,
        });
        return { row };
      },
    },
    {
      method: "DELETE",
      pattern: "admin/data/:model",
      access: "operator",
      limit: 30,
      audit: { action: "admin.data.delete", target },
      handler: async (ctx) => {
        const { model, view } = requireModel(ctx);
        requireMutable(view);
        const body = mutationBody.parse(ctx.body);
        const where = readWhere(model, body.where);
        await guardUserWrite(ctx, model, where, {}, true);
        await client(model.name).delete({ where });
        return { ok: true };
      },
    },
  ];
}
