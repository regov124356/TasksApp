import { FirebaseMessaging } from '@capacitor-firebase/messaging'
import { doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore'
import { db, isNative } from './firebase.js'
import { vapidKey } from './firebase-config.js'

let current = null

const tokenRef = token => doc(db, 'tokens', token.replace(/\//g, '_'))

async function available() {
  if (isNative) return true
  if (!vapidKey || !('serviceWorker' in navigator)) return false
  try {
    return (await FirebaseMessaging.isSupported()).isSupported
  } catch {
    return false
  }
}

async function register(user) {
  const opts = isNative ? {} : {
    vapidKey,
    serviceWorkerRegistration: await navigator.serviceWorker.register('push-sw.js').then(() => navigator.serviceWorker.ready)
  }
  const { token } = await FirebaseMessaging.getToken(opts)
  if (!token) return
  current = token
  await setDoc(tokenRef(token), {
    token,
    uid: user.uid,
    email: user.email.toLowerCase(),
    platform: isNative ? 'android' : 'web',
    updatedAt: serverTimestamp()
  })
}

export async function initPush(user, ask = false) {
  try {
    if (!(await available())) return 'unsupported'
    let { receive } = await FirebaseMessaging.checkPermissions()
    if (receive !== 'granted' && receive !== 'denied' && ask) ({ receive } = await FirebaseMessaging.requestPermissions())
    if (receive !== 'granted') return receive === 'denied' ? 'denied' : 'prompt'
    await register(user)
    return 'granted'
  } catch {
    return 'error'
  }
}

export async function stopPush() {
  if (!current) return
  try { await deleteDoc(tokenRef(current)) } catch {}
  current = null
}

export function onPushOpen(cb) {
  const id = new URLSearchParams(location.search).get('task')
  if (id) {
    history.replaceState(null, '', location.pathname + location.hash)
    cb(id)
  }
  if (isNative) {
    FirebaseMessaging.addListener('notificationActionPerformed', e => {
      const taskId = e.notification?.data?.taskId
      if (taskId) cb(taskId)
    })
  } else if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', e => { if (e.data?.taskId) cb(e.data.taskId) })
  }
}

export function onPushReceived(cb) {
  if (isNative) FirebaseMessaging.addListener('notificationReceived', e => cb(e.notification || {}))
}
