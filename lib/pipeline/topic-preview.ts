import type { Item } from "@/lib/db/schema";
import { matchKeywords } from "./filter";

export interface TopicPreviewInput {
  includeKeywords: string[];
  excludeKeywords: string[];
  platforms: string[];
  regions: string[];
}

export function evaluateTopicPreviewItem(
  item: Pick<Item, "title" | "summary" | "contentText" | "platform" | "regionCode">,
  input: TopicPreviewInput,
) {
  const keywordResult = matchKeywords(item, input);
  const reasons = [...keywordResult.explanation.reasons];
  const platformMatched = !input.platforms.length || input.platforms.includes(item.platform);
  const regionMatched = !input.regions.length || input.regions.includes(item.regionCode);
  if (!platformMatched) reasons.push(`平台 ${item.platform} 不在监测范围`);
  if (!regionMatched) reasons.push(`地域 ${item.regionCode} 不在监测范围`);
  return {
    ...keywordResult,
    matched: keywordResult.matched && platformMatched && regionMatched,
    explanation: { ...keywordResult.explanation, reasons },
  };
}
