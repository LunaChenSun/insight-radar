import type { DataStatus } from "@/lib/types";

// 仅前端使用的议题类型，结构与服务端 lib/stories.ts 的返回一致；
// 独立定义以避免客户端引用服务端数据库模块，也无需改动 lib/client/types.ts。

export interface StoryClusterEvent {
  eventId: string;
  title: string;
  heatScore: number;
  firstSeenAt: number;
  lastSeenAt: number;
  score: number;
  matchedKeywords: string[];
}

export interface StoryCluster {
  id: string;
  title: string;
  summary: string;
  keywords: string[];
  eventCount: number;
  itemCount: number;
  sourceCount: number;
  heatScore: number;
  firstSeenAt: number;
  lastSeenAt: number;
  algorithmVersion: string;
  events: StoryClusterEvent[];
}

export interface StoryClusterListData {
  items: StoryCluster[];
  total: number;
  dataStatus: DataStatus;
}
