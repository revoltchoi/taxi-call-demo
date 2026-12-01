import { useEffect, useState, useSyncExternalStore } from 'react';
import { taxiStore } from '../store/taxiStore';

export function useTaxi() {
  const state = useSyncExternalStore(taxiStore.subscribe, taxiStore.getState, taxiStore.getState);
  return { state, store: taxiStore };
}

/** 카운트다운 표시용 시계 (250ms 마다 갱신) */
export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);

  return now;
}
