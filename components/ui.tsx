"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { AlertCircle, CheckCircle2, Inbox, Loader2, RefreshCw, X } from "lucide-react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { forwardRef } from "react";

export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({
  className, variant = "secondary", size = "md", loading, disabled, children, type = "button", ...props
}, ref) {
  const variants: Record<ButtonVariant, string> = {
    primary: "bg-brand-600 text-white shadow-sm hover:bg-brand-700 border-brand-600",
    secondary: "bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50 shadow-sm",
    ghost: "bg-transparent text-slate-600 border-transparent hover:bg-slate-100 hover:text-ink",
    danger: "bg-white text-rose-600 border-rose-200 hover:bg-rose-50",
  };
  const sizes: Record<ButtonSize, string> = {
    sm: "h-8 px-3 text-xs gap-1.5 rounded-lg",
    md: "h-10 px-4 text-sm gap-2 rounded-xl",
    icon: "h-10 w-10 p-0 rounded-xl",
  };
  return (
    <button ref={ref} type={type} disabled={disabled || loading} className={cn(
      "inline-flex shrink-0 items-center justify-center border font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
      variants[variant], sizes[size], className,
    )} {...props}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
});

export function Card({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("min-w-0 rounded-2xl border border-slate-200/80 bg-white shadow-panel", className)} {...props}>{children}</div>;
}

export function Panel({ title, description, action, children, className, contentClassName }: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <Card className={className}>
      <div className="flex min-w-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
          {description && <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className={cn("min-w-0 p-5 sm:p-6", contentClassName)}>{children}</div>
    </Card>
  );
}

export function Badge({ children, className, dot }: { children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn("inline-flex max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium leading-none ring-1 ring-inset", className || "bg-slate-100 text-slate-600 ring-slate-500/10")}>
      {dot && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />}
      <span className="inline-flex items-center gap-1 truncate">{children}</span>
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-slate-100", className)} aria-hidden="true" />;
}

export function LoadingBlock({ label = "正在加载数据" }: { label?: string }) {
  return (
    <div className="flex min-h-44 items-center justify-center gap-2 text-sm text-slate-500" role="status">
      <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />{label}
    </div>
  );
}

export function EmptyState({ title = "暂无数据", description = "当前条件下没有可展示的内容", action, compact = false }: {
  title?: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-5 text-center", compact ? "py-8" : "min-h-48 py-10")}>
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><Inbox className="h-5 w-5" aria-hidden="true" /></div>
      <p className="text-sm font-medium text-slate-700">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, compact = false }: { error: Error | string; onRetry?: () => void; compact?: boolean }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-5 text-center", compact ? "py-7" : "min-h-48 py-10")} role="alert">
      <AlertCircle className="mb-3 h-6 w-6 text-rose-500" aria-hidden="true" />
      <p className="text-sm font-medium text-slate-800">数据暂时无法加载</p>
      <p className="mt-1 max-w-md break-words text-xs leading-5 text-slate-500">{typeof error === "string" ? error : error.message}</p>
      {onRetry && <Button className="mt-4" size="sm" onClick={onRetry}><RefreshCw className="h-3.5 w-3.5" />重新加载</Button>}
    </div>
  );
}

export const inputClassName = "h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 disabled:bg-slate-50 disabled:text-slate-400";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(inputClassName, className)} {...props} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...props }, ref) {
  return <select ref={ref} className={cn(inputClassName, "ui-select cursor-pointer py-1.5 leading-5", className)} {...props}>{children}</select>;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn(inputClassName, "h-auto min-h-24 resize-y py-2.5 leading-6", className)} {...props} />;
});

export function Field({ label, hint, error, required, children, className }: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="mb-1.5 block text-xs font-medium text-slate-600">{label}{required && <span className="ml-1 text-rose-500" aria-hidden="true">*</span>}</span>
      {children}
      {(error || hint) && <span className={cn("mt-1.5 block text-[11px] leading-4", error ? "text-rose-600" : "text-slate-400")}>{error || hint}</span>}
    </label>
  );
}

export function Modal({ open, onOpenChange, title, description, children, footer, wide = false }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/35 backdrop-blur-[2px] data-[state=open]:animate-fade-in" />
        <Dialog.Content className={cn(
          "fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/50 bg-white shadow-2xl outline-none",
          wide ? "max-w-3xl" : "max-w-lg",
        )}>
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
            <div>
              <Dialog.Title className="text-base font-semibold text-ink">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-1 text-xs leading-5 text-slate-500">{description}</Dialog.Description>}
            </div>
            <Dialog.Close asChild><Button size="icon" variant="ghost" className="-mr-2 -mt-2 h-9 w-9" aria-label="关闭对话框"><X className="h-4 w-4" /></Button></Dialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">{children}</div>
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-6">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Drawer({ open, onOpenChange, title, children, footer }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/35 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-[min(92vw,380px)] flex-col bg-white shadow-2xl outline-none">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <Dialog.Title className="text-base font-semibold text-ink">{title}</Dialog.Title>
            <Dialog.Close asChild><Button size="icon" variant="ghost" aria-label="关闭筛选抽屉"><X className="h-4 w-4" /></Button></Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">{children}</div>
          {footer && <div className="flex gap-3 border-t border-slate-100 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = "确认删除", onConfirm, loading }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  loading?: boolean;
}) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={title} description={description} footer={<>
      <Button onClick={() => onOpenChange(false)}>取消</Button>
      <Button variant="danger" className="border-rose-600 bg-rose-600 text-white hover:bg-rose-700" loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
    </>}>
      <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-700">此操作无法撤销，请确认后继续。</div>
    </Modal>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cn("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50", checked ? "bg-brand-600" : "bg-slate-300")}>
      <span className={cn("toggle-thumb pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform", checked ? "translate-x-5" : "translate-x-0")} />
    </button>
  );
}

export function Toast({ message, tone = "success", onClose }: { message: string; tone?: "success" | "error"; onClose?: () => void }) {
  return (
    <div className="fixed bottom-5 left-1/2 z-[70] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-xl" role={tone === "error" ? "alert" : "status"} aria-live="polite">
      {tone === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />}
      <span className="min-w-0 flex-1 break-words leading-5">{message}</span>
      {onClose && <button type="button" onClick={onClose} className="rounded p-0.5 text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" aria-label="关闭提示"><X className="h-4 w-4" /></button>}
    </div>
  );
}
