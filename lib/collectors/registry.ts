import type { Collector } from "./types";
import { RssCollector } from "./rss";
import { HtmlCollector } from "./html";

const collectors: Record<string, Collector> = {
  rss: new RssCollector(),
  html: new HtmlCollector(),
};

export function getCollector(adapter: string): Collector {
  const collector = collectors[adapter];
  if (!collector) throw new Error(`采集适配器未注册：${adapter}`);
  return collector;
}

export function registerCollector(adapter: string, collector: Collector) {
  collectors[adapter] = collector;
}
