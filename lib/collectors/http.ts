import dns from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import net from "node:net";
import type { LookupFunction } from "node:net";
import { Agent, EnvHttpProxyAgent, fetch as undiciFetch } from "undici";
import type { Source } from "@/lib/db/schema";

const proxyDispatcher = process.env.HTTPS_PROXY || process.env.HTTP_PROXY ? new EnvHttpProxyAgent() : undefined;

const MAX_REDIRECTS = 4;

/** 把 IPv6 展开为 8 个 16 位组，便于按前缀判断保留段；无法安全解析时返回 null。 */
function expandIPv6(address: string): number[] | null {
  const cleaned = address.split("%")[0];
  let ip = cleaned;
  // 处理内嵌 IPv4（如 ::ffff:127.0.0.1），先把点分十进制换成两个十六进制组。
  const lastColon = ip.lastIndexOf(":");
  const tail = ip.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = tail.split(".").map(Number);
    if (v4.length !== 4 || v4.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
    ip = `${ip.slice(0, lastColon)}:${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part ? part.split(":").map((group) => parseInt(group, 16)) : []);
  const head = parse(halves[0]);
  const back = halves.length === 2 ? parse(halves[1]) : [];
  if ([...head, ...back].some((group) => !Number.isFinite(group) || group < 0 || group > 0xffff)) return null;
  if (halves.length === 2) {
    const missing = 8 - head.length - back.length;
    if (missing < 1) return null;
    return [...head, ...Array<number>(missing).fill(0), ...back];
  }
  return head.length === 8 ? head : null;
}

function isPrivateIPv4(address: string) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  return parts[0] === 10 || parts[0] === 127 || parts[0] === 0
    || (parts[0] === 169 && parts[1] === 254)
    || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
    || (parts[0] === 192 && parts[1] === 168)
    || (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
    || parts[0] >= 224; // 组播与保留地址（224/4、240/4）
}

function isPrivateAddress(address: string) {
  const normalized = address.toLowerCase().split("%")[0];
  if (normalized === "localhost") return true;
  if (net.isIPv4(normalized)) return isPrivateIPv4(normalized);
  if (!net.isIPv6(normalized)) return false;
  // IPv4 映射地址优先按内嵌 IPv4 判定。
  const mapped = normalized.replace(/^::ffff:/, "");
  if (net.isIPv4(mapped)) return isPrivateIPv4(mapped);
  const groups = expandIPv6(normalized);
  if (!groups) return true; // 无法安全解析，保守拒绝
  const first = groups[0];
  if (groups.every((group) => group === 0)) return true; // :: 未指定地址
  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true; // ::1 回环
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 唯一本地地址
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 链路本地
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 站点本地（已废弃）
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 组播
  if (first === 0x2001 && groups[1] === 0x0db8) return true; // 2001:db8::/32 文档示例
  if (first === 0x0100 && groups.slice(1, 4).every((group) => group === 0)) return true; // 100::/64 丢弃专用
  // IPv4 映射/兼容地址（前 5 组为 0，第 6 组为 0 或 0xffff）按内嵌 IPv4 判定。
  if (groups.slice(0, 5).every((group) => group === 0) && (groups[5] === 0 || groups[5] === 0xffff)) {
    return isPrivateIPv4(`${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`);
  }
  return false;
}

interface ValidatedRemote {
  url: URL;
  hostname: string;
  addresses: LookupAddress[];
}

async function validateRemoteUrl(rawUrl: string): Promise<ValidatedRemote> {
  const url = new URL(rawUrl);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error("仅允许 HTTP/HTTPS 数据源");
  // URL.hostname 对 IPv6 字面量会带方括号，先去掉再做判定与解析。
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (hostname === "localhost" || hostname.endsWith(".local") || isPrivateAddress(hostname)) {
    throw new Error("数据源地址指向本机或私有网络");
  }
  const addresses = await dns.lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error("数据源解析到私有网络地址，已阻止访问");
  }
  return { url, hostname, addresses };
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  etag?: string | null;
  lastModified?: string | null;
}

export async function safeFetchText(rawUrl: string, options: SafeFetchOptions = {}) {
  let current = rawUrl;
  const maxBytes = options.maxBytes ?? 5_000_000;
  // 校验阶段解析到的地址按主机名固定下来。连接阶段不再重新解析 DNS，
  // 消除「先 lookup 校验、再 fetch 时二次解析」之间的 DNS rebinding 窗口。
  const pinned = new Map<string, LookupAddress[]>();
  const pinnedLookup: LookupFunction = (hostname, lookupOptions, callback) => {
    const key = hostname.replace(/^\[|\]$/g, "").toLowerCase();
    const addresses = pinned.get(key);
    if (!addresses || addresses.length === 0) {
      const error: NodeJS.ErrnoException = new Error(`数据源主机名未完成 DNS 校验：${hostname}`);
      error.code = "EUNVALIDATED_HOST";
      callback(error, "", 0);
      return;
    }
    const requestedFamily = lookupOptions?.family === 4 || lookupOptions?.family === 6 ? lookupOptions.family : 0;
    const filtered = requestedFamily ? addresses.filter((item) => item.family === requestedFamily) : addresses;
    if (!filtered.length) {
      const error: NodeJS.ErrnoException = new Error(`数据源地址族不可用：${hostname}`);
      error.code = "ENOTFOUND";
      callback(error, "", 0);
      return;
    }
    if (lookupOptions?.all) {
      callback(null, filtered, 0);
      return;
    }
    const primary = filtered.find((item) => item.family === 4) ?? filtered[0];
    callback(null, primary.address, primary.family);
  };
  const hasProxy = Boolean(proxyDispatcher);
  // 代理模式下连接由 EnvHttpProxyAgent 建立、目标域名由代理侧解析，本地 pin 不适用；
  // 此时仍保留前置的私有地址校验，但无法约束代理的二次解析（见下方局限说明）。
  const dispatcher = proxyDispatcher ?? new Agent({ connect: { lookup: pinnedLookup } });
  try {
    for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
      const { url, hostname, addresses } = await validateRemoteUrl(current);
      pinned.set(hostname, addresses);
      const response = await undiciFetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
        dispatcher,
        headers: {
          "user-agent": "InsightRadar/1.0 (+public-opinion-monitor; contact: local-admin)",
          accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.5",
          ...(options.etag ? { "if-none-match": options.etag } : {}),
          ...(options.lastModified ? { "if-modified-since": options.lastModified } : {}),
        },
      });
      if (response.status === 304) return { text: "", status: 304, notModified: true, etag: options.etag ?? undefined, lastModified: options.lastModified ?? undefined };
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) throw new Error(`数据源返回无目标重定向（${response.status}）`);
        current = new URL(location, url).toString();
        continue;
      }
      if (!response.ok) throw new Error(`数据源请求失败：HTTP ${response.status}`);
      const length = Number(response.headers.get("content-length") || 0);
      if (length > maxBytes) throw new Error("数据源响应超过大小限制");
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      const reader = response.body?.getReader();
      if (reader) {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          totalBytes += chunk.value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel();
            throw new Error("数据源响应超过大小限制");
          }
          chunks.push(chunk.value);
        }
      }
      const buffer = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
      const contentType = response.headers.get("content-type") || "";
      const charset = contentType.match(/charset=([^;]+)/i)?.[1]?.trim() || "utf-8";
      let text: string;
      try { text = new TextDecoder(charset).decode(buffer); } catch { text = new TextDecoder("utf-8").decode(buffer); }
      return {
        text,
        status: response.status,
        notModified: false,
        etag: response.headers.get("etag") || undefined,
        lastModified: response.headers.get("last-modified") || undefined,
        finalUrl: url.toString(),
      };
    }
    throw new Error("数据源重定向次数过多");
  } finally {
    // 自建的 Agent 用完即关，避免连接池/socket 泄漏；全局代理 dispatcher 保持复用。
    if (!hasProxy) await dispatcher.close();
  }
}

export function sourceFetchOptions(source: Source, config: { requestTimeoutMs?: number; maxResponseBytes?: number }) {
  return {
    timeoutMs: config.requestTimeoutMs ?? 15_000,
    maxBytes: config.maxResponseBytes ?? 5_000_000,
    etag: source.etag,
    lastModified: source.lastModified,
  };
}

/*
 * DNS rebinding 防护局限：
 * - 无代理时，连接复用上面已校验的 IP（自定义 lookup），并保留原域名作为 TLS SNI / 证书校验名，
 *   因此校验与连接之间不存在二次解析窗口。
 * - 启用 HTTP(S)_PROXY 时，TCP 连接与 DNS 解析都发生在代理侧，本地无法固定目标 IP；
 *   该模式下仅做前置私有地址校验，代理若把域名解析到内网仍存在窗口，需要由代理自身的可信配置保证。
 * - 本实现未引入新依赖，仅使用 undici 自带的 Agent / 自定义 lookup。
 */
