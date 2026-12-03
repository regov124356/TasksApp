import './style.css'
import { App } from '@capacitor/app'
import { isNative, login, logout, onUser } from './firebase.js'
import {
  ensureMember, watchUsers, watchTasks, watchMembers, addMember, removeMember,
  createTask, updateTask, setDone, deleteTask, addPhotos, watchPhotos, deletePhoto
} from './data.js'
import { compressAll } from './photos.js'
import { checkUpdate, appVersion } from './update.js'

const $ = s => document.querySelector(s)
const root = $('#app')
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const state = { me: null, users: [], tasks: [], members: [], tab: 'mine', update: null, subs: [] }

const pad = n => String(n).padStart(2, '0')
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const today = () => iso(new Date())
const addDays = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return iso(d) }
const plDate = s => {
  if (s === today()) return 'dziś'
  if (s === addDays(today(), 1)) return 'jutro'
  if (s === addDays(today(), -1)) return 'wczoraj'
  return new Date(s + 'T12:00').toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' })
}
const range = t => t.from === t.to ? plDate(t.from) : `${plDate(t.from)} – ${plDate(t.to)}`

function status(t) {
  if (t.done) return 'done'
  const d = today()
  if (d < t.from) return 'upcoming'
  if (d > t.to) return 'expired'
  return 'active'
}
const statusLabel = { active: 'Do zrobienia', upcoming: 'Zaplanowane', expired: 'Po terminie', done: 'Zrobione' }
const order = { active: 0, upcoming: 1, expired: 2 }
const userName = uid => state.users.find(u => u.id === uid)?.name || '—'

function visibleTasks() {
  const { tasks, me, tab } = state
  if (tab === 'done') {
    return tasks.filter(t => t.done)
      .sort((a, b) => (b.doneAt?.seconds || 0) - (a.doneAt?.seconds || 0)).slice(0, 50)
  }
  return tasks.filter(t => !t.done && (tab === 'all' || t.assignee === me.uid))
    .sort((a, b) => order[status(a)] - order[status(b)] || a.to.localeCompare(b.to))
}

function render() {
  if (!state.me) return
  const list = visibleTasks()
  const myCount = state.tasks.filter(t => t.assignee === state.me.uid && status(t) === 'active').length
  root.innerHTML = `
    <header>
      <h1>Taski</h1>
      <button class="icon" id="refresh" title="Odśwież">⟳</button>
      <button class="icon" id="settings" title="Ustawienia">⚙</button>
    </header>
    ${state.update ? `<div class="banner">Nowa wersja (${state.update.latest})
      <button id="upd">${state.update.url ? 'Pobierz' : 'Odśwież'}</button></div>` : ''}
    <nav>
      <button data-tab="mine" class="${state.tab === 'mine' ? 'on' : ''}">Moje${myCount ? ` <b>${myCount}</b>` : ''}</button>
      <button data-tab="all" class="${state.tab === 'all' ? 'on' : ''}">Wszystkie</button>
      <button data-tab="done" class="${state.tab === 'done' ? 'on' : ''}">Zrobione</button>
    </nav>
    <main>
      ${list.length ? list.map(card).join('') : '<p class="empty">Brak tasków</p>'}
    </main>
    <button id="add" class="fab">+</button>`
  root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { state.tab = b.dataset.tab; render() })
  root.querySelectorAll('.card').forEach(c => c.onclick = e => {
    if (e.target.closest('.check')) return
    openTask(c.dataset.id)
  })
  root.querySelectorAll('.check').forEach(c => c.onclick = () => toggleDone(c.dataset.id))
  $('#add').onclick = () => openForm()
  $('#refresh').onclick = refresh
  $('#settings').onclick = openSettings
  const upd = $('#upd')
  if (upd) upd.onclick = () => state.update.url ? (location.href = state.update.url) : location.reload()
}

function card(t) {
  const st = status(t)
  const canCheck = t.assignee === state.me.uid || t.createdBy === state.me.uid
  return `<div class="card ${st}" data-id="${t.id}">
    ${canCheck ? `<button class="check ${t.done ? 'on' : ''}" data-id="${t.id}">${t.done ? '✓' : ''}</button>` : '<span class="check off"></span>'}
    <div class="body">
      <div class="title">${esc(t.title)}</div>
      <div class="meta">
        <span class="tag ${st}">${statusLabel[st]}</span>
        ${range(t)} · ${esc(userName(t.assignee))}${t.photoCount ? ` · 📷 ${t.photoCount}` : ''}
      </div>
      ${t.done ? `<div class="meta">✓ ${esc(t.doneByName)}</div>` : ''}
    </div>
  </div>`
}

