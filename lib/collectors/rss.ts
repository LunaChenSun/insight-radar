import Parser from "rss-parser";
import type { Collector, CollectResult, SourceConfig } from "./types";
import { safeFetchText, sourceFetchOptions } from "./http";
import { normalizeText } from "@/lib/pipeline/normalize";

const parser = new Parser();

export class RssCollector implements Collector {
  async collect(source: import("@/lib/db/schema").Source, config: SourceConfig): Promise<CollectResult> {
    const response = await safeFetchText(config.url, sourceFetchOptions(source, config));
    if (response.notModified) return { items: [], notModified: true, etag: response.etag, lastModified: response.lastModified };
    const feed = await parser.parseString(response.text);
    const items = feed.items.flatMap((entry) => {
      if (!entry.link || !entry.title) return [];
      const published = entry.isoDate || entry.pubDate;
      const timestamp = published ? Date.parse(published) : NaN;
      const summary = normalizeText(entry.contentSnippet || entry.summary || "");
      const content = normalizeText(entry.content || entry["content:encoded"] || summary);
      return [{
        externalId: entry.guid || entry.id || entry.link,
        url: new URL(entry.link, response.finalUrl || config.url).toString(),
        title: normalizeText(entry.title),
        summary,
        contentText: content,
        author: entry.creator || entry.author,
        publishedAt: Number.isFinite(timestamp) ? timestamp : undefined,
        language: feed.language || "zh-CN",
        metadata: { categories: entry.categories || [], feedTitle: feed.title || source.name },
      }];
    });
    return { items, etag: response.etag, lastModified: response.lastModified };
  }
}
