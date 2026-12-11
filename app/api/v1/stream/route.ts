import { latestRealtimeId, realtimeSince, subscribeRealtime, type RealtimePayload } from "@/lib/realtime/bus";
import { fail } from "@/lib/api";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const REPLAY_LIMIT = 1000;
const POLL_INTERVAL_MS = 5_000;

function encode(message: RealtimePayload) {
  return new TextEncoder().encode(`id: ${message.id}\nevent: ${message.type}\ndata: ${JSON.stringify(message.payload)}\n\n`);
}

export async function GET(request: Request) {
  const rawLastId = request.headers.get("last-event-id") ?? new URL(request.url).searchParams.get("lastEventId");
  if (rawLastId !== null && !/^\d+$/.test(rawLastId)) return fail(new Error("lastEventId 必须是非负整数"), 400);
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let resourcesCleaned = false;
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      let poll: ReturnType<typeof setInterval> | undefined;
      let unsubscribe = () => {};
      const release = () => {
        if (resourcesCleaned) return;
        resourcesCleaned = true;
        if (heartbeat) clearInterval(heartbeat);
        if (poll) clearInterval(poll);
        unsubscribe();
        request.signal.removeEventListener("abort", close);
      };
      const close = () => {
        closed = true;
        release();
        try { controller.close(); } catch { /* already closed */ }
      };
      const send = (message: RealtimePayload) => {
        if (closed) return;
        try { controller.enqueue(encode(message)); } catch { close(); }
      };
      controller.enqueue(encoder.encode("retry: 5000\n: Insight Radar realtime stream\n\n"));
      // 无 lastEventId 时从最新开始；有 ID 时从该游标回放。
      let cursor = rawLastId === null ? latestRealtimeId() : Number(rawLastId);
      /** 从 DB 回放最多 max 条并推进 cursor，返回实际发送条数。 */
      const drain = (max: number) => {
        let sent = 0;
        while (sent < max) {
          const batch = realtimeSince(cursor, 100);
          if (!batch.length) break;
          for (const message of batch) {
            if (sent >= max) break;
            send(message);
            cursor = message.id;
            sent += 1;
          }
          if (batch.length < 100) break;
        }
        return sent;
      };
      if (rawLastId !== null) {
        const sent = drain(REPLAY_LIMIT);
        // 回放触顶且库里仍有更多：发一个截断事件并直接跳到最新，避免一次灌爆客户端。
        if (sent >= REPLAY_LIMIT && realtimeSince(cursor, 1).length > 0) {
          const latest = latestRealtimeId();
          send({
            id: latest, type: "stream.truncated", createdAt: Date.now(),
            payload: { reason: "回放条数超过上限，已跳到最新", limit: REPLAY_LIMIT, skippedTo: latest },
          });
          cursor = latest;
        }
      }
      // 本进程通知与轮询都从同一数据库游标顺序读取，包含其他进程的提交。
      const flush = () => {
        if (closed) return;
        try { drain(REPLAY_LIMIT); } catch { /* 轮询失败留待下次重试 */ }
      };
      unsubscribe = subscribeRealtime((message) => { if (message.id > cursor) flush(); });
      poll = setInterval(flush, POLL_INTERVAL_MS);
      heartbeat = setInterval(() => { if (!closed) { try { controller.enqueue(encoder.encode(`: heartbeat ${Date.now()}\n\n`)); } catch { close(); } } }, 20_000);
      request.signal.addEventListener("abort", close, { once: true });
      cleanup = close;
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" } });
}
