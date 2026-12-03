import { repo } from './firebase-config.js'
import { isNative } from './firebase.js'

export const appVersion = __APP_VERSION__

export function versionCode(name) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(name || '').trim())
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : 0
}

export async function checkUpdate() {
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { cache: 'no-store' })
    if (!r.ok) return null
    const release = await r.json()
    const latest = release.tag_name.replace(/^v/, '')
    if (versionCode(latest) <= versionCode(appVersion)) return null
    const apk = (release.assets || []).find(a => a.name.endsWith('.apk'))
    return { latest, notes: (release.body || '').trim(), url: isNative && apk ? apk.browser_download_url : null }
  } catch {
    return null
  }
}
