import type { Collector, CollectResult, SourceConfig } from "./types";
import { SourceNotConfiguredError } from "./types";

/**
 * 官方 API 扩展点。不同平台的授权字段与响应结构不同，获得接口文档后
 * 在 registry 中注册独立实现；无凭据时明确失败，不抓取网页或制造数据。
 */
export class OfficialApiCollector implements Collector {
  async collect(_source: import("@/lib/db/schema").Source, config: SourceConfig): Promise<CollectResult> {
    const missing = (config.requiredEnv || []).filter((key) => !process.env[key]);
    if (missing.length > 0 || !config.enabled) {
      throw new SourceNotConfiguredError(missing.length ? `缺少官方接口配置：${missing.join(", ")}` : "官方接口尚未启用");
    }
    throw new SourceNotConfiguredError("该平台官方响应适配器尚未配置，请按已授权接口文档扩展");
  }
}
