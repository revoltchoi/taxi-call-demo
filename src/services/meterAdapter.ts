import type { DriverStatus, MeterStatus } from '../types/taxi';

export interface MeterSnapshot {
  status: MeterStatus;
  /** 미터기에 표시되는 금액 (운행 중이 아니면 0) */
  fare: number;
  updatedAt: number;
}

/**
 * 4단계에서 실제 티머니 T-600 미터기와 붙일 때 구현체만 갈아끼우면 되도록
 * 기사 앱이 의존하는 최소 인터페이스.
 */
export interface MeterAdapter {
  readonly id: string;
  readonly label: string;
  connect(): Promise<void>;
  isConnected(): boolean;
  getSnapshot(): MeterSnapshot;
  /** 미터기 버튼(빈차/예약/주행/휴무) → 기사 상태로 반영 */
  setStatus(status: MeterStatus): Promise<MeterSnapshot>;
  /** 기사 앱 상태 → 미터기 표시로 반영 */
  syncFromDriver(driverStatus: DriverStatus): Promise<MeterSnapshot>;
  subscribe(listener: (snapshot: MeterSnapshot) => void): () => void;
  disconnect(): void;
}

/** 기사 상태 → 미터기 상태 */
export const meterStatusForDriver: Record<DriverStatus, MeterStatus> = {
  OFFLINE: 'OFF_DUTY',
  AVAILABLE: 'EMPTY',
  MATCHED: 'RESERVED',
  IN_PROGRESS: 'DRIVING',
};

/** 미터기 상태 → 기사 상태 */
export const driverStatusForMeter: Record<MeterStatus, DriverStatus> = {
  OFF_DUTY: 'OFFLINE',
  EMPTY: 'AVAILABLE',
  RESERVED: 'MATCHED',
  DRIVING: 'IN_PROGRESS',
};

export const METER_LABEL: Record<MeterStatus, string> = {
  EMPTY: '빈차',
  RESERVED: '예약',
  DRIVING: '주행',
  OFF_DUTY: '휴무',
};

/**
 * 데모용 티머니 T-600 모의 어댑터.
 * 실제 장비에서는 시리얼/블루투스 통신이 들어갈 자리이며, 여기서는 120ms 지연만 흉내냅니다.
 */
export class MockTmoneyT600Adapter implements MeterAdapter {
  readonly id = 'mock-tmoney-t600';
  readonly label = 'Mock TMoney T-600 (데모)';

  private connected = false;
  private snapshot: MeterSnapshot = { status: 'OFF_DUTY', fare: 0, updatedAt: 0 };
  private listeners = new Set<(snapshot: MeterSnapshot) => void>();

  constructor(private readonly latencyMs = 120) {}

  async connect(): Promise<void> {
    await this.delay();
    this.connected = true;
  }

  isConnected(): boolean {
    return this.connected;
  }

  getSnapshot(): MeterSnapshot {
    return this.snapshot;
  }

  async setStatus(status: MeterStatus): Promise<MeterSnapshot> {
    await this.delay();
    this.publish({
      status,
      fare: status === 'DRIVING' || status === 'RESERVED' ? this.snapshot.fare : 0,
    });
    return this.snapshot;
  }

  async syncFromDriver(driverStatus: DriverStatus): Promise<MeterSnapshot> {
    return this.setStatus(meterStatusForDriver[driverStatus]);
  }

  /** 운행 중 요금 표시 갱신 (데모) */
  async updateFare(fare: number): Promise<MeterSnapshot> {
    await this.delay();
    this.publish({ status: this.snapshot.status, fare });
    return this.snapshot;
  }

  subscribe(listener: (snapshot: MeterSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  disconnect(): void {
    this.connected = false;
    this.listeners.clear();
  }

  private publish(next: Omit<MeterSnapshot, 'updatedAt'>) {
    this.snapshot = { ...next, updatedAt: Date.now() };
    this.listeners.forEach((listener) => listener(this.snapshot));
  }

  private delay(): Promise<void> {
    if (this.latencyMs <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, this.latencyMs));
  }
}
