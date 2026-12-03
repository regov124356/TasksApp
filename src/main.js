import '@fontsource-variable/manrope'
import './style.css'
import { App } from '@capacitor/app'
import { isNative, login, logout, onUser } from './firebase.js'
import {
  ensureMember, watchUsers, watchTasks, watchMembers, addMember, removeMember,
  createTask, updateTask, setDone, deleteTask, addPhotos, watchPhotos, deletePhoto
} from './data.js'
import { compressAll } from './photos.js'
import { checkUpdate, appVersion } from './update.js'
import { icon, googleLogo } from './icons.js'

const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const root = $('#app')
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const PALETTE = ['#5B6CFF', '#FF8A5B', '#2EC4A0', '#E85D9A', '#F5B83D', '#4CB8F5', '#A77BFF']
const UNKNOWN = { email: '', name: 'Nieprzypisane', first: '?', photo: '', color: '#8A93A6' }

const state = {
  me: null, users: [], tasks: [], members: [], tab: 'mine', update: null,
  subs: [], showExpired: false, justDone: null, migrated: new Set(), onMembers: null
}

const pad = n => String(n).padStart(2, '0')
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const today = () => iso(new Date())
const addDays = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return iso(d) }
const cap = s => s.charAt(0).toUpperCase() + s.slice(1)

function plDay(s) {
  const t = today()
  if (s === t) return 'dziś'
  if (s === addDays(t, 1)) return 'jutro'
  if (s === addDays(t, 2)) return 'pojutrze'
  if (s === addDays(t, -1)) return 'wczoraj'
  return new Date(s + 'T12:00').toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' })
}

function rangeLabel(t) {
  if (t.from === t.to) return cap(plDay(t.from))
  if (status(t) === 'active') return `Do ${plDay(t.to)}`
  return `${cap(plDay(t.from))} – ${plDay(t.to)}`
}

const myEmail = () => (state.me?.email || '').toLowerCase()

function people() {
  return state.members.map((email, i) => {
    const e = email.toLowerCase()
    const u = state.users.find(x => (x.email || '').toLowerCase() === e)
    const name = u?.name || cap(e.split('@')[0])
    return { email: e, name, first: name.split(' ')[0], photo: u?.photo || '', uid: u?.id || null, color: PALETTE[i % PALETTE.length] }
  })
}

const personByEmail = email => people().find(p => p.email === email) || { ...UNKNOWN, name: email ? email.split('@')[0] : UNKNOWN.name, email }

function taskEmail(t) {
  if (t.assigneeEmail) return t.assigneeEmail
  const u = state.users.find(x => x.id === t.assignee)
  return (u?.email || '').toLowerCase()
}

const isMine = t => taskEmail(t) === myEmail()
const canCheck = t => isMine(t) || t.createdBy === state.me.uid

function status(t) {
  if (t.done) return 'done'
  const d = today()
  if (d < t.from) return 'upcoming'
  if (d > t.to) return 'expired'
  return 'active'
}
const statusLabel = { active: 'Do zrobienia', upcoming: 'Zaplanowane', expired: 'Po terminie', done: 'Zrobione' }

function initials(name) {
  const parts = String(name).trim().split(/\s+/)
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase()
}