async function toggleDone(id) {
  const t = state.tasks.find(x => x.id === id)
  await setDone(id, !t.done, state.me)
}

function modal(html) {
  const m = document.createElement('div')
  m.className = 'modal'
  m.innerHTML = `<div class="sheet">${html}</div>`
  m.onclick = e => { if (e.target === m) close() }
  document.body.append(m)
  const close = () => { m.remove(); m.onclose?.() }
  m.close = close
  return m
}

function userOptions(selected) {
  return state.users.map(u =>
    `<option value="${u.id}" ${u.id === selected ? 'selected' : ''}>${esc(u.name)}</option>`).join('')
}

function openForm(task) {
  const t = task || { title: '', note: '', from: addDays(today(), 1), to: addDays(today(), 1), assignee: state.me.uid }
  const m = modal(`
    <h2>${task ? 'Edytuj task' : 'Nowy task'}</h2>
    <label>Co zrobić<input id="f-title" value="${esc(t.title)}" placeholder="np. Kup mleko"></label>
    <label>Opis<textarea id="f-note" rows="3">${esc(t.note)}</textarea></label>
    <div class="quick">
      <button data-d="0">Dziś</button><button data-d="1">Jutro</button><button data-d="2">Pojutrze</button>
    </div>
    <div class="row">
      <label>Od<input type="date" id="f-from" value="${t.from}"></label>
      <label>Do<input type="date" id="f-to" value="${t.to}"></label>
    </div>
    <label>Kto robi<select id="f-who">${userOptions(t.assignee)}</select></label>
    ${task ? '' : `<label>Zdjęcia<input type="file" id="f-photos" accept="image/*" multiple></label>
      <div id="f-prev" class="thumbs"></div>`}
    <div class="actions">
      <button class="ghost" id="f-cancel">Anuluj</button>
      <button id="f-save">Zapisz</button>
    </div>`)
  const from = m.querySelector('#f-from')
  const to = m.querySelector('#f-to')
  let photos = []
  m.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
    from.value = to.value = addDays(today(), Number(b.dataset.d))
  })
  from.onchange = () => { if (to.value < from.value) to.value = from.value }
  const input = m.querySelector('#f-photos')
  if (input) input.onchange = async () => {
    photos = photos.concat(await compressAll(input.files))
    input.value = ''
    m.querySelector('#f-prev').innerHTML = photos.map(p => `<img src="${p}">`).join('')
  }
  m.querySelector('#f-cancel').onclick = m.close
  m.querySelector('#f-save').onclick = async e => {
    const data = {
      title: m.querySelector('#f-title').value.trim(),
      note: m.querySelector('#f-note').value.trim(),
      from: from.value,
      to: to.value,
      assignee: m.querySelector('#f-who').value
    }
    if (!data.title || !data.from || !data.to) return alert('Uzupełnij nazwę i daty')
    if (data.to < data.from) return alert('Data "do" jest przed "od"')
    e.target.disabled = true
    e.target.textContent = 'Zapisuję…'
    try {
      if (task) await updateTask(task.id, data)
      else await createTask(data, photos, state.me)
      m.close()
    } catch (err) {
      alert('Błąd zapisu: ' + err.message)
      e.target.disabled = false
      e.target.textContent = 'Zapisz'
    }
  }
}

