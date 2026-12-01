import { describe, expect, it, vi } from 'vitest';
import {
  MockTmoneyT600Adapter,
  driverStatusForMeter,
  meterStatusForDriver,
} from './meterAdapter';

describe('미터기 상태 매핑', () => {
  it('기사 상태 → 미터기 상태', () => {
    expect(meterStatusForDriver.OFFLINE).toBe('OFF_DUTY');
    expect(meterStatusForDriver.AVAILABLE).toBe('EMPTY');
    expect(meterStatusForDriver.MATCHED).toBe('RESERVED');
    expect(meterStatusForDriver.IN_PROGRESS).toBe('DRIVING');
  });

  it('미터기 상태 → 기사 상태', () => {
    expect(driverStatusForMeter.OFF_DUTY).toBe('OFFLINE');
    expect(driverStatusForMeter.EMPTY).toBe('AVAILABLE');
    expect(driverStatusForMeter.RESERVED).toBe('MATCHED');
    expect(driverStatusForMeter.DRIVING).toBe('IN_PROGRESS');
  });
});

describe('MockTmoneyT600Adapter', () => {
  it('connect / 상태 변경 / 기사 상태 동기화', async () => {
    const adapter = new MockTmoneyT600Adapter(0);
    expect(adapter.isConnected()).toBe(false);
    await adapter.connect();
    expect(adapter.isConnected()).toBe(true);

    const reserved = await adapter.setStatus('RESERVED');
    expect(reserved.status).toBe('RESERVED');

    const driving = await adapter.syncFromDriver('IN_PROGRESS');
    expect(driving.status).toBe('DRIVING');

    const empty = await adapter.syncFromDriver('AVAILABLE');
    expect(empty.status).toBe('EMPTY');
    expect(empty.fare).toBe(0);
  });

  it('구독자에게 상태 변화를 알린다', async () => {
    const adapter = new MockTmoneyT600Adapter(0);
    const listener = vi.fn();
    const unsubscribe = adapter.subscribe(listener);

    await adapter.setStatus('DRIVING');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].status).toBe('DRIVING');

    unsubscribe();
    await adapter.setStatus('EMPTY');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('disconnect 후에는 연결 상태가 false', () => {
    const adapter = new MockTmoneyT600Adapter(0);
    adapter.disconnect();
    expect(adapter.isConnected()).toBe(false);
  });
});
