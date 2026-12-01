import { useTaxi } from '../hooks/useTaxi';
import { Badge, Card } from './ui';

export function MatchDelayModal() {
  const { state, store } = useTaxi();
  if (!state.showMatchDelay) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 backdrop-blur-sm sm:items-center">
      <div className="animate-slideUp w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 text-lg">
            ⏱️
          </span>
          <div>
            <p className="text-sm font-bold text-slate-900">매칭이 지연되고 있습니다</p>
            <p className="text-[11px] text-slate-500">30초 동안 수락한 기사가 없습니다.</p>
          </div>
          <Badge tone="amber" className="ml-auto">
            30초 초과
          </Badge>
        </div>

        {state.trip && (
          <Card className="mt-3 bg-slate-50">
            <p className="text-[10px] text-slate-400">요청</p>
            <p className="text-sm font-semibold text-slate-800">
              {state.trip.origin.name} → {state.trip.destination.name}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              데모 패널에서 기사 거리를 5km 이내로 조절하면 매칭을 이어갈 수 있습니다.
            </p>
          </Card>
        )}

        <div className="mt-4 grid grid-cols-2 gap-1.5">
          <button type="button" className="btn-ghost py-3" onClick={() => store.cancelTrip()}>
            취소
          </button>
          <button type="button" className="btn-primary py-3" onClick={() => store.retryRequest()}>
            재호출
          </button>
        </div>
      </div>
    </div>
  );
}
