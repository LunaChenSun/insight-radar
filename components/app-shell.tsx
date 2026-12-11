"use client";

import { BellRing, ClipboardCheck, Database, FileText, Layers, LayoutDashboard, Moon, MoreHorizontal, Radar, Settings2, Sun, Waves } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ADMIN_TOKEN_KEY, useApi } from "@/lib/client/api";
import type { HealthData } from "@/lib/client/types";
import { DataStatusBadge } from "./status";
import { Button, Drawer, Field, Input, Modal, Toast, cn } from "./ui";

const navigation = [
  { href: "/", label: "总览", description: "全域舆情态势", icon: LayoutDashboard },
  { href: "/items", label: "信息明细", description: "有效信息与原文", icon: FileText },
  { href: "/topics", label: "话题监测", description: "监测规则与词库", icon: Radar },
  { href: "/stories", label: "议题聚合", description: "多事件议题归并", icon: Layers },
  { href: "/labels", label: "标注", description: "人工标注与阈值评估", icon: ClipboardCheck },
  { href: "/alerts", label: "预警中心", description: "风险预警与通知", icon: BellRing },
  { href: "/sources", label: "数据源", description: "采集与运行状态", icon: Database },
];

// 全局健康状态横幅：由 AppShell 单点渲染，保证 demo/partial/empty/stale 在全部页面均可见且不重复堆叠。
const globalStatusMeta: Record<string, { message: string; className: string }> = {
  demo: { message: "当前为 DEMO 演示模式，全站数据仅用于功能演示，不代表真实舆情。", className: "border-violet-200 bg-violet-50 text-violet-700" },
  partial: { message: "部分数据源异常，当前统计可能不完整。", className: "border-amber-200 bg-amber-50 text-amber-800" },
  empty: { message: "系统尚未采集到数据，启动采集后将自动展示。", className: "border-slate-200 bg-slate-50 text-slate-600" },
  stale: { message: "部分数据可能已过期，请检查数据源最近成功采集时间。", className: "border-amber-200 bg-amber-50 text-amber-800" },
};

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" || pathname.startsWith("/events/") : pathname.startsWith(href);
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex min-w-0 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2" aria-label="观潮 Insight Radar 首页">
      <span className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-600 text-white shadow-lg shadow-brand-600/20">
        <Waves className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
        <span className="absolute bottom-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-cyan-300" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[17px] font-bold tracking-[0.08em] text-ink">观潮</span>
        {!compact && <span className="mt-0.5 block text-[9px] font-semibold tracking-[0.2em] text-slate-400">INSIGHT RADAR</span>}
      </span>
    </Link>
  );
}

const mobilePrimaryHrefs = new Set(["/", "/items", "/stories", "/alerts"]);
const mobilePrimaryNav = navigation.filter((item) => mobilePrimaryHrefs.has(item.href));
const mobileMoreNav = navigation.filter((item) => !mobilePrimaryHrefs.has(item.href));

