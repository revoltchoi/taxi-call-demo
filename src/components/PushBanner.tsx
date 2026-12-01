import { useEffect } from 'react';
import { useTaxi } from '../hooks/useTaxi';
import { formatClock } from '../lib/geo';

/** 인앱 푸시 배너 (6초 후 자동 닫힘) */
export function PushBanner() {
  const { state, store } = useTaxi();
  const banner = state.pushBanner;

  useEffect(() => {
    if (!banner) return;
    const timer = window.setTimeout(() => store.dismissPushBanner(), 6_000);
    return () => window.clearTimeout(timer);
  }, [banner, store]);

  if (!banner) return null;

  return (
    <div className="pointer-events-none fixed left-1/2 top-16 z-40 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2">
      <div className="animate-slideUp pointer-events-auto flex items-start gap-2 rounded-2xl border border-slate-700 bg-slate-900/95 px-3 py-2.5 text-white shadow-2xl">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-400 text-sm">
          🔔
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold">{banner.title}</p>
          <p className="text-[11px] text-slate-300">{banner.body}</p>
          <p className="mt-0.5 text-[9px] text-slate-500">
            인앱 푸시 · {formatClock(banner.at)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => store.dismissPushBanner()}
          aria-label="푸시 배너 닫기"
          className="text-[11px] text-slate-400 hover:text-white"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
