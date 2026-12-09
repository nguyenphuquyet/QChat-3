import { proxyLegacyAdmin } from "../../../../../src/services/legacy-admin-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, context: Context) {
  return proxyLegacyAdmin(request, (await context.params).path);
}
export async function POST(request: Request, context: Context) {
  return proxyLegacyAdmin(request, (await context.params).path);
}
export async function PUT(request: Request, context: Context) {
  return proxyLegacyAdmin(request, (await context.params).path);
}
export async function PATCH(request: Request, context: Context) {
  return proxyLegacyAdmin(request, (await context.params).path);
}
export async function DELETE(request: Request, context: Context) {
  return proxyLegacyAdmin(request, (await context.params).path);
}
