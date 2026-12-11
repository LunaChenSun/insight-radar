import { AsyncLocalStorage } from "node:async_hooks";
import { EventEmitter } from "node:events";
import { desc, gt } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { realtimeEvents } from "@/lib/db/schema";
import { now } from "@/lib/utils";

export interface RealtimePayload {
  id: number;
  type: string;
  payload: Record<string, unknown>;
  createdAt: number;
}

const globalForRealtime = globalThis as unknown as { realtimeBus?: EventEmitter };
const bus = globalForRealtime.realtimeBus ?? (globalForRealtime.realtimeBus = new EventEmitter());
bus.setMaxListeners(200);

// 事务内产生的实时消息通过 AsyncLocalStorage 收集，天然隔离并发调用、支持嵌套与异步上下文，
// 取代挂在 globalThis 上的可变批次（后者在并发/嵌套时会串扰）。
const realtimeBatchStorage = new AsyncLocalStorage<RealtimePayload[]>();

export function publishRealtime(type: string, payload: Record<string, unknown>) {
  const createdAt = now();
  const result = db.insert(realtimeEvents).values({ eventType: type, payloadJson: JSON.stringify(payload), createdAt }).returning({ id: realtimeEvents.id }).get();
  const message: RealtimePayload = { id: result.id, type, payload, createdAt };
  const batch = realtimeBatchStorage.getStore();
  if (batch) batch.push(message);
  else setImmediate(() => bus.emit("message", message));
  return message;
}

/** 事务内的实时消息只在操作成功后统一发送；抛错（事务回滚）时整批丢弃。嵌套调用复用外层批次。 */
export async function withRealtimeBatch<T>(operation: () => T | Promise<T>): Promise<T> {
  // 已处于某个批次内：直接执行，交由最外层统一 emit，避免嵌套事务提前发送。
  if (realtimeBatchStorage.getStore()) return operation();
  const batch: RealtimePayload[] = [];
  try {
    const result = await realtimeBatchStorage.run(batch, operation);
    for (const message of batch) setImmediate(() => bus.emit("message", message));
    return result;
  } catch (error) {
    // 批次随上下文一并丢弃，不 emit。
    throw error;
  }
}

export function subscribeRealtime(listener: (message: RealtimePayload) => void) {
  bus.on("message", listener);
  return () => bus.off("message", listener);
}

export function realtimeSince(lastId: number, limit = 100): RealtimePayload[] {
  return db.select().from(realtimeEvents).where(gt(realtimeEvents.id, lastId)).orderBy(realtimeEvents.id).limit(limit).all()
    .map((row) => ({ id: row.id, type: row.eventType, payload: JSON.parse(row.payloadJson), createdAt: row.createdAt }));
}

export function latestRealtimeId() {
  return db.select({ id: realtimeEvents.id }).from(realtimeEvents).orderBy(desc(realtimeEvents.id)).limit(1).get()?.id || 0;
}
