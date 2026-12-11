import { expect, test } from "@playwright/test";

const routes = [
  "/",
  "/items",
  "/stories",
  "/labels",
  "/events/demo-event-storm",
  "/topics",
  "/alerts",
  "/sources",
];

test("真实移动视口下八个页面均无元素级横向溢出", async ({ page }) => {
  for (const route of routes) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.getByText("DEMO 演示数据", { exact: true })).toBeVisible();
    await page.waitForTimeout(800);

    const overflow = await page.evaluate(() => {
      const viewport = document.documentElement.clientWidth;
      const hasScrollableAncestor = (element: Element) => {
        let parent = element.parentElement;
        while (parent && parent !== document.body) {
          const style = getComputedStyle(parent);
          if (style.overflowX === "auto" || style.overflowX === "scroll") return true;
          parent = parent.parentElement;
        }
        return false;
      };
      const offenders = [...document.querySelectorAll("main *")].filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || rect.right <= viewport + 1) return false;
        const style = getComputedStyle(element);
        if (style.position === "fixed" || style.visibility === "hidden" || style.display === "none") return false;
        return !hasScrollableAncestor(element);
      }).slice(0, 8).map((element) => ({
        tag: element.tagName,
        className: String(element.className || "").slice(0, 120),
        right: Math.round(element.getBoundingClientRect().right),
      }));
      return { viewport, documentWidth: document.documentElement.scrollWidth, offenders };
    });

    expect(overflow.offenders, `${route} 存在元素级横向溢出：${JSON.stringify(overflow)}`).toEqual([]);
    expect(overflow.documentWidth, `${route} document 横向溢出`).toBeLessThanOrEqual(overflow.viewport);
  }
});
