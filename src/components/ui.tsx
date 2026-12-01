import type { ReactNode } from 'react';
import type { DriverStatus, MeterStatus, TripStatus } from '../types/taxi';

export const DRIVER_STATUS_LABEL: Record<DriverStatus, string> = {
  OFFLINE: '휴식 중',
  AVAILABLE: '콜 대기',
  MATCHED: '배차됨',
  IN_PROGRESS: '운행 중',
};

export const TRIP_STATUS_LABEL: Record<TripStatus, string> = {
  IDLE: '대기',
  REQUESTING: '호출 중',
  MATCHED: '배차 완료',
  IN_PROGRESS: '운행 중',
  COMPLETED: '운행 완료',
  CANCELED: '취소됨',
};

export const METER_STATUS_LABEL: Record<MeterStatus, string> = {
  EMPTY: '빈차',
  RESERVED: '예약',
  DRIVING: '주행',
  OFF_DUTY: '휴무',
};

type Tone = 'slate' | 'amber' | 'green' | 'blue' | 'rose' | 'violet';

const TONE_CLASS: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200',
  amber: 'bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-200',
  green: 'bg-emerald-100 text-emerald-700 ring-1 ring-inset ring-emerald-200',
  blue: 'bg-sky-100 text-sky-700 ring-1 ring-inset ring-sky-200',
  rose: 'bg-rose-100 text-rose-700 ring-1 ring-inset ring-rose-200',
  violet: 'bg-violet-100 text-violet-700 ring-1 ring-inset ring-violet-200',
};

export function Badge({
  children,
  tone = 'slate',
  className = '',
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return <span className={`badge ${TONE_CLASS[tone]} ${className}`}>{children}</span>;
}

export function Card({
  title,
  step,
  right,
  children,
  className = '',
}: {
  title?: string;
  step?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || right) && (
        <header className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {step && (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                {step}
              </span>
            )}
            {title && <h2 className="text-sm font-bold text-slate-800">{title}</h2>}
          </div>
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

export function KeyValue({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: ReactNode;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={strong ? 'text-sm font-bold text-slate-900' : 'text-sm text-slate-700'}>
        {value}
      </dd>
    </div>
  );
}

const STEP_INDEX: Record<TripStatus, number> = {
  IDLE: -1,
  REQUESTING: 0,
  MATCHED: 1,
  IN_PROGRESS: 2,
  COMPLETED: 3,
  CANCELED: -1,
};

export function StepBar({ phase }: { phase: TripStatus }) {
  const steps = ['호출', '배차', '탑승', '하차'];
  const current = STEP_INDEX[phase];

  return (
    <div className="flex items-center gap-1">
      {steps.map((label, index) => {
        const done = current >= index;
        const active = current === index;
        return (
          <div key={label} className="flex flex-1 items-center gap-1">
            <div className="flex flex-1 flex-col items-center gap-1">
              <div
                className={`h-1.5 w-full rounded-full transition ${
                  done ? 'bg-amber-400' : 'bg-slate-200'
                } ${active ? 'animate-pulse' : ''}`}
              />
              <span
                className={`text-[10px] font-semibold ${
                  active ? 'text-slate-900' : done ? 'text-amber-600' : 'text-slate-400'
                }`}
              >
                {label}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900 ${className}`}
      aria-hidden
    />
  );
}

export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-center justify-between gap-3 ${disabled ? 'opacity-50' : ''}`}>
      <span>
        <span className="block text-sm font-medium text-slate-700">{label}</span>
        {hint && <span className="block text-[11px] text-slate-400">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${
          checked ? 'bg-amber-400' : 'bg-slate-300'
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
            checked ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </button>
    </label>
  );
}