const THEME_STORAGE_KEY = "insight-radar-theme";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [token, setToken] = useState("");
  const [toast, setToast] = useState("");
  const [dark, setDark] = useState(false);
  const current = navigation.find((item) => isActive(pathname, item.href)) || navigation[0];
  const isEventDetail = pathname.startsWith("/events/");
  const health = useApi<HealthData>("/api/v1/health");
  const dataStatus = health.data?.dataStatus;
  const globalBanner = dataStatus && dataStatus !== "healthy" ? globalStatusMeta[dataStatus] : null;

  useEffect(() => {
    const savedDark = window.localStorage.getItem(THEME_STORAGE_KEY) === "dark"
      || document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", savedDark);
    setDark(savedDark);
  }, []);

  const toggleTheme = () => {
    const nextDark = !dark;
    document.documentElement.classList.toggle("dark", nextDark);
    window.localStorage.setItem(THEME_STORAGE_KEY, nextDark ? "dark" : "light");
    setDark(nextDark);
  };

  useEffect(() => {
    if (settingsOpen) setToken(window.localStorage.getItem(ADMIN_TOKEN_KEY) || "");
  }, [settingsOpen]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const saveToken = () => {
    if (token.trim()) window.localStorage.setItem(ADMIN_TOKEN_KEY, token.trim());
    else window.localStorage.removeItem(ADMIN_TOKEN_KEY);
    setSettingsOpen(false);
    setToast(token.trim() ? "管理令牌已保存，仅用于当前浏览器写操作" : "管理令牌已清除");
  };

  return (
    <div className="min-h-dvh bg-[#f5f7fb] text-ink">
      <a href="#main-content" className="fixed left-4 top-3 z-[80] -translate-y-20 rounded-lg bg-brand-600 px-4 py-2 text-sm text-white transition focus:translate-y-0">跳至主要内容</a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-slate-200/80 bg-white lg:flex">
        <div className="flex h-20 items-center px-6"><Brand /></div>
        <div className="px-4 pt-5">
          <p className="mb-3 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">监测工作台</p>
          <nav className="space-y-1.5" aria-label="主导航">
            {navigation.map((item) => {
              const active = isActive(pathname, item.href);
              const Icon = item.icon;
              return (
                <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={cn(
                  "group flex items-center gap-3 rounded-xl px-3 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                  active ? "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-500/15 shadow-sm" : "text-slate-500 hover:bg-slate-50 hover:text-ink",
                )}>
                  <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600")} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{item.label}</span>
                    <span className={cn("mt-0.5 block text-[10px]", active ? "text-brand-600/65" : "text-slate-400")}>{item.description}</span>
                  </span>
                  {active && <span className="ml-auto h-5 w-0.5 rounded-full bg-brand-600" aria-hidden="true" />}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="mt-auto p-4">
          <div className="rounded-2xl border border-brand-100 bg-gradient-to-br from-brand-50 to-white p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-brand-700"><Radar className="h-4 w-4" aria-hidden="true" />全域态势感知</div>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">聚合公开信息，洞察传播脉络，及时识别风险信号。</p>
          </div>
          <p className="mt-5 text-center text-[9px] tracking-[0.15em] text-slate-300">INSIGHT RADAR · 观潮</p>
        </div>
      </aside>

      <div className="min-w-0 lg:pl-60">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200/70 bg-white/90 px-4 backdrop-blur-xl sm:px-6 lg:h-[72px] lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="lg:hidden"><Brand compact /></div>
            <div className="hidden min-w-0 lg:block">
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <span>观潮工作台</span><span aria-hidden="true">/</span><span>{current.label}</span>
                {isEventDetail && <><span aria-hidden="true">/</span><span className="text-slate-600">事件详情</span></>}
              </div>
              <h1 className="mt-0.5 truncate text-sm font-semibold text-slate-700">{isEventDetail ? "事件传播脉络与关联信息研判" : current.description}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-2 rounded-full bg-slate-100/80 px-3 py-1.5 text-[11px] text-slate-500 sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />智能监测工作台</span>
            <Button variant="ghost" size="icon" aria-label={dark ? "切换浅色模式" : "切换深色模式"} title={dark ? "切换浅色模式" : "切换深色模式"} aria-pressed={dark} onClick={toggleTheme}>
              {dark ? <Sun className="h-[18px] w-[18px]" aria-hidden="true" /> : <Moon className="h-[18px] w-[18px]" aria-hidden="true" />}
            </Button>
            <Button variant="ghost" size="icon" aria-label="管理令牌设置" title="管理令牌设置" onClick={() => setSettingsOpen(true)}><Settings2 className="h-[18px] w-[18px]" /></Button>
          </div>
        </header>
        {globalBanner && <div className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2.5 text-xs sm:px-6 lg:px-8", globalBanner.className)}>
          <DataStatusBadge status={dataStatus} />
          <span className="min-w-0">{globalBanner.message}</span>
        </div>}
        <main id="main-content" className="mx-auto w-full max-w-[1680px] px-4 pb-24 pt-5 sm:px-6 sm:pt-6 lg:px-8 lg:pb-10 lg:pt-7" tabIndex={-1}>{children}</main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="移动端主导航">
        {mobilePrimaryNav.map((item) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={cn("flex min-w-0 flex-col items-center gap-1 py-2.5 text-[10px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500", active ? "text-brand-600" : "text-slate-400")}>
            <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" /><span className="truncate">{item.label}</span>
          </Link>;
        })}
        <button type="button" aria-label="更多功能导航" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)}
          className={cn("flex min-w-0 flex-col items-center gap-1 py-2.5 text-[10px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500",
            mobileMoreNav.some((item) => isActive(pathname, item.href)) ? "text-brand-600" : "text-slate-400")}>
          <MoreHorizontal className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" /><span className="truncate">更多</span>
        </button>
      </nav>

      <Drawer open={moreOpen} onOpenChange={setMoreOpen} title="更多模块">
        <nav className="space-y-2" aria-label="移动端更多导航">
          {mobileMoreNav.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link key={item.href} href={item.href} onClick={() => setMoreOpen(false)} aria-current={active ? "page" : undefined}
                className={cn("flex items-center gap-3 rounded-xl border px-4 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                  active ? "border-brand-200 bg-brand-50 text-brand-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
                <Icon className={cn("h-5 w-5 shrink-0", active ? "text-brand-600" : "text-slate-400")} aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{item.label}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{item.description}</p>
                </div>
              </Link>
            );
          })}
        </nav>
      </Drawer>

      <Modal open={settingsOpen} onOpenChange={setSettingsOpen} title="管理令牌" description="当服务端配置 ADMIN_TOKEN 时，写操作需要验证令牌。" footer={<><Button onClick={() => setSettingsOpen(false)}>取消</Button><Button variant="primary" onClick={saveToken}>保存设置</Button></>}>
        <Field label="访问令牌" hint="令牌仅保存在当前浏览器 localStorage 中，并随写操作请求发送。留空可清除。">
          <Input type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} placeholder="输入管理令牌" onKeyDown={(event) => { if (event.key === "Enter") saveToken(); }} />
        </Field>
      </Modal>
      {toast && <Toast message={toast} onClose={() => setToast("")} />}
    </div>
  );
}
