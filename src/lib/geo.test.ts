import { describe, expect, it } from 'vitest';
import { haversineMeters, isWithinRadius, kmBetween, offsetLocation } from './geo';
import { DEFAULT_PASSENGER_LOCATION } from '../data/places';

const GANGNAM = { lat: 37.4979, lng: 127.0276 };

describe('haversine', () => {
  it('같은 지점은 0m', () => {
    expect(haversineMeters(GANGNAM, GANGNAM)).toBe(0);
  });

  it('위례 스타필드 → 강남역 직선거리는 약 11~12km', () => {
    const km = kmBetween(DEFAULT_PASSENGER_LOCATION.location, GANGNAM);
    expect(km).toBeGreaterThan(11);
    expect(km).toBeLessThan(12);
  });

  it('대칭성 (A→B == B→A)', () => {
    const a = haversineMeters(GANGNAM, DEFAULT_PASSENGER_LOCATION.location);
    const b = haversineMeters(DEFAULT_PASSENGER_LOCATION.location, GANGNAM);
    expect(Math.abs(a - b)).toBeLessThan(0.001);
  });
});

describe('5km 반경 판정', () => {
  const origin = DEFAULT_PASSENGER_LOCATION.location;

  it('4.9km 지점은 반경 이내', () => {
    const point = offsetLocation(origin, 4.9, 47);
    expect(kmBetween(origin, point)).toBeLessThan(5);
    expect(isWithinRadius(origin, point, 5)).toBe(true);
  });

  it('5.5km 지점은 반경 밖', () => {
    const point = offsetLocation(origin, 5.5, 210);
    expect(kmBetween(origin, point)).toBeGreaterThan(5);
    expect(isWithinRadius(origin, point, 5)).toBe(false);
  });

  it('offsetLocation 은 지정한 거리만큼 떨어진 좌표를 만든다', () => {
    const point = offsetLocation(origin, 3, 90);
    expect(kmBetween(origin, point)).toBeCloseTo(3, 1);
  });
});
