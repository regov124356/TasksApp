import { repo } from './firebase-config.js'
import { isNative } from './firebase.js'

export const appVersion = Number(__APP_VERSION__)
export const apkUrl = `https://github.com/${repo}/releases/download/apk/taski.apk`

export async function checkUpdate() {
  try {
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/main/version.txt?t=${Date.now()}`, { cache: 'no-store' })
    const latest = Number((await r.text()).trim())
    if (latest > appVersion) return { latest, url: isNative ? apkUrl : null }
  } catch {}
  return null
}
