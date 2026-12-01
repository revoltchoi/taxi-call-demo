export type PushPermission = 'default' | 'granted' | 'denied' | 'unsupported';

export function hasNotificationApi(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getPushPermission(): PushPermission {
  if (!hasNotificationApi()) return 'unsupported';
  return Notification.permission as PushPermission;
}

/** 브라우저 알림 권한 요청 (사용자가 켤 때만 호출) */
export async function requestPushPermission(): Promise<PushPermission> {
  if (!hasNotificationApi()) return 'unsupported';
  try {
    const permission = await Notification.requestPermission();
    return permission as PushPermission;
  } catch {
    return 'denied';
  }
}

/** 시스템 알림 발송 (권한이 없거나 file:// 등에서 실패하면 조용히 넘어감) */
export function sendBrowserNotification(title: string, body: string): boolean {
  if (!hasNotificationApi()) return false;
  try {
    if (Notification.permission !== 'granted') return false;
    new Notification(title, { body, tag: 'taxi-call-demo' });
    return true;
  } catch {
    return false;
  }
}
