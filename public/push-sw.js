self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))

self.addEventListener('push', e => {
  let p = {}
  try { p = e.data ? e.data.json() : {} } catch {}
  const n = p.notification || {}
  const taskId = (p.data && p.data.taskId) || ''
  e.waitUntil(self.registration.showNotification(n.title || 'Taski', {
    body: n.body || '',
    tag: taskId ? `task-${taskId}` : undefined,
    data: { taskId }
  }))
})

self.addEventListener('notificationclick', e => {
  e.notification.close()
  const taskId = e.notification.data && e.notification.data.taskId
  const url = new URL(taskId ? `./?task=${taskId}` : './', self.registration.scope).href
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (list.length) {
      const c = list[0]
      await c.focus()
      if (taskId) c.postMessage({ taskId })
      return
    }
    await self.clients.openWindow(url)
  })())
})