function openTask(id) {
  const t = state.tasks.find(x => x.id === id)
  if (!t) return
  const mine = t.createdBy === state.me.uid
  const canCheck = t.assignee === state.me.uid || mine
  const m = modal(`
    <h2>${esc(t.title)}</h2>
    ${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}
    <dl>
      <dt>Kiedy</dt><dd>${range(t)}</dd>
      <dt>Kto robi</dt><dd>${esc(userName(t.assignee))}</dd>
      <dt>Dodał</dt><dd>${esc(t.createdByName)}</dd>
      <dt>Status</dt><dd>${statusLabel[status(t)]}${t.done ? ` (${esc(t.doneByName)})` : ''}</dd>
    </dl>
    <h3>Zdjęcia</h3>
    <div id="t-photos" class="thumbs"><span class="muted">Ładowanie…</span></div>
    <label class="filebtn">+ Dodaj zdjęcia<input type="file" id="t-add" accept="image/*" multiple hidden></label>
    <div class="actions">
      ${mine ? '<button class="danger" id="t-del">Usuń</button><button class="ghost" id="t-edit">Edytuj</button>' : ''}
      ${canCheck ? `<button id="t-done">${t.done ? 'Cofnij' : 'Zrobione ✓'}</button>` : ''}
    </div>`)
  const unsub = watchPhotos(id, photos => {
    const box = m.querySelector('#t-photos')
    box.innerHTML = photos.length ? photos.map(p => `
      <div class="ph"><img src="${p.data}" data-full="${p.id}">
      ${p.by === state.me.uid || mine ? `<button class="x" data-del="${p.id}">×</button>` : ''}</div>`).join('')
      : '<span class="muted">Brak zdjęć</span>'
    box.querySelectorAll('img').forEach(img => img.onclick = () => viewer(img.src))
    box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      if (confirm('Usunąć zdjęcie?')) deletePhoto(id, b.dataset.del)
    })
  })
  m.onclose = unsub
  const add = m.querySelector('#t-add')
  add.onchange = async () => {
    const files = await compressAll(add.files)
    add.value = ''
    await addPhotos(id, files, state.me)
  }
  const done = m.querySelector('#t-done')
  if (done) done.onclick = async () => { await setDone(id, !t.done, state.me); m.close() }
  const edit = m.querySelector('#t-edit')
  if (edit) edit.onclick = () => { m.close(); openForm(t) }
  const del = m.querySelector('#t-del')
  if (del) del.onclick = async () => {
    if (!confirm('Usunąć task?')) return
    await deleteTask(id)
    m.close()
  }
}

function viewer(src) {
  const v = document.createElement('div')
  v.className = 'viewer'
  v.innerHTML = `<img src="${src}">`
  v.onclick = () => v.remove()
  document.body.append(v)
}

function openSettings() {
  const m = modal(`
    <h2>Ustawienia</h2>
    <p>Zalogowany: <b>${esc(state.me.email)}</b></p>
    <h3>Członkowie (dostęp po e-mailu Google)</h3>
    <ul id="s-members" class="members"></ul>
    <div class="row"><input id="s-email" type="email" placeholder="email@gmail.com"><button id="s-add">Dodaj</button></div>
    <p class="muted">Wersja ${appVersion}${isNative ? ' (Android)' : ' (web)'}</p>
    <div class="actions"><button class="danger" id="s-out">Wyloguj</button><button class="ghost" id="s-close">Zamknij</button></div>`)
  const draw = () => {
    m.querySelector('#s-members').innerHTML = state.members.map(e => `<li>${esc(e)}
      ${e !== state.me.email ? `<button class="x" data-rm="${esc(e)}">×</button>` : ''}</li>`).join('')
    m.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
      if (confirm(`Usunąć ${b.dataset.rm}?`)) removeMember(b.dataset.rm)
    })
  }
  draw()
  state.onMembers = draw
  m.onclose = () => { state.onMembers = null }
  m.querySelector('#s-add').onclick = async () => {
    const v = m.querySelector('#s-email').value
    if (!v.includes('@')) return
    await addMember(v)
    m.querySelector('#s-email').value = ''
  }
  m.querySelector('#s-out').onclick = async () => { m.close(); await logout() }
  m.querySelector('#s-close').onclick = m.close
}

async function refresh() {
  state.update = await checkUpdate()
  render()
}

function loginScreen(msg = '') {
  root.innerHTML = `<div class="login">
    <h1>Taski</h1>
    <p>Wspólna lista zadań z przypomnieniami</p>
    ${msg ? `<p class="err">${msg}</p>` : ''}
    <button id="login">Zaloguj przez Google</button>
  </div>`
  $('#login').onclick = async () => {
    try { await login() } catch (e) { loginScreen('Logowanie nieudane: ' + esc(e.message)) }
  }
}

function deniedScreen(email) {
  root.innerHTML = `<div class="login">
    <h1>Brak dostępu</h1>
    <p>Konto <b>${esc(email)}</b> nie jest na liście członków. Poproś kogoś z grupy, żeby dodał ten e-mail w Ustawieniach.</p>
    <button id="out">Wyloguj</button>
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
    watchUsers(u => { state.users = u.sort((a, b) => a.name.localeCompare(b.name)); render() }),
    watchTasks(t => { state.tasks = t; render() }),
    watchMembers(e => { state.members = e; state.onMembers?.() })
  )
  refresh()
})

if (isNative) App.addListener('resume', refresh)