function avatar(p, size = 32) {
  const img = p.photo ? `<img src="${esc(p.photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''
  return `<span class="av" style="--c:${p.color};--s:${size}px" title="${esc(p.name)}">${esc(initials(p.name))}${img}</span>`
}

function toast(text) {
  $('.toast')?.remove()
  const t = document.createElement('div')
  t.className = 'toast'
  t.textContent = text
  document.body.append(t)
  setTimeout(() => t.remove(), 2200)
}

function bucket(t) {
  const st = status(t)
  if (st === 'done') return t.from <= today() && t.to >= today() ? 'today' : null
  if (st === 'active') return 'today'
  if (st === 'expired') return 'expired'
  return t.from === addDays(today(), 1) ? 'tomorrow' : 'later'
}

function sections() {
  const { tasks, tab } = state
  if (tab === 'done') {
    const done = tasks.filter(t => t.done)
      .sort((a, b) => (b.doneAt?.seconds || 0) - (a.doneAt?.seconds || 0)).slice(0, 50)
    return done.length ? [{ key: 'done', label: 'Ostatnio zrobione', items: done }] : []
  }
  const scope = tasks.filter(t => tab === 'all' || isMine(t))
  const groups = { today: [], tomorrow: [], later: [], expired: [] }
  scope.forEach(t => { const b = bucket(t); if (b) groups[b].push(t) })
  const sort = list => list.sort((a, b) => (a.done - b.done) || a.to.localeCompare(b.to) || (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0))
  return [
    { key: 'today', label: 'Dziś', items: sort(groups.today) },
    { key: 'tomorrow', label: 'Jutro', items: sort(groups.tomorrow) },
    { key: 'later', label: 'Później', items: sort(groups.later) },
    { key: 'expired', label: 'Po terminie', items: sort(groups.expired) }
  ].filter(s => s.items.length)
}

function progress() {
  const d = today()
  const scope = state.tasks.filter(t => (state.tab === 'all' || isMine(t)) && t.from <= d && t.to >= d)
  const done = scope.filter(t => t.done).length
  const total = scope.length
  let bar
  if (!total) bar = '<div class="bar empty"></div>'
  else if (total <= 12) {
    const sorted = [...scope].sort((a, b) => b.done - a.done)
    bar = `<div class="bar">${sorted.map(t => `<span class="seg-p${t.done ? ' on' : ''}" style="--c:${personByEmail(taskEmail(t)).color}"></span>`).join('')}</div>`
  } else bar = `<div class="bar"><span class="fill" style="width:${Math.round(done / total * 100)}%"></span></div>`
  const who = state.tab === 'all' ? 'wszystkich' : 'Twoich'
  const text = !total ? 'Na dziś nic. Dodaj task przyciskiem plus.'
    : done === total ? `Wszystko na dziś zrobione (${total}).`
    : `${done} z ${total} ${who} tasków na dziś zrobione`
  return `<section class="today-progress">${bar}<p>${text}</p></section>`
}

function card(t) {
  const st = status(t)
  const p = personByEmail(taskEmail(t))
  const thumbs = (t.thumbs || []).slice(0, 3)
  const more = (t.photoCount || 0) - thumbs.length
  return `<article class="card ${st}${state.justDone === t.id ? ' pop' : ''}" data-id="${t.id}" style="--p:${p.color}">
    <button class="check" data-check="${t.id}" ${canCheck(t) ? '' : 'disabled'} aria-label="${t.done ? 'Cofnij zrobione' : 'Oznacz jako zrobione'}">${icon('check')}</button>
    <div class="body">
      <h3>${esc(t.title)}</h3>
      <div class="chips">
        <span class="chip when ${st}">${icon('cal')}${esc(rangeLabel(t))}</span>
        ${t.note ? `<span class="chip">${icon('note')}Opis</span>` : ''}
        ${t.photoCount ? `<span class="chip">${icon('camera')}${t.photoCount}</span>` : ''}
      </div>
      ${thumbs.length ? `<div class="thumbs">${thumbs.map(x => `<img src="${x.data}" alt="">`).join('')}${more > 0 ? `<span class="more">+${more}</span>` : ''}</div>` : ''}
    </div>
    ${state.tab === 'mine' ? '' : avatar(p, 34)}
  </article>`
}

function render() {
  if (!state.me) return
  const me = personByEmail(myEmail())
  const secs = sections()
  const emptyText = state.tab === 'done' ? 'Nic jeszcze nie odhaczono.' : 'Pusto. Dodaj pierwszy task przyciskiem plus.'
  root.innerHTML = `
    <aside class="side">
    <header class="top">
      <button class="me" id="settings" aria-label="Ustawienia">${avatar({ ...me, photo: me.photo || state.me.photoURL || '' }, 42)}</button>
      <div class="hello">
        <p>Cześć, ${esc(me.first)}</p>
        <h1>${cap(new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' }))}</h1>
      </div>
      <button class="icon-btn" id="refresh" aria-label="Odśwież">${icon('refresh')}</button>
    </header>
    ${state.update ? `<button class="update" id="upd">${icon('download')}<span>Nowa wersja ${state.update.latest}. ${state.update.url ? 'Pobierz APK' : 'Odśwież stronę'}</span></button>` : ''}
    ${state.tab === 'done' ? '' : progress()}
    <nav class="tabs">
      ${[['mine', 'Moje'], ['all', 'Wszystkie'], ['done', 'Zrobione']].map(([k, l]) =>
        `<button data-tab="${k}" class="${state.tab === k ? 'on' : ''}">${l}</button>`).join('')}
    </nav>
    <button class="side-add" id="add-side">${icon('plus')}<span>Dodaj task</span></button>
    </aside>
    <main class="board">
      ${secs.length ? secs.map(s => {
        const collapsed = s.key === 'expired' && !state.showExpired
        return `<section class="group g-${s.key}">
          ${s.key === 'expired'
            ? `<button class="group-head toggle" id="toggle-expired"><h2>${s.label}</h2><span class="count">${s.items.length}</span>${icon('chevron', collapsed ? '' : 'up')}</button>`
            : `<div class="group-head"><h2>${s.label}</h2><span class="count">${s.items.length}</span></div>`}
          ${collapsed ? '' : `<div class="cards">${s.items.map(card).join('')}</div>`}
        </section>`
      }).join('') : `<p class="empty">${emptyText}</p>`}
    </main>
    <button class="fab" id="add" aria-label="Dodaj task">${icon('plus')}</button>`

  state.justDone = null
  $$('[data-tab]').forEach(b => b.onclick = () => { state.tab = b.dataset.tab; render() })
  $$('.card').forEach(c => c.onclick = e => { if (!e.target.closest('.check')) openTask(c.dataset.id) })
  $$('[data-check]').forEach(b => b.onclick = () => toggleDone(b.dataset.check))
  $('#add').onclick = () => openEditor()
  $('#add-side').onclick = () => openEditor()
  $('#refresh').onclick = refresh
  $('#settings').onclick = openSettings
  const tog = $('#toggle-expired')
  if (tog) tog.onclick = () => { state.showExpired = !state.showExpired; render() }
  const upd = $('#upd')
  if (upd) upd.onclick = () => state.update.url ? (location.href = state.update.url) : location.reload()
}

async function toggleDone(id) {
  const t = state.tasks.find(x => x.id === id)
  if (!t || !canCheck(t)) return
  if (!t.done) state.justDone = id
  await setDone(id, !t.done, state.me)
  if (!t.done) toast('Zrobione')
}

function sheet(html, cls = '') {
  const m = document.createElement('div')
  m.className = 'modal'
  m.innerHTML = `<div class="sheet ${cls}" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`
  const close = () => { m.classList.add('closing'); setTimeout(() => m.remove(), 180); m.onclose?.() }
  m.onclick = e => { if (e.target === m) close() }
  m.close = close
  document.body.append(m)
  return m
}

function whenFor(from, to) {
  const t = today()
  for (const n of [0, 1, 2]) if (from === addDays(t, n) && to === from) return String(n)
  return 'custom'
}

function openEditor(task) {
  const list = people()
  const t = task || { title: '', note: '', from: addDays(today(), 1), to: addDays(today(), 1), assigneeEmail: myEmail() }
  let who = taskEmail(t) || myEmail()
  let when = whenFor(t.from, t.to)
  let photos = []
  const m = sheet(`
    <input id="e-title" class="big-input" placeholder="Co trzeba zrobić?" value="${esc(t.title)}" autocomplete="off" enterkeyhint="done">
    <p class="label">Kiedy</p>
    <div class="pick" id="e-when">
      <button data-when="0">Dziś</button>
      <button data-when="1">Jutro</button>
      <button data-when="2">Pojutrze</button>
      <button data-when="custom">${icon('cal')}Inny termin</button>
    </div>
    <div class="range" id="e-range" hidden>
      <label>Od<input type="date" id="e-from" value="${t.from}"></label>
      <label>Do<input type="date" id="e-to" value="${t.to}"></label>
    </div>
    <p class="label">Kto robi</p>
    <div class="pick people" id="e-who">
      ${list.map(p => `<button data-who="${esc(p.email)}" style="--c:${p.color}">${avatar(p, 26)}<span>${esc(p.email === myEmail() ? 'Ja' : p.first)}</span></button>`).join('')}
    </div>
    <textarea id="e-note" rows="3" placeholder="Szczegóły, np. gdzie, ile, jaka marka" ${t.note ? '' : 'hidden'}>${esc(t.note)}</textarea>
    <div class="thumbs edit" id="e-photos"></div>
    <div class="editor-bar">
      ${task ? '' : `<label class="tool" aria-label="Dodaj zdjęcia">${icon('camera')}<input type="file" id="e-file" accept="image/*" multiple hidden></label>`}
      <button class="tool${t.note ? ' on' : ''}" id="e-note-btn" aria-label="Dodaj opis">${icon('note')}</button>
      <button class="primary" id="e-save">${task ? 'Zapisz zmiany' : 'Dodaj task'}</button>
    </div>`, 'editor')

  const title = $('#e-title', m)
  const from = $('#e-from', m)
  const to = $('#e-to', m)
  const range = $('#e-range', m)
  const note = $('#e-note', m)

  const paintWhen = () => {
    $$('[data-when]', m).forEach(b => b.classList.toggle('on', b.dataset.when === when))
    range.hidden = when !== 'custom'
    if (when !== 'custom') from.value = to.value = addDays(today(), Number(when))
  }
  const paintWho = () => $$('[data-who]', m).forEach(b => b.classList.toggle('on', b.dataset.who === who))
  paintWhen()
  paintWho()

  $$('[data-when]', m).forEach(b => b.onclick = () => { when = b.dataset.when; paintWhen() })
  $$('[data-who]', m).forEach(b => b.onclick = () => { who = b.dataset.who; paintWho() })
  from.onchange = () => { if (to.value < from.value) to.value = from.value }
  $('#e-note-btn', m).onclick = e => {
    note.hidden = !note.hidden
    e.currentTarget.classList.toggle('on', !note.hidden)
    if (!note.hidden) note.focus()
  }
  const file = $('#e-file', m)
  if (file) file.onchange = async () => {
    photos = photos.concat(await compressAll(file.files))
    file.value = ''
    $('#e-photos', m).innerHTML = photos.map(p => `<img src="${p.thumb}" alt="">`).join('')
  }

  const save = async () => {
    const data = {
      title: title.value.trim(),
      note: note.value.trim(),
      from: from.value,
      to: to.value,
      assigneeEmail: who,
      assignee: people().find(p => p.email === who)?.uid || null
    }
    if (!data.title) { title.focus(); title.classList.add('shake'); setTimeout(() => title.classList.remove('shake'), 400); return }
    if (!data.from || !data.to || data.to < data.from) { toast('Sprawdź daty: „do” nie może być przed „od”'); return }
    const btn = $('#e-save', m)
    btn.disabled = true
    btn.textContent = 'Zapisuję…'
    try {
      if (task) await updateTask(task.id, data)
      else await createTask(data, photos, state.me)
      m.close()
      toast(task ? 'Zapisano zmiany' : 'Dodano task')
    } catch (err) {
      toast('Nie udało się zapisać: ' + err.message)
      btn.disabled = false
      btn.textContent = task ? 'Zapisz zmiany' : 'Dodaj task'
    }
  }
  $('#e-save', m).onclick = save
  title.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save() } }
  if (!task) setTimeout(() => title.focus(), 60)
}

function openTask(id) {
  const t = state.tasks.find(x => x.id === id)
  if (!t) return
  const p = personByEmail(taskEmail(t))
  const mine = t.createdBy === state.me.uid
  const st = status(t)
  const doneAt = t.doneAt?.toDate?.()
  const m = sheet(`
    <div class="d-top">
      <span class="chip when ${st}">${statusLabel[st]}</span>
      <button class="icon-btn small" id="d-close" aria-label="Zamknij">${icon('x')}</button>
    </div>
    <h2 class="d-title">${esc(t.title)}</h2>
    ${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}
    <ul class="facts">
      <li>${icon('cal')}<span>${t.from === t.to ? cap(plDay(t.from)) : `Od ${plDay(t.from)} do ${plDay(t.to)}`}</span></li>
      <li>${avatar(p, 24)}<span>${p.email === myEmail() ? 'Twoje zadanie' : `Robi ${esc(p.name)}`}</span></li>
      <li>${icon('user')}<span>${t.createdBy === state.me.uid ? 'Dodane przez Ciebie' : `Dodane przez ${esc(t.createdByName)}`}</span></li>
      ${t.done ? `<li>${icon('check')}<span>Zrobione przez ${esc(t.doneByName)}${doneAt ? `, ${doneAt.toLocaleString('pl-PL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</span></li>` : ''}
    </ul>
    <div class="photo-grid" id="d-photos">${t.photoCount ? '<span class="muted">Ładuję zdjęcia…</span>' : ''}</div>
    <label class="add-photo">${icon('camera')}<span>Dodaj zdjęcia</span><input type="file" id="d-file" accept="image/*" multiple hidden></label>
    <div class="d-actions">
      ${mine ? `<button class="icon-btn danger" id="d-del" aria-label="Usuń task">${icon('trash')}</button>
      <button class="icon-btn" id="d-edit" aria-label="Edytuj task">${icon('edit')}</button>` : ''}
      ${canCheck(t) ? `<button class="primary grow${t.done ? ' ghost' : ''}" id="d-done">${t.done ? 'Cofnij zrobione' : 'Oznacz jako zrobione'}</button>` : ''}
    </div>`, 'detail')
  m.querySelector('.sheet').style.setProperty('--p', p.color)

  const unsub = watchPhotos(id, photos => {
    const box = $('#d-photos', m)
    if (!box) return
    box.innerHTML = photos.map(ph => `
      <div class="ph"><img src="${ph.data}" alt="">
      ${ph.by === state.me.uid || mine ? `<button class="x" data-del="${ph.id}" aria-label="Usuń zdjęcie">${icon('x')}</button>` : ''}</div>`).join('')
    $$('.ph img', box).forEach(img => img.onclick = () => viewer(img.src))
    $$('[data-del]', box).forEach(b => b.onclick = () => {
      const cur = state.tasks.find(x => x.id === id)
      if (confirm('Usunąć to zdjęcie?')) deletePhoto(id, b.dataset.del, cur?.thumbs || [])
    })
  })
  m.onclose = unsub
  $('#d-close', m).onclick = m.close

  const file = $('#d-file', m)
  file.onchange = async () => {
    const items = await compressAll(file.files)
    file.value = ''
    const cur = state.tasks.find(x => x.id === id)
    await addPhotos(id, items, state.me, (cur?.thumbs || []).length)
    toast(items.length === 1 ? 'Dodano zdjęcie' : `Dodano zdjęcia (${items.length})`)
  }
  const done = $('#d-done', m)
  if (done) done.onclick = async () => { m.close(); await toggleDone(id) }
  const edit = $('#d-edit', m)
  if (edit) edit.onclick = () => { m.close(); openEditor(t) }
  const del = $('#d-del', m)
  if (del) del.onclick = async () => {
    if (!confirm('Usunąć ten task razem ze zdjęciami?')) return
    m.close()
    await deleteTask(id)
    toast('Usunięto task')
  }
}

function viewer(src) {
  const v = document.createElement('div')
  v.className = 'viewer'
  v.innerHTML = `<img src="${src}" alt=""><button class="icon-btn" aria-label="Zamknij">${icon('x')}</button>`
  v.onclick = () => v.remove()
  document.body.append(v)
}

function openSettings() {
  const me = personByEmail(myEmail())
  const m = sheet(`
    <div class="profile">
      ${avatar({ ...me, photo: me.photo || state.me.photoURL || '' }, 52)}
      <div><h2>${esc(state.me.displayName || me.name)}</h2><p class="muted">${esc(state.me.email)}</p></div>
    </div>
    <p class="label">Osoby w grupie</p>
    <ul class="members" id="s-members"></ul>
    <form class="add-member" id="s-form">
      <input id="s-email" type="email" placeholder="Gmail osoby, np. kolega@gmail.com" autocomplete="off">
      <button class="primary" type="submit">Dodaj</button>
    </form>
    <p class="hint">Dodana osoba od razu pojawia się przy przydzielaniu tasków. Widzi je po zalogowaniu tym kontem Google.</p>
    <div class="s-foot">
      <span class="muted">Taski ${appVersion}${isNative ? ', Android' : ', web'}</span>
      <button class="ghost-btn" id="s-out">${icon('logout')}Wyloguj</button>
    </div>`, 'settings')
  const draw = () => {
    const box = $('#s-members', m)
    if (!box) return
    box.innerHTML = people().map(p => `<li>${avatar(p, 34)}<div><strong>${esc(p.name)}</strong><span>${esc(p.email)}${p.uid ? '' : ', jeszcze się nie logował'}</span></div>
      ${p.email !== myEmail() ? `<button class="icon-btn small" data-rm="${esc(p.email)}" aria-label="Usuń ${esc(p.email)}">${icon('x')}</button>` : ''}</li>`).join('')
    $$('[data-rm]', box).forEach(b => b.onclick = () => {
      if (confirm(`Usunąć ${b.dataset.rm} z grupy?`)) removeMember(state.members.find(e => e.toLowerCase() === b.dataset.rm) || b.dataset.rm)
    })
  }
  draw()
  state.onMembers = draw
  m.onclose = () => { state.onMembers = null }
  $('#s-form', m).onsubmit = async e => {
    e.preventDefault()
    const input = $('#s-email', m)
    const v = input.value.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { toast('Wpisz pełny adres e-mail'); return }
    if (state.members.some(x => x.toLowerCase() === v)) { toast('Ta osoba już jest w grupie'); return }
    await addMember(v)
    input.value = ''
    toast('Dodano do grupy')
  }
  $('#s-out', m).onclick = async () => { m.close(); await logout() }
}

async function refresh() {
  state.update = await checkUpdate()
  render()
}

function migrate() {
  state.tasks.forEach(t => {
    if (t.assigneeEmail || !t.assignee || state.migrated.has(t.id)) return
    const u = state.users.find(x => x.id === t.assignee)
    if (!u?.email) return
    state.migrated.add(t.id)
    updateTask(t.id, { assigneeEmail: u.email.toLowerCase() })
  })
}

function loginScreen(msg = '') {
  root.innerHTML = `<div class="login">
    <div class="logo">${icon('check')}</div>
    <h1>Taski</h1>
    <p>Wspólna lista rzeczy do zrobienia. Ty dodajesz, ktoś odhacza.</p>
    ${msg ? `<p class="err">${msg}</p>` : ''}
    <button class="google" id="login">${googleLogo}<span>Zaloguj przez Google</span></button>
  </div>`
  $('#login').onclick = async () => {
    try { await login() } catch (e) { loginScreen('Logowanie nieudane: ' + esc(e.message)) }
  }
}

function deniedScreen(email) {
  root.innerHTML = `<div class="login">
    <div class="logo locked">${icon('user')}</div>
    <h1>Brak dostępu</h1>
    <p>Konta <b>${esc(email)}</b> nie ma w grupie. Poproś kogoś z grupy, żeby dodał ten e-mail w ustawieniach.</p>
    <button class="google" id="out">${icon('logout')}<span>Zaloguj innym kontem</span></button>
  </div>`
  $('#out').onclick = logout
}

onUser(async user => {
  state.subs.forEach(u => u())
  state.subs = []
  state.me = user
  if (!user) return loginScreen()
  root.innerHTML = '<p class="empty">Ładowanie…</p>'
  if (!(await ensureMember(user))) return deniedScreen(user.email)
  state.subs.push(
    watchUsers(u => { state.users = u; migrate(); render() }),
    watchTasks(t => { state.tasks = t; migrate(); render() }),
    watchMembers(e => { state.members = e; render(); state.onMembers?.() })
  )
  refresh()
})

if (isNative) App.addListener('resume', refresh)
