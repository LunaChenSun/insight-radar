import { NextResponse, type NextRequest } from "next/server";

function safeEqual(left: string, right: string) {
  let difference = left.length ^ right.length;
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
}

function tokenFromRequest(request: NextRequest) {
  const direct = request.headers.get("x-admin-token");
  if (direct) return direct;
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) return authorization.slice(7).trim();
  if (authorization?.startsWith("Basic ")) {
    try {
      const decoded = atob(authorization.slice(6));
      const separator = decoded.indexOf(":");
      if (separator < 0) return undefined;
      const user = decoded.slice(0, separator);
      const password = decoded.slice(separator + 1);
      return user === "admin" ? password : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function middleware(request: NextRequest) {
  const publicAccess = process.env.PUBLIC_ACCESS === "true" || process.env.PUBLIC_ACCESS === "1";
  if (!publicAccess) return NextResponse.next();
  const pathname = request.nextUrl.pathname;
  if (pathname === "/api/v1/health") return NextResponse.next();

  const expected = process.env.ADMIN_TOKEN || "";
  const provided = tokenFromRequest(request);
  if (expected && provided && safeEqual(expected, provided)) return NextResponse.next();

  return new NextResponse("需要管理令牌：Basic Auth 用户名 admin，密码为 ADMIN_TOKEN", {
    status: 401,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "www-authenticate": 'Basic realm="Insight Radar: 用户名 admin，密码为 ADMIN_TOKEN", charset="UTF-8"',
      "cache-control": "no-store",
    },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
