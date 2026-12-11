import type { NextConfig } from "next";

const nativePackages = [
  "better-sqlite3",
  "bindings",
  "file-uri-to-path",
  "prebuild-install",
  "node-gyp-build",
  "jsdom",
  "rss-parser",
  "cheerio",
  "@mozilla/readability",
  "undici",
  "agent-base",
  "http-proxy-agent",
  "https-proxy-agent",
  "xml2js",
  "sax",
  "parse5",
];

const nodeBuiltins = new Set([
  "assert", "async_hooks", "buffer", "child_process", "cluster", "console", "constants", "crypto", "dgram",
  "diagnostics_channel", "dns", "domain", "events", "fs", "http", "http2", "https", "module", "net", "os",
  "path", "perf_hooks", "process", "punycode", "querystring", "readline", "repl", "stream", "string_decoder",
  "timers", "tls", "trace_events", "tty", "url", "util", "v8", "vm", "wasi", "worker_threads", "zlib",
  "canvas",
]);

const externalRequest = (request?: string) => {
  if (!request) return false;
  if (request.startsWith("node:")) return true;
  if (nodeBuiltins.has(request)) return true;
  return nativePackages.some((name) => request === name || request.startsWith(`${name}/`));
};

const nextConfig: NextConfig = {
  serverExternalPackages: nativePackages,
  poweredByHeader: false,
  distDir: process.env.NEXT_DIST_DIR || ".next",
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  webpack: (config, { isServer }) => {
    // instrumentation 在 dev 下可能没有 nextRuntime；所有服务端包统一排除 Node 原生依赖。
    if (isServer) {
      const current = config.externals;
      const entries = Array.isArray(current) ? current : current ? [current] : [];
      config.externals = [
        ...entries,
        ({ request }: { request?: string }, callback: (error?: Error | null, result?: string) => void) => {
          if (externalRequest(request)) return callback(null, `commonjs ${request}`);
          callback();
        },
      ];
    }
    return config;
  },
};

export default nextConfig;
