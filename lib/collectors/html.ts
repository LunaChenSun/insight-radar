import * as cheerio from "cheerio";
import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";
import type { Collector, CollectResult, SourceConfig } from "./types";
import { safeFetchText, sourceFetchOptions } from "./http";
import { normalizeText } from "@/lib/pipeline/normalize";

export class HtmlCollector implements Collector {
  async collect(source: import("@/lib/db/schema").Source, config: SourceConfig): Promise<CollectResult> {
    if (!config.selectors) throw new Error("HTML 来源缺少 selectors 配置");
    const response = await safeFetchText(config.url, sourceFetchOptions(source, config));
    if (response.notModified) return { items: [], notModified: true, etag: response.etag, lastModified: response.lastModified };
    const $ = cheerio.load(response.text);
    const selectors = config.selectors;
    const entries = $(selectors.item).slice(0, config.maxArticles ?? 20).toArray();
    const items = [];
    for (const element of entries) {
      const node = $(element);
      const title = normalizeText(node.find(selectors.title).first().text() || node.find(selectors.title).first().attr("title") || "");
      const href = node.find(selectors.link).first().attr("href");
      if (!title || !href) continue;
      const url = new URL(href, response.finalUrl || config.url).toString();
      let contentText = normalizeText(node.find(selectors.content || selectors.summary || "").text());
      if (selectors.content && contentText.length < 30) {
        try {
          const detail = await safeFetchText(url, { timeoutMs: config.requestTimeoutMs, maxBytes: config.maxResponseBytes });
          const dom = new JSDOM(detail.text, { url });
          const article = new Readability(dom.window.document).parse();
          contentText = normalizeText(article?.textContent || "");
        } catch {
          // 列表摘要仍可使用；正文抓取失败不伪装为完整正文。
        }
      }
      const timeText = selectors.time ? node.find(selectors.time).attr("datetime") || node.find(selectors.time).text() : "";
      const parsedTime = timeText ? Date.parse(timeText) : NaN;
      items.push({
        externalId: url,
        url,
        title,
        summary: normalizeText(node.find(selectors.summary || "").text()).slice(0, 500),
        contentText,
        publishedAt: Number.isFinite(parsedTime) ? parsedTime : undefined,
      });
    }
    return { items, etag: response.etag, lastModified: response.lastModified };
  }
}
