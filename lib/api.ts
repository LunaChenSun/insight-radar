import { NextResponse } from "next/server";
import { ZodError } from "zod";

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ data, asOf: Date.now() }, init);
}

export function fail(error: unknown, status = 500) {
  if (error instanceof ZodError) {
    return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: error.errors[0]?.message || "请求参数不正确", details: error.flatten() } }, { status: 400 });
  }
  if (error instanceof SyntaxError) {
    return NextResponse.json({ error: { code: "INVALID_JSON", message: "请求体不是有效的 JSON" } }, { status: 400 });
  }
  const message = error instanceof Error ? error.message : "服务器处理失败";
  if (message === "UNAUTHORIZED") {
    return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "管理令牌无效" } }, { status: 401 });
  }
  return NextResponse.json({ error: { code: status === 404 ? "NOT_FOUND" : "INTERNAL_ERROR", message } }, { status });
}

export function getAdminToken(request: Request) {
  const direct = request.headers.get("x-admin-token");
  if (direct) return direct;
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) return authorization.slice(7).trim() || undefined;
  if (authorization?.startsWith("Basic ")) {
    try {
      const decoded = Buffer.from(authorization.slice(6), "base64").toString("utf8");
      const separator = decoded.indexOf(":");
      if (separator < 0) return undefined;
      return decoded.slice(0, separator) === "admin" ? decoded.slice(separator + 1) || undefined : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}
