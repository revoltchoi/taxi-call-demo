import { useTaxi } from '../hooks/useTaxi';
import type { ViewMode } from '../types/taxi';
import { Badge, DRIVER_STATUS_LABEL, METER_STATUS_LABEL } from './ui';

const VIEW_OPTIONS: { value: ViewMode; label: string; short: string }[] = [
  { value: 'BOTH', label: '양쪽 동시 보기 (데모)', short: '양쪽 동시' },
  { value: 'PASSENGER', label: '단골 승객 화면', short: '승객' },
  { value: 'DRIVER', label: '내 단골 기사 화면', short: '기사' },
];

const DRIVER_TONE = {
  OFFLINE: 'slate',
  AVAILABLE: 'green',
  MATCHED: 'amber',
  IN_PROGRESS: 'blue',
} as const;

export function TopBar() {
  const { state, store } = useTaxi();

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900 text-white">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xl leading-none">🚕</span>
          <div className="leading-tight">
            <h1 className="text-sm font-extrabold tracking-tight">🚕 개인적인 택시</h1>
            <p className="text-[10px] text-slate-400">
              단골 승객 ↔ 내 단골 기사 최봉기 · 1:1 프라이빗 호출 · Leaflet 지도
            </p>
          </div>
        </div>

        <div
          className="flex rounded-lg bg-slate-800 p-0.5 text-[11px] font-semibold"
          role="group"
          aria-label="화면 전환"
        >
          {VIEW_OPTIONS.map((option) => {
            const active = state.viewMode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => store.setViewMode(option.value)}
                aria-pressed={active}
                title={option.label}
                className={`rounded-md px-2.5 py-1.5 transition sm:px-3 ${
                  active ? 'bg-amber-400 text-slate-900' : 'text-slate-300 hover:text-white'
                }`}
              >
                <span className="hidden sm:inline">{option.label}</span>
                <span className="sm:hidden">{option.short}</span>
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5 text-[11px]">
          <Badge
            tone={state.online ? 'green' : 'rose'}
            className={state.online ? '' : 'animate-pulse'}
          >
            {state.online ? '● 온라인' : '● 오프라인'}
          </Badge>
          <Badge tone="violet">T-600 {METER_STATUS_LABEL[state.meter.status]}</Badge>
          <Badge tone={DRIVER_TONE[state.driver.status]}>
            기사 {DRIVER_STATUS_LABEL[state.driver.status]}
          </Badge>
          <Badge tone={state.pushEnabled ? 'amber' : 'slate'}>
            푸시 {state.pushEnabled ? 'ON' : 'OFF'}
          </Badge>
        </div>
      </div>
    </header>
  );
}
