import { z } from "zod";

export const topicInput = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().max(500).default(""),
  includeKeywords: z.array(z.string().trim().min(1)).max(100).default([]),
  excludeKeywords: z.array(z.string().trim().min(1)).max(100).default([]),
  platforms: z.array(z.string()).default([]),
  regions: z.array(z.string()).default([]),
  enabled: z.boolean().default(true),
});
