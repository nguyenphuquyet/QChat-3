import { proxyV1 } from "../../../../../src/services/v1-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cookieName = "qchat_developer";

type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, context: Context) {
  return proxyV1(request, (await context.params).path, { cookieName });
}
export async function POST(request: Request, context: Context) {
  return proxyV1(request, (await context.params).path, { cookieName });
}
export async function PUT(request: Request, context: Context) {
  return proxyV1(request, (await context.params).path, { cookieName });
}
export async function PATCH(request: Request, context: Context) {
  return proxyV1(request, (await context.params).path, { cookieName });
}
export async function DELETE(request: Request, context: Context) {
  return proxyV1(request, (await context.params).path, { cookieName });
}
