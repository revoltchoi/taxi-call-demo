import type { FareEstimate, LatLng } from '../types/taxi';
import { kmBetween } from './geo';

/**
 * 데모용 서울 개인택시 요금 규칙 (4단계에서 실제 요금 규정으로 교체).
 *  - 기본요금 4,800원 / 1.6km 포함
 *  - 초과 131m 마다 100원
 *  - 도로 거리 = 직선거리 × 1.35 (도로 굴곡 계수)
 *  - 평균 속도 27km/h, 최소 3분
 *  - 심야·시계외 할증은 적용하지 않음
 */
export const FARE_RULES = {
  baseFare: 4_800,
  baseKm: 1.6,
  unitFare: 100,
  unitKm: 0.131,
  roadFactor: 1.35,
  averageSpeedKmh: 27,
  minDurationMin: 3,
} as const;

export function estimateFare(origin: LatLng, destination: LatLng): FareEstimate {
  const straightKm = kmBetween(origin, destination);
  const roadKm = Number((straightKm * FARE_RULES.roadFactor).toFixed(2));

  const chargeableKm = Math.max(0, roadKm - FARE_RULES.baseKm);
  const distanceFare = Math.ceil(chargeableKm / FARE_RULES.unitKm) * FARE_RULES.unitFare;

  const durationMin = Math.max(
    FARE_RULES.minDurationMin,
    Math.round((roadKm / FARE_RULES.averageSpeedKmh) * 60),
  );

  return {
    straightKm: Number(straightKm.toFixed(2)),
    roadKm,
    durationMin,
    baseFare: FARE_RULES.baseFare,
    distanceFare,
    totalFare: FARE_RULES.baseFare + distanceFare,
  };
}

/** 기사 위치에서 승객까지 도착 예상 시간(분) */
export function estimatePickupMinutes(driverKm: number): number {
  const minutes = (driverKm / 25) * 60;
  return Math.max(2, Math.round(minutes));
}
