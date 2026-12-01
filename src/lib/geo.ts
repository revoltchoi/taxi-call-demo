import type { LatLng } from '../types/taxi';

const EARTH_RADIUS_M = 6_371_000;

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** 두 좌표 사이의 대원(직선) 거리 — Haversine (단위: m) */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 직선 거리 (km) */
export function kmBetween(a: LatLng, b: LatLng): number {
  return haversineMeters(a, b) / 1000;
}

/** 반경 이내인지 (기본 5km) */
export function isWithinRadius(a: LatLng, b: LatLng, radiusKm: number = 5): boolean {
  return kmBetween(a, b) <= radiusKm;
}

/**
 * 기준점에서 distanceKm 만큼 떨어진 좌표 (bearing 은 도(degree), 0=북쪽).
 * 데모에서 기사 위치를 5km 안/밖으로 옮길 때 사용합니다.
 */
export function offsetLocation(origin: LatLng, distanceKm: number, bearingDeg = 47): LatLng {
  const dLat = (distanceKm / 111.32) * Math.cos(toRad(bearingDeg));
  const dLng =
    (distanceKm / (111.32 * Math.cos(toRad(origin.lat)))) * Math.sin(toRad(bearingDeg));

  return {
    lat: Number((origin.lat + dLat).toFixed(6)),
    lng: Number((origin.lng + dLng).toFixed(6)),
  };
}

/** 1.24km / 850m 처럼 보기 좋게 */
export function formatKm(km: number): string {
  if (!Number.isFinite(km)) return '-';
  if (km < 1) return `${Math.round(km * 1000)}m`;
  return `${km.toFixed(km < 10 ? 1 : 0)}km`;
}

export function formatWon(won: number): string {
  return `${Math.round(won).toLocaleString('ko-KR')}원`;
}

export function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatSeconds(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${sec}초`;
}
