// 웹 푸시 서비스 워커. 서버(FCM)가 보낸 알림을 띄우고, 누르면 그 화면을 연다.
// Firebase SDK를 여기서 부르지 않는다 — FCM 웹 푸시 내용(notification · data)을 직접 읽는다.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

function targetUrl(link) {
  // 서버는 '#/orders/...' 같은 예전 모양 화면 주소를 data.link로 보낸다 → '/orders/...'
  if (!link) return new URL("/", self.location.origin).href;
  return new URL(link.startsWith("#") ? link.slice(1) : link, self.location.origin).href;
}

self.addEventListener("push", (e) => {
  let p = {};
  try {
    p = e.data ? e.data.json() : {};
  } catch {
    p = { notification: { title: e.data?.text() } };
  }
  const n = p.notification ?? {};
  const d = p.data ?? {};
  const title = n.title || d.title || "레슨링크";
  e.waitUntil(
    self.registration.showNotification(title, {
      body: n.body || d.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/favicon-32.png",
      tag: d.notificationId || undefined,
      data: { url: targetUrl(d.link) },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url ?? new URL("/", self.location.origin).href;
  e.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const same = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (same) {
        await same.focus();
        return same.navigate(url);
      }
      return self.clients.openWindow(url);
    })(),
  );
});
