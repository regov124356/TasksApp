import { registerPlugin } from '@capacitor/core'
import { repo } from './firebase-config.js'
import { isNative } from './firebase.js'
import { icon } from './icons.js'
import { appVersion, apkUrl, checkUpdate } from './update.js'

const Updater = isNative ? registerPlugin('Updater') : null
const prompted = new Set()
let current = null

export async function releaseReady(latest) {
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/releases/tags/apk?t=${Date.now()}`, { cache: 'no-store' })
    return r.ok && (await r.json()).name === `Taski ${latest}`
  } catch {
    return false
  }
}

export function promptUpdate(update) {
  if (!isNative || !update || prompted.has(update.latest)) return
  prompted.add(update.latest)
  showUpdateDialog(update)
}

export function showUpdateDialog(update) {
  if (!update) return
  if (!isNative) return location.reload()
  if (current) return
  const scrim = document.createElement('div')
  scrim.className = 'scrim'
  scrim.innerHTML = `<div class="dialog" role="dialog">
    <span class="dic">${icon('update')}</span>
    <h2>Nowa wersja ${update.latest}</h2>
    <p class="dsub"></p>
    <div class="progress" hidden><span></span></div>
    <div class="dactions"><button class="btn text" id="u-later">Później</button><button class="btn" id="u-go"></button></div>
  </div>`
  document.body.append(scrim)
  const sub = scrim.querySelector('.dsub')
  const bar = scrim.querySelector('.progress')
  const later = scrim.querySelector('#u-later')
  const go = scrim.querySelector('#u-go')
  let busy = false
  let ready = false
  const subs = []
  const done = 'Pobrano. Jeśli Android poprosi, zezwól tej aplikacji na instalowanie aplikacji, potem wróć tutaj.'
  const set = (text, { label = 'Aktualizuj', error = false, percent = null, wait = false } = {}) => {
    busy = wait
    sub.textContent = text
    sub.style.color = error ? 'var(--error)' : ''
    bar.hidden = percent === null
    if (percent !== null) bar.firstElementChild.style.width = `${percent}%`
    go.textContent = label
    go.disabled = wait
    later.hidden = wait
  }
  const close = () => {
    subs.forEach(h => h.remove())
    scrim.remove()
    current = null
  }
  current = close
  scrim.close = () => { if (!busy) close() }
  scrim.onclick = e => { if (e.target === scrim) scrim.close() }
  later.onclick = close
  set(`Masz wersję ${appVersion}`)
  Updater.addListener('progress', ({ percent }) => { if (busy) set(`Pobieranie… ${percent}%`, { percent, wait: true }) }).then(h => subs.push(h))
  go.onclick = async () => {
    if (ready) {
      try { await Updater.install() } catch (e) { set(e.message || 'Błąd instalacji', { label: 'Zainstaluj', error: true }) }
      return
    }
    set('Sprawdzam wersję…', { wait: true })
    if (!(await releaseReady(update.latest))) {
      set('Nowa wersja jeszcze się buduje. Spróbuj za kilka minut', { label: 'Spróbuj ponownie', error: true })
      return
    }
    set('Pobieranie… 0%', { percent: 0, wait: true })
    try {
      await Updater.download({ url: update.url || apkUrl })
      ready = true
      set(done, { label: 'Zainstaluj' })
    } catch (e) {
      set(e.message || 'Błąd pobierania', { label: 'Spróbuj ponownie', error: true })
    }
  }
}

export function initUpdater() {
  if (!isNative) return
  Updater.addListener('open', async () => {
    const update = await checkUpdate()
    if (update) showUpdateDialog(update)
  })
}
