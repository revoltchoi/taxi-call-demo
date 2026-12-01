import { describe, expect, it } from 'vitest';
import { estimateFare, estimatePickupMinutes, FARE_RULES } from './fare';
import { offsetLocation } from './geo';
import { DEFAULT_PASSENGER_LOCATION } from '../data/places';

const origin = DEFAULT_PASSENGER_LOCATION.location;

describe('요금 계산', () => {
  it('같은 지점이면 기본요금만 청구한다', () => {
    const fare = estimateFare(origin, origin);
    expect(fare.straightKm).toBe(0);
    expect(fare.roadKm).toBe(0);
    expect(fare.distanceFare).toBe(0);
    expect(fare.totalFare).toBe(FARE_RULES.baseFare);
    expect(fare.durationMin).toBe(FARE_RULES.minDurationMin);
  });

  it('기본거리(1.6km) 이내는 거리요금이 붙지 않는다', () => {
    const near = offsetLocation(origin, 0.5, 0);
    const fare = estimateFare(origin, near);
    expect(fare.roadKm).toBeLessThan(FARE_RULES.baseKm);
    expect(fare.distanceFare).toBe(0);
    expect(fare.totalFare).toBe(4_800);
  });

  it('도로 거리는 직선거리 × 1.35 로 추정한다', () => {
    const point = offsetLocation(origin, 4, 0);
    const fare = estimateFare(origin, point);
    expect(fare.roadKm).toBeCloseTo(fare.straightKm * FARE_RULES.roadFactor, 1);
  });

  it('거리요금은 131m당 100원 단위로 올림된다', () => {
    const point = offsetLocation(origin, 5, 0);
    const fare = estimateFare(origin, point);
    expect(fare.distanceFare % 100).toBe(0);
    const chargeable = fare.roadKm - FARE_RULES.baseKm;
    expect(fare.distanceFare).toBe(Math.ceil(chargeable / FARE_RULES.unitKm) * 100);
    expect(fare.totalFare).toBe(fare.baseFare + fare.distanceFare);
  });

  it('도로 거리가 길수록 요금이 커진다', () => {
    const shortFare = estimateFare(origin, offsetLocation(origin, 2, 30)).totalFare;
    const longFare = estimateFare(origin, offsetLocation(origin, 12, 30)).totalFare;
    expect(longFare).toBeGreaterThan(shortFare);
  });

  it('소요 시간은 최소 3분', () => {
    expect(estimateFare(origin, offsetLocation(origin, 0.2, 0)).durationMin).toBeGreaterThanOrEqual(3);
  });
});

describe('픽업 예상 시간', () => {
  it('거리가 멀수록 오래 걸리고 최소 2분', () => {
    expect(estimatePickupMinutes(0)).toBe(2);
    expect(estimatePickupMinutes(3)).toBeGreaterThanOrEqual(2);
    expect(estimatePickupMinutes(10)).toBeGreaterThan(estimatePickupMinutes(3));
  });
});
