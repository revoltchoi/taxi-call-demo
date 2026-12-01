# 🚕 개인적인 택시 — 실시간 호출·배차 웹 데모

**가제: 「개인적인 택시」 (기사용 / 승객용)**

봉기 님이 설계한 **실시간 택시 호출 및 배차 플랫폼 1~3단계**(호출 · 배차 · 운행)를 브라우저에서
그대로 시험할 수 있게 만든 웹 데모입니다. 승객 화면과 기사 화면을 한 화면에 나란히 띄워 두고,
호출 → 수락 → 탑승 → 하차 흐름과 예외 상황(30초 매칭 지연, 15초 응답 초과, 중복 수락, 배차 후
취소, 네트워크 끊김)을 바로 확인할 수 있습니다.

- **스택**: Vite + React + TypeScript + Tailwind CSS
- **상태 동기화**: 인메모리 스토어(Mock WebSocket 역할) + `BroadcastChannel` (탭/창 사이 실시간 동기화)
- **미터기 연동 대비**: `MeterAdapter` 인터페이스 + `MockTmoneyT600Adapter` (4단계 티머니 T-600 실물 연동 시 구현체만 교체)

## 바로 실행

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # Vitest 단위 테스트 (43개)
npm run build        # 배포용 dist/
npm run build:single # dist-single/index.html → ../../downloads/taxi-call-demo.html
```

## 화면 구성

| 영역 | 내용 |
| --- | --- |
| 상단 바 | `양쪽 동시 보기 / 승객 화면만 / 기사 화면만` 즉시 전환, 온라인·미터기·기사 상태·푸시 배지 |
| 승객 | 현재 위치(프리셋) · 도착지(프리셋 + 직접 입력) · 직선/도로 거리 · 소요 시간 · 예상 요금 · 호출/취소 · 배차 차량 정보 · 영수증 |
| 기사 | 휴식↔콜 대기 토글 · 15초 호출 카드(수락/거절) · 승객 탑승 완료 · 하차 완료 · 다시 콜 대기 · 오늘 실적 |
| 데모 컨트롤 | 기사 거리 슬라이더(5km 반경 판정) · 다른 기사 먼저 수락 · 네트워크 끊김 · 푸시 알림 · T-600 미터 버튼 · 초기화 |

## 동작 규칙

- 기사가 **빈차(`AVAILABLE`)** 이고 승객과 **직선거리 5km 이내**일 때만 호출 카드가 생성됩니다.
- 호출 후 **15초** 안에 수락하지 않으면 호출 카드가 닫히고, **30초** 동안 수락이 없으면 매칭 지연
  모달(`재호출` / `취소`)이 뜹니다.
- 배차 후 승객이 취소하면 기사 화면에 `승객에 의해 호출이 취소되었습니다` 알림이 뜨고 `AVAILABLE` 로 복귀합니다.
- 하차 완료 시 오늘 운행 건수·예상 수익이 누적되고 미터기는 `빈차` 로 돌아갑니다.
- 오프라인 시뮬레이션 중에는 마지막 확정 상태를 유지하고, 복구하면 최신 상태로 자동 동기화됩니다.
- 요금 규칙(데모): 기본 4,800원 / 1.6km 포함, 이후 131m당 100원, 도로 거리 = 직선거리 × 1.35, 평균 27km/h.

## 구조

```
src/
  types/taxi.ts             도메인 타입 (User, Trip, DriverStatus, TripStatus, MeterStatus …)
  data/places.ts            위치 프리셋(위례 스타필드시티·강남·잠실·판교·하남 등), 기사 프로필
  lib/geo.ts                Haversine 직선거리, 5km 반경 판정, 좌표 오프셋
  lib/fare.ts               예상 요금·픽업 시간 계산
  services/meterAdapter.ts  MeterAdapter 인터페이스 + MockTmoneyT600Adapter
  services/notifications.ts 브라우저 알림(Notification API) 권한·발송
  store/taxiStore.ts        상태 스토어 + 상태 전이 + BroadcastChannel 동기화
  components/               TopBar, PassengerView, DriverView, DemoPanel, 모달·토스트·푸시 배너
```

## 배포 (GitHub Pages)

`.github/workflows/deploy-pages.yml` 이 `main` 브랜치 푸시마다 테스트 → 빌드 → Pages 배포를 수행합니다.

- 주소: <https://revoltchoi.github.io/taxi-call-demo/>
- Vite `base` 는 `./` 이라 하위 경로 배포에서도 자산 경로가 깨지지 않습니다.
- 저장소 Settings → Pages → Source 가 **GitHub Actions** 여야 합니다.

## 테스트

```bash
npm test
```

- 상태 전이(IDLE → REQUESTING → MATCHED → IN_PROGRESS → COMPLETED), 거절·취소·타임아웃·중복 수락
- Haversine 직선거리와 5km 반경 경계 판정
- 요금 계산(기본요금·거리요금·도로거리 계수)
- 미터기 어댑터 상태 매핑 및 기사 상태 동기화
- 네트워크 끊김 시 타이머 정지·복구 시 이어짐

## 참고

이 저장소는 **데모/파일럿**입니다. 실제 배차에는 서버(WebSocket), 인증, 위치정보 동의, 결제 연동이
필요하며, 4단계에서 티머니 T-600 실물 미터기 어댑터를 붙일 수 있도록 인터페이스를 분리해 두었습니다.
