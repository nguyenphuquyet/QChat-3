import { proxyV1 } from "../../../../../src/services/v1-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cookieName = "qchat_admin";

type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, context: Context) {
  return proxyV1(request, (await context.params).path, {
    cookieName,
    manager: true,
  });
}
export async function POST(request: Request, context: Context) {
  return proxyV1(request, (await context.params).path, {
    cookieName,
    manager: true,
  });
}
export async function PUT(request: Request, context: Context) {
  return proxyV1(request, (await context.params).path, {
    cookieName,
    manager: true,
  });
}
export async function PATCH(request: Request, context: Context) {
  return proxyV1(request, (await context.params).path, {
    cookieName,
    manager: true,
  });
}
export async function DELETE(request: Request, context: Context) {
  return proxyV1(request, (await context.params).path, {
    cookieName,
    manager: true,
  });
}
