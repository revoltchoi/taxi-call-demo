import { useCallback, useEffect, useRef, useState } from 'react';
import type { LatLng } from '../types/taxi';

/**
 * 브라우저 Geolocation API 래퍼.
 *  - 승객 화면 진입 시 자동으로 한 번 위치를 잡습니다.
 *  - 권한 거부 · 미지원 · 시간 초과 · 비보안 컨텍스트(file://) 에서는 상태만 남기고
 *    화면에서는 위례동 기본값으로 폴백합니다.
 */

export type GeoStatus =
  | 'idle'
  | 'locating'
  | 'granted'
  | 'denied'
  | 'unsupported'
  | 'insecure'
  | 'timeout'
  | 'error';

export interface GeoState {
  status: GeoStatus;
  coords: LatLng | null;
  accuracyM: number | null;
  /** 마지막으로 위치를 잡은 시각 */
  at: number | null;
  /** 화면에 그대로 보여 줄 안내 문구 */
  message: string;
}

export interface UseGeolocationResult extends GeoState {
  /** Geolocation API 사용 가능 여부 */
  supported: boolean;
  /** 현재 위치 다시 조회 */
  locate: (opts?: { silent?: boolean }) => void;
  isLocating: boolean;
}

const INITIAL: GeoState = {
  status: 'idle',
  coords: null,
  accuracyM: null,
  at: null,
  message: '아직 위치를 확인하지 않았습니다',
};

function isSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.geolocation);
}

/** HTTPS · localhost · file:// 에서만 위치 API 를 쓸 수 있습니다. */
function isSecureContext(): boolean {
  if (typeof window === 'undefined') return true;
  if (typeof window.isSecureContext === 'boolean') return window.isSecureContext;
  return true;
}

export function useGeolocation(options: { auto?: boolean } = {}): UseGeolocationResult {
  const [state, setState] = useState<GeoState>(INITIAL);
  const supported = isSupported();
  const autoRan = useRef(false);
  const watchRef = useRef<number | null>(null);

  const clearWatch = useCallback(() => {
    if (watchRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
  }, []);

  const locate = useCallback(
    (opts: { silent?: boolean } = {}) => {
      if (!isSupported()) {
        setState({
          status: 'unsupported',
          coords: null,
          accuracyM: null,
          at: null,
          message: '이 브라우저에서는 위치 기능을 쓸 수 없습니다',
        });
        return;
      }
      if (!isSecureContext()) {
        setState({
          status: 'insecure',
          coords: null,
          accuracyM: null,
          at: null,
          message: 'HTTPS 주소에서만 현재 위치를 잡을 수 있습니다',
        });
        return;
      }

      clearWatch();
      setState((prev) => ({
        ...prev,
        status: 'locating',
        message: opts.silent && prev.coords ? '위치를 다시 확인하고 있습니다' : '현재 위치를 확인하고 있습니다',
      }));

      // 한 번의 측위로 끝내고, 8초 동안 더 정확한 값이 오면 갱신합니다.
      let best: { coords: GeolocationCoordinates; at: number } | null = null;
      let settled = false;
      const finish = (next?: GeoState) => {
        if (settled) return;
        settled = true;
        clearWatch();
        if (next) setState(next);
      };

      const accept = (position: GeolocationPosition) => {
        const at = position.timestamp || Date.now();
        if (!best || position.coords.accuracy <= best.coords.accuracy) {
          best = { coords: position.coords, at };
          setState({
            status: 'granted',
            coords: { lat: position.coords.latitude, lng: position.coords.longitude },
            accuracyM: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
            at,
            message: 'GPS 위치를 확인했습니다',
          });
        }
        if (position.coords.accuracy <= 60) finish();
      };

      const onError = (error: GeolocationPositionError) => {
        if (best) return; // 이미 잡은 좌표가 있으면 무시
        const base = { coords: null, accuracyM: null, at: null };
        if (error.code === error.PERMISSION_DENIED) {
          finish({
            ...base,
            status: 'denied',
            message: '위치 권한이 거부되어 위례동 기본 위치로 표시합니다',
          });
        } else if (error.code === error.TIMEOUT) {
          finish({ ...base, status: 'timeout', message: '위치 확인 시간이 초과되어 기본 위치를 사용합니다' });
        } else {
          finish({ ...base, status: 'error', message: '위치를 가져오지 못해 기본 위치를 사용합니다' });
        }
      };

      try {
        navigator.geolocation.getCurrentPosition(accept, onError, {
          enableHighAccuracy: true,
          timeout: 10_000,
          maximumAge: 20_000,
        });
        watchRef.current = navigator.geolocation.watchPosition(accept, onError, {
          enableHighAccuracy: true,
          timeout: 10_000,
          maximumAge: 5_000,
        });
        window.setTimeout(() => {
          if (best) {
            finish();
            return;
          }
          finish({
            coords: null,
            accuracyM: null,
            at: null,
            status: 'timeout',
            message: '위치 확인 시간이 초과되어 기본 위치를 사용합니다',
          });
        }, 8_000);
      } catch {
        finish({ ...INITIAL, status: 'error', message: '위치 기능을 시작하지 못했습니다' });
      }
    },
    [clearWatch],
  );

  useEffect(() => {
    if (options.auto === false || autoRan.current) return;
    autoRan.current = true;
    locate({ silent: true });
    return () => clearWatch();
  }, [clearWatch, locate, options.auto]);

  useEffect(() => clearWatch, [clearWatch]);

  return { ...state, supported, locate, isLocating: state.status === 'locating' };
}
