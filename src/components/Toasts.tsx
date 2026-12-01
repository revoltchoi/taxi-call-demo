import { useTaxi } from '../hooks/useTaxi';
import type { ToastKind } from '../types/taxi';

const TONE: Record<ToastKind, string> = {
  info: 'border-slate-700 bg-slate-900 text-white',
  success: 'border-emerald-500 bg-emerald-500 text-white',
  warn: 'border-amber-400 bg-amber-400 text-slate-900',
  error: 'border-rose-500 bg-rose-500 text-white',
};

const ICON: Record<ToastKind, string> = {
  info: 'ℹ️',
  success: '✅',
  warn: '⚠️',
  error: '⛔',
};

export function Toasts() {
  const { state, store } = useTaxi();

  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col gap-1.5">
      {state.toasts.map((toast) => (
        <div
          key={toast.id}
          className={`animate-slideUp pointer-events-auto flex items-start gap-2 rounded-xl border px-3 py-2.5 shadow-lg ${TONE[toast.kind]}`}
          role="status"
        >
          <span className="text-sm leading-5">{ICON[toast.kind]}</span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold leading-5">{toast.title}</p>
            {toast.message && <p className="text-[11px] opacity-85">{toast.message}</p>}
          </div>
          <button
            type="button"
            onClick={() => store.dismissToast(toast.id)}
            aria-label="알림 닫기"
            className="text-[11px] opacity-60 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
