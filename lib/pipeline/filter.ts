import { normalizeText } from "./normalize";

export const FILTER_RULE_VERSION = "1.0.0";

const DEFAULT_ADVERTISING_PATTERNS: readonly RegExp[] = [
  /(?:广告|推广|软文|营销)/i,
  /(?:打折|优惠|清仓|秒杀|返利|团购|优惠券)/i,
  /(?:点击购买|立即抢购|招商加盟|代购|加微信|微信号|兼职赚钱|低息贷款)/i,
];

const DEFAULT_NAVIGATION_PATTERNS: readonly RegExp[] = [
  /^(?:首页|网站地图|网站导航|相关阅读|上一页|下一页|登录|注册|联系我们|免责声明|隐私政策)$/i,
  /^(?:栏目|标签|专题)?(?:列表|导航)$/i,
];

export interface ContentFilterInput {
  title: string;
  contentText?: string;
  summary?: string;
  url?: string;
}

export interface ContentFilterOptions {
  minContentLength?: number;
  advertisingPatterns?: readonly RegExp[];
  navigationPatterns?: readonly RegExp[];
}

export interface FilterDecision {
  filtered: boolean;
  reasonCode: "none" | "advertising" | "navigation" | "too_short";
  reason: string;
  ruleVersion: string;
  matchedRules: string[];
}

function matches(pattern: RegExp, text: string): boolean {
  pattern.lastIndex = 0;
  return pattern.test(text);
}

/** 按版本化规则给出稳定、可读的过滤决策。 */
export function evaluateContentFilter(input: ContentFilterInput, options: ContentFilterOptions = {}): FilterDecision {
  const title = normalizeText(input.title);
  const body = normalizeText([input.summary, input.contentText].filter(Boolean).join("\n"));
  const combined = `${title}\n${body}`;
  const advertisingPatterns = options.advertisingPatterns ?? DEFAULT_ADVERTISING_PATTERNS;
  const navigationPatterns = options.navigationPatterns ?? DEFAULT_NAVIGATION_PATTERNS;
  const matchedRules: string[] = [];

  const isAdvertising = advertisingPatterns.some((pattern) => matches(pattern, combined));
  if (isAdvertising) matchedRules.push("advertising");
  const isNavigation = navigationPatterns.some((pattern) => matches(pattern, title));
  if (isNavigation) matchedRules.push("navigation");
  const meaningfulLength = combined.replace(/[^\p{L}\p{N}]/gu, "").length;
  const minContentLength = options.minContentLength ?? 30;
  const isTooShort = meaningfulLength < minContentLength;
  if (isTooShort) matchedRules.push("too_short");

  const reasonCode = isAdvertising ? "advertising" : isNavigation ? "navigation" : isTooShort ? "too_short" : "none";
  const reasons: Record<FilterDecision["reasonCode"], string> = {
    none: "通过内容过滤规则",
    advertising: "命中广告或营销内容规则",
    navigation: "标题属于导航、列表或站点功能页面",
    too_short: `有效文本长度 ${meaningfulLength}，低于最低要求 ${minContentLength}`,
  };
  return {
    filtered: reasonCode !== "none",
    reasonCode,
    reason: reasons[reasonCode],
    ruleVersion: FILTER_RULE_VERSION,
    matchedRules,
  };
}

export interface KeywordRule {
  includeKeywords?: readonly string[];
  excludeKeywords?: readonly string[];
  titleWeight?: number;
  minScore?: number;
}

export interface KeywordMatchResult {
  matched: boolean;
  score: number;
  matchedKeywords: string[];
  excludedKeywords: string[];
  explanation: {
    titleWeight: number;
    minScore: number;
    reasons: string[];
  };
}

/** 包含词采用任一命中语义；排除词优先，标题命中默认计 2 分。 */
export function matchKeywords(input: ContentFilterInput, rule: KeywordRule = {}): KeywordMatchResult {
  const title = normalizeText(input.title).toLocaleLowerCase("zh-CN");
  const body = normalizeText([input.summary, input.contentText].filter(Boolean).join("\n")).toLocaleLowerCase("zh-CN");
  const combined = `${title}\n${body}`;
  const includes = rule.includeKeywords ?? [];
  const excludes = rule.excludeKeywords ?? [];
  const titleWeight = rule.titleWeight ?? 2;
  const minScore = rule.minScore ?? (includes.length === 0 ? 0 : 1);
  const matchedKeywords: string[] = [];
  const excludedKeywords: string[] = [];
  const reasons: string[] = [];
  let score = 0;

  for (const keyword of excludes) {
    const normalizedKeyword = normalizeText(keyword).toLocaleLowerCase("zh-CN");
    if (normalizedKeyword && combined.includes(normalizedKeyword)) {
      excludedKeywords.push(keyword);
      reasons.push(`命中排除词“${keyword}”`);
    }
  }
  for (const keyword of includes) {
    const normalizedKeyword = normalizeText(keyword).toLocaleLowerCase("zh-CN");
    if (!normalizedKeyword) continue;
    const inTitle = title.includes(normalizedKeyword);
    if (inTitle || body.includes(normalizedKeyword)) {
      matchedKeywords.push(keyword);
      score += inTitle ? titleWeight : 1;
      reasons.push(`${inTitle ? "标题" : "正文"}命中包含词“${keyword}”，累计得分 ${score}`);
    }
  }
  if (includes.length === 0) reasons.push("未配置包含词，按匹配全部处理");

  const matched = excludedKeywords.length === 0
    && (includes.length === 0 || matchedKeywords.length > 0)
    && score >= minScore;
  if (excludedKeywords.length === 0 && includes.length > 0 && matchedKeywords.length === 0) reasons.push("未命中任何包含词");
  if (score < minScore) reasons.push(`得分 ${score} 低于阈值 ${minScore}`);
  return { matched, score, matchedKeywords, excludedKeywords, explanation: { titleWeight, minScore, reasons } };
}
