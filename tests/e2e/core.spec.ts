import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const demoEventTitle = "【演示】南方多地升级暴雨预警，重点区域启动应急响应";

async function expectOverviewReady(page: Page) {
  await expect(page.getByRole("heading", { name: "全域舆情总览", exact: true })).toBeVisible();
  await expect(page.getByText("DEMO 演示数据", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: demoEventTitle, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "热点事件榜单", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "舆情信息量与负面信息量趋势图", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: /^情感分布：/ })).toBeVisible();
  await expect(page.getByRole("img", { name: "信息来源条目数量分布图", exact: true })).toBeVisible();
}

async function expectEventReady(page: Page) {
  await expect(page.getByText("DEMO 演示数据", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: demoEventTitle, exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "事件条目数量与热度趋势图", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /在新窗口打开原文/ }).first()).toBeVisible();
}

const routes = [
  { path: "/", name: "总览", ready: expectOverviewReady },
  { path: "/events/demo-event-storm", name: "事件详情", ready: expectEventReady },
  {
    path: "/items",
    name: "信息明细",
    ready: async (page: Page) => {
      await expect(page.getByRole("heading", { name: "信息明细", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "信息列表", exact: true })).toBeVisible();
    },
  },
  {
    path: "/stories",
    name: "议题聚合",
    ready: async (page: Page) => {
      await expect(page.getByRole("heading", { name: "议题聚合", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "议题列表", exact: true })).toBeVisible();
    },
  },
  {
    path: "/labels",
    name: "人工标注评估",
    ready: async (page: Page) => {
      await expect(page.getByRole("heading", { name: "人工标注评估", exact: true })).toBeVisible();
      await expect(page.getByText(/待标注/).first()).toBeVisible();
    },
  },
  {
    path: "/topics",
    name: "话题监测",
    ready: async (page: Page) => {
      await expect(page.getByRole("heading", { name: "话题监测", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "极端天气与公共安全", exact: true })).toBeVisible();
    },
  },
  {
    path: "/alerts",
    name: "预警中心",
    ready: async (page: Page) => {
      await expect(page.getByRole("heading", { name: "预警中心", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "重大负面舆情｜【演示】多地发布暴雨红色预警", exact: true })).toBeVisible();
    },
  },
  {
    path: "/sources",
    name: "数据源",
    ready: async (page: Page) => {
      await expect(page.getByRole("heading", { name: "数据源", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "演示新闻网", exact: true }).first()).toBeVisible();
    },
  },
];

test("总览展示真实 demo 标题、图表和热点榜单", async ({ page }) => {
  await page.goto("/");
  await expectOverviewReady(page);
});

test("从榜单进入事件详情并提供原文链接", async ({ page }) => {
  await page.goto("/");
  const eventLink = page.getByRole("link", { name: demoEventTitle, exact: true });
  await expect(eventLink).toBeVisible();
  await eventLink.click();

  await expect(page).toHaveURL(/\/events\/demo-event-storm$/);
  await expectEventReady(page);
  const originalLink = page.getByRole("link", { name: /在新窗口打开原文/ }).first();
  await expect(originalLink).toHaveAttribute("href", /^https:\/\/example\.com\/demo\/demo-event-storm\//);
  await expect(originalLink).toHaveAttribute("target", "_blank");
  await expect(originalLink).toHaveAttribute("rel", /noopener/);
});

for (const route of routes.slice(2)) {
  test(`${route.name}页面可访问并加载 demo 内容`, async ({ page }) => {
    await page.goto(route.path);
    await route.ready(page);
    await expect(page.getByText("DEMO 演示数据", { exact: true })).toBeVisible();
  });
}

const viewports = [
  { name: "手机 375x812", width: 375, height: 812 },
  { name: "平板 768x1024", width: 768, height: 1024 },
  { name: "桌面 1440x900", width: 1440, height: 900 },
];

test("议题 CSV 同时遵循多事件范围和搜索词", async ({ page }) => {
  await page.goto("/stories");
  const stories = page.locator("main ol > li > article");
  await expect(stories.first()).toBeVisible();
  await page.getByRole("button", { name: "仅看多事件议题" }).click();
  await expect(stories).toHaveCount(1);
  const exportButton = page.getByRole("button", { name: "导出议题 CSV" });
  const exportRows = async () => {
    const download = page.waitForEvent("download");
    await exportButton.click();
    const file = await (await download).path();
    return (await readFile(file!, "utf8")).trimEnd().split(/\r?\n/).slice(1);
  };
  expect(await exportRows()).toHaveLength(1);
  await page.getByRole("searchbox", { name: "搜索议题或关键词" }).fill("演示库没有这个议题");
  await expect(stories).toHaveCount(0);
  expect(await exportRows()).toHaveLength(0);
});

test("统计卡可以进入对应明细", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "查看热点事件明细" })).toHaveAttribute("href", /#hot-events$/);
  await expect(page.getByRole("link", { name: "查看活跃来源" })).toHaveAttribute("href", "/sources");

  await page.getByRole("link", { name: "查看信息总量明细" }).click();
  await expect(page).toHaveURL(/\/items/);
  await expect(page.getByRole("heading", { name: "信息明细", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "信息列表", exact: true })).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: "查看负面信息占比明细" }).click();
  await expect(page).toHaveURL(/itemSentiment=negative/);
  await expect(page.getByRole("heading", { name: "负面信息明细", exact: true })).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: "查看未确认预警" }).click();
  await expect(page).toHaveURL(/\/alerts\?status=new/);
  await expect(page.getByRole("button", { name: "待确认", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("非法自定义时间 URL 安全回退到 24 小时", async ({ page }) => {
  await page.goto("/?range=custom&from=9007199254740991&to=9007199254740991");
  await expect(page.getByRole("heading", { name: "全域舆情总览", exact: true })).toBeVisible();
  await expect(page.getByText("默认 24 小时 · 全部平台", { exact: true })).toBeVisible();
});

test("关键词输入等待停止后才发起筛选请求", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "全域舆情总览", exact: true })).toBeVisible();
  let keywordRequests = 0;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/v1/hot-events" && url.searchParams.has("keyword")) keywordRequests++;
  });
  await page.getByRole("button", { name: "展开筛选", exact: true }).click();
  const input = page.getByPlaceholder("输入关键词");
  await input.pressSequentially("暴雨", { delay: 150 });
  await page.waitForTimeout(700);
  expect(keywordRequests).toBe(1);
});

test("切换预警状态时不会把旧列表当作当前结果", async ({ page }) => {
  await page.route("**/api/v1/alerts**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("status") === "acknowledged") {
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
    await route.continue();
  });
  await page.goto("/alerts");
  await expect(page.getByRole("heading", { name: "预警中心", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "已确认", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("正在加载预警记录");
  await expect(page.getByRole("heading", { name: "重大负面舆情｜【演示】多地发布暴雨红色预警", exact: true })).toHaveCount(0);
});

for (const viewport of viewports) {
  test(`${viewport.name} 下核心页面无 document 横向溢出`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    for (const route of routes) {
      await page.goto(route.path);
      await route.ready(page);
      const width = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: document.documentElement.clientWidth,
      }));
      expect(
        width.document,
        `${route.name}在 ${viewport.name} 下横向溢出：document=${width.document}, viewport=${width.viewport}`,
      ).toBeLessThanOrEqual(width.viewport);
    }
  });
}
