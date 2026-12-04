'use client';

import type { LucideIcon } from 'lucide-react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6 bg-white rounded-2xl border border-dashed border-[#dfd2c3]">
      <div className="w-14 h-14 rounded-2xl bg-[#fdf0f3] text-[#c23b5a] flex items-center justify-center mb-4">
        <Icon className="w-7 h-7" />
      </div>
      <h3 className="text-base font-bold text-[#2b1b17]">{title}</h3>
      <p className="text-sm text-[#6e5a53] max-w-md mt-1.5">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#c23b5a] hover:bg-[#a52d49] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function LoadingState({ message = 'Carregando dados...' }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3 text-[#6e5a53]">
      <div className="w-9 h-9 rounded-full border-3 border-[#f0d5dc] border-t-[#c23b5a] animate-spin" />
      <p className="text-sm font-medium">{message}</p>
    </div>
  );
}

export function FeedbackBanner({
  type,
  message,
  onDismiss,
}: {
  type: 'error' | 'success';
  message: string;
  onDismiss?: () => void;
}) {
  const isError = type === 'error';
  return (
    <div
      className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
        isError
          ? 'bg-red-50 border-red-200 text-red-800'
          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
      }`}
    >
      <div className="flex items-start gap-2.5">
        {isError ? (
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
        ) : (
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
        )}
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-semibold underline opacity-80 hover:opacity-100 cursor-pointer shrink-0"
        >
          Fechar
        </button>
      )}
    </div>
  );
}
