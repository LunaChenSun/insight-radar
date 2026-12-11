export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // 借助 globalThis 标记抵御 HMR / 重复调用，确保迁移、配置同步与调度器只启动一次。
  const globalForInstrumentation = globalThis as unknown as { instrumentationRegistered?: boolean };
  if (globalForInstrumentation.instrumentationRegistered) return;
  globalForInstrumentation.instrumentationRegistered = true;
  const { runMigrations } = await import("./lib/db/client");
  const { syncSourceConfigs, recoverInterruptedCollections } = await import("./lib/collectors/config");
  const { startScheduler } = await import("./lib/jobs/scheduler");
  runMigrations();
  syncSourceConfigs();
  recoverInterruptedCollections();
  startScheduler();
}
