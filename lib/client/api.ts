"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiEnvelope } from "./types";

export const ADMIN_TOKEN_KEY = "insight-radar-admin-token";

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 0, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export type QueryValue = string | number | boolean | null | undefined;
export type QueryParams = Record<string, QueryValue>;

export function toQuery(params?: QueryParams) {
  if (!params) return "";
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  });
  const result = search.toString();
  return result ? `?${result}` : "";
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  admin?: boolean;
}

/** 所有服务端请求的唯一入口，统一处理 { data, asOf } 与中文错误。 */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<ApiEnvelope<T>> {
  const headers = new Headers(options.headers);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.admin && typeof window !== "undefined") {
    const token = window.localStorage.getItem(ADMIN_TOKEN_KEY);
    if (token) headers.set("x-admin-token", token);
  }
  try {
    const response = await fetch(path, {
      ...options,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: "no-store",
    });
    const payload = await response.json().catch(() => null) as ApiEnvelope<T> | { error?: { message?: string; code?: string } } | null;
    if (!response.ok || !payload || !("data" in payload)) {
      const error = payload && "error" in payload ? payload.error : undefined;
      throw new ApiError(error?.message || `请求失败（${response.status}）`, response.status, error?.code);
    }
    return payload;
  } catch (error) {
    if (error instanceof ApiError || (error instanceof DOMException && error.name === "AbortError")) throw error;
    throw new ApiError(typeof navigator !== "undefined" && !navigator.onLine ? "网络已断开，请检查连接后重试" : "暂时无法连接服务，请稍后重试");
  }
}

export function mutateApi<T>(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) {
  return apiFetch<T>(path, { method, body, admin: true });
}

export function useApi<T>(path: string, params?: QueryParams, refreshKey = 0) {
  const query = toQuery(params);
  const requestKey = `${path}${query}`;
  const [state, setState] = useState<{
    data: T | null;
    asOf: number | null;
    loading: boolean;
    error: ApiError | null;
  }>({ data: null, asOf: null, loading: true, error: null });
  const [manualKey, setManualKey] = useState(0);
  const activeKeyRef = useRef<string | null>(null);
  // 单调递增的请求序号：同键 refetch 时也能区分「本次请求」与「旧请求」，避免旧响应覆盖新结果。
  const requestIdRef = useRef(0);

  const refetch = useCallback(() => setManualKey((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++requestIdRef.current;
    const keyChanged = activeKeyRef.current !== requestKey;
    activeKeyRef.current = requestKey;
    setState((current) => keyChanged
      ? { data: null, asOf: null, loading: true, error: null }
      : { ...current, loading: true, error: null });
    apiFetch<T>(requestKey, { signal: controller.signal })
      .then((result) => {
        if (requestIdRef.current !== requestId) return;
        setState({ data: result.data, asOf: result.asOf, loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (requestIdRef.current !== requestId) return;
        setState((current) => ({
          ...current,
          loading: false,
          error: error instanceof ApiError ? error : new ApiError("数据加载失败"),
        }));
      });
    return () => controller.abort();
  }, [requestKey, refreshKey, manualKey]);

  return { ...state, refetch };
}

export function useOnlineStatus() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

export type StreamStatus = "connecting" | "live" | "reconnecting" | "offline";

export interface RealtimeState {
  status: StreamStatus;
  reconnect: () => void;
}

const STREAM_EVENT_TYPES = ["item.created", "event.updated", "alert.created", "source.status", "stream.truncated"];

export function useRealtime(onEvent?: (type: string) => void): RealtimeState {
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;
  const reconnectRef = useRef<() => void>(() => {});

  useEffect(() => {
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    let retryCount = 0;
    let hasConnected = false;
    // 记录最近一次收到的事件游标，重连时用于回放，避免断线期间的消息丢失。
    let lastEventId: string | null = null;

    const clearRetry = () => {
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
    };

    const streamUrl = () => lastEventId
      ? `/api/v1/stream?lastEventId=${encodeURIComponent(lastEventId)}`
      : "/api/v1/stream";

    const connect = () => {
      if (disposed) return;
      clearRetry();
      source?.close();
      if (!navigator.onLine) {
        setStatus("offline");
        return;
      }
      // 连续失败达到 6 次后以 offline 呈现（后台仍按 30 秒封顶无限退避重试），
      // 用户可通过 reconnect() 立即手动重连。
      setStatus(retryCount >= 6 ? "offline" : hasConnected ? "reconnecting" : "connecting");
      const current = new EventSource(streamUrl());
      source = current;
      current.onopen = () => {
        if (disposed || source !== current) return;
        retryCount = 0;
        setStatus("live");
        // 首连不触发；自动/手动重连成功都仍触发 stream.reconnected。
        if (hasConnected) callbackRef.current?.("stream.reconnected");
        hasConnected = true;
      };
      current.onerror = () => {
        if (disposed || source !== current) return;
        if (!navigator.onLine) {
          setStatus("offline");
          return;
        }
        // 去掉 5 次上限：无限退避，延迟封顶 30 秒。
        retryCount += 1;
        const delay = Math.min(30_000, 1000 * 2 ** Math.min(retryCount, 6));
        setStatus(retryCount >= 6 ? "offline" : "reconnecting");
        current.close();
        source = null;
        clearRetry();
        retryTimer = setTimeout(connect, delay);
      };
      const track = (event: Event) => {
        const message = event as MessageEvent;
        if (message.lastEventId) lastEventId = message.lastEventId;
      };
      STREAM_EVENT_TYPES.forEach((type) => {
        current.addEventListener(type, (event) => {
          track(event);
          if (type !== "stream.truncated") callbackRef.current?.(type);
        });
      });
      current.addEventListener("message", track);
    };
    const handleOnline = () => { retryCount = 0; connect(); };
    const handleOffline = () => {
      clearRetry();
      setStatus("offline");
      source?.close();
    };
    // 暴露给外部的手动重连：重置退避计数并立即重连（带上 lastEventId 查询参数）。
    reconnectRef.current = () => {
      if (disposed) return;
      retryCount = 0;
      connect();
    };
    connect();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      disposed = true;
      clearRetry();
      source?.close();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const reconnect = useCallback(() => reconnectRef.current(), []);
  return { status, reconnect };
}
