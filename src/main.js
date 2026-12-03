import '@fontsource-variable/manrope'
import './style.css'
import { App } from '@capacitor/app'
import { isNative, login, logout, onUser } from './firebase.js'
import {
  ensureMember, watchUsers, watchTasks, watchMembers, addMember, removeMember,
  createTask, updateTask, setDone, deleteTask, addPhotos, watchPhotos, deletePhoto, postponeTask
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
  subs: [], showExpired: false, justDone: null, migrated: new Set(), onMembers: null, person: null
}

const pad = n => String(n).padStart(2, '0')
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const today = () => iso(new Date())
const addDays = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return iso(d) }
const cap = s => s.charAt(0).toUpperCase() + s.slice(1)
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 86400000)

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

function assigneesOf(t) {
  if (Array.isArray(t.assignees)) return t.assignees
  const e = taskEmail(t)
  return e ? [e] : []
}
const isOpen = t => assigneesOf(t).length === 0
const isMine = t => isOpen(t) || assigneesOf(t).includes(myEmail())
const isOnlyMine = t => { const a = assigneesOf(t); return a.length === 1 && a[0] === myEmail() }
const canCheck = t => isMine(t) || t.createdBy === state.me.uid
const assigneePeople = t => assigneesOf(t).map(personByEmail)

function inScope(t) {
  if (state.tab === 'mine') return isMine(t)
  if (state.tab === 'given') return t.createdBy === state.me.uid && !isOnlyMine(t)
  if (!state.person) return true
  if (state.person === 'none') return isOpen(t)
  return assigneesOf(t).includes(state.person)
}

function whoText(t) {
  const list = assigneePeople(t)
  if (!list.length) return 'Dla kogokolwiek z grupy'
  if (list.length === 1) return list[0].email === myEmail() ? 'Twoje zadanie' : `Robi ${list[0].name}`
  return `Wspólne: ${list.map(p => p.email === myEmail() ? 'Ty' : p.first).join(', ')}`
}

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

function avatarStack(list, size) {
  if (!list.length) return `<span class="av anyone" style="--s:${size}px" title="Ktokolwiek">?</span>`
  const shown = list.slice(0, 3)
  const extra = list.length > 3 ? `<span class="av" style="--c:#475069;--s:${size}px">+${list.length - 3}</span>` : ''
  return `<span class="stack">${shown.map(p => avatar(p, size)).join('')}${extra}</span>`
}

const colorOf = t => assigneePeople(t)[0]?.color || UNKNOWN.color
function stripeOf(t) {
  const c = assigneePeople(t).map(p => p.color)
  return c.length > 1 ? `linear-gradient(${c.join(', ')})` : (c[0] || UNKNOWN.color)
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
    const done = tasks.filter(t => t.done && (!state.person || inScopePerson(t)))
      .sort((a, b) => (b.doneAt?.seconds || 0) - (a.doneAt?.seconds || 0)).slice(0, 50)
    return done.length ? [{ key: 'done', label: 'Ostatnio zrobione', items: done }] : []
  }
  const scope = tasks.filter(inScope)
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

function inScopePerson(t) {
  if (state.person === 'none') return isOpen(t)
  return assigneesOf(t).includes(state.person)
}

function progress() {
  const d = today()
  const scope = state.tasks.filter(t => inScope(t) && t.from <= d && t.to >= d)
  const done = scope.filter(t => t.done).length
  const total = scope.length
  let bar
  if (!total) bar = '<div class="bar empty"></div>'
  else if (total <= 12) {
    const sorted = [...scope].sort((a, b) => b.done - a.done)
    bar = `<div class="bar">${sorted.map(t => `<span class="seg-p${t.done ? ' on' : ''}" style="--c:${colorOf(t)}"></span>`).join('')}</div>`
  } else bar = `<div class="bar"><span class="fill" style="width:${Math.round(done / total * 100)}%"></span></div>`
  const who = state.tab === 'mine' ? 'Twoich ' : ''
  const text = !total ? 'Na dziś nic. Dodaj task przyciskiem plus.'
    : done === total ? `Wszystko na dziś zrobione (${total}).`
    : `${done} z ${total} ${who}tasków na dziś zrobione`
  return `<section class="today-progress">${bar}<p>${text}</p></section>`
}

function card(t) {
  const st = status(t)
  const thumbs = (t.thumbs || []).slice(0, 3)
  const more = (t.photoCount || 0) - thumbs.length
  return `<article class="card ${st}${state.justDone === t.id ? ' pop' : ''}" data-id="${t.id}" style="--p:${colorOf(t)};--stripe:${stripeOf(t)}">
    <button class="check" data-check="${t.id}" ${canCheck(t) ? '' : 'disabled'} aria-label="${t.done ? 'Cofnij zrobione' : 'Oznacz jako zrobione'}">${icon('check')}</button>
    <div class="body">
      <h3>${esc(t.title)}</h3>
      <div class="chips">
        <span class="chip when ${st}">${icon('cal')}${esc(rangeLabel(t))}</span>
        ${isOpen(t) ? `<span class="chip open">${icon('user')}Ktokolwiek</span>` : ''}
        ${assigneesOf(t).length > 1 ? `<span class="chip">${icon('user')}Wspólne</span>` : ''}
        ${t.postponeCount && !t.done ? `<span class="chip moved">${icon('clock')}Przełożone${t.postponeCount > 1 ? ` ${t.postponeCount}×` : ''}</span>` : ''}
        ${t.note ? `<span class="chip">${icon('note')}Opis</span>` : ''}
        ${t.photoCount ? `<span class="chip">${icon('camera')}${t.photoCount}</span>` : ''}
      </div>
      ${thumbs.length ? `<div class="thumbs">${thumbs.map(x => `<img src="${x.data}" alt="">`).join('')}${more > 0 ? `<span class="more">+${more}</span>` : ''}</div>` : ''}
    </div>
    ${isOnlyMine(t) ? '' : avatarStack(assigneePeople(t), 34)}
  </article>`
}

function render() {
  if (!state.me) return
  const me = personByEmail(myEmail())
  const secs = sections()
  const emptyText = {
    done: 'Nic jeszcze nie odhaczono.',
    given: 'Nie zleciłeś jeszcze nikomu tasków.',
    all: state.person ? 'Brak tasków dla tej osoby.' : 'Pusto. Dodaj pierwszy task przyciskiem plus.',
    mine: 'Pusto. Dodaj pierwszy task przyciskiem plus.'
  }[state.tab]
  const filter = state.tab === 'all' || state.tab === 'done' ? `<div class="pfilter">
      <button data-person="" class="${!state.person ? 'on' : ''}">Wszyscy</button>
      ${people().map(p => `<button data-person="${esc(p.email)}" class="${state.person === p.email ? 'on' : ''}" style="--c:${p.color}">${avatar(p, 22)}<span>${esc(p.email === myEmail() ? 'Ja' : p.first)}</span></button>`).join('')}
      <button data-person="none" class="${state.person === 'none' ? 'on' : ''}">${avatarStack([], 22)}<span>Bez przypisania</span></button>
    </div>` : ''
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
      ${[['mine', 'Moje'], ['all', 'Wszystkie'], ['given', 'Zlecone'], ['done', 'Zrobione']].map(([k, l]) =>
        `<button data-tab="${k}" class="${state.tab === k ? 'on' : ''}">${l}</button>`).join('')}
    </nav>
    ${filter}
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
  $$('[data-person]').forEach(b => b.onclick = () => { state.person = b.dataset.person || null; render() })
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
  const t = task || { title: '', note: '', from: addDays(today(), 1), to: addDays(today(), 1), assignees: [myEmail()] }
  const who = new Set(assigneesOf(t))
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
    <p class="label">Kto robi <span class="label-hint">(można kilka osób)</span></p>
    <div class="pick people" id="e-who">
      ${list.map(p => `<button data-who="${esc(p.email)}" style="--c:${p.color}">${avatar(p, 26)}<span>${esc(p.email === myEmail() ? 'Ja' : p.first)}</span></button>`).join('')}
      ${list.length > 1 ? `<button data-who-all>Wszyscy</button>` : ''}
      <button data-who-any>${avatarStack([], 26)}<span>Ktokolwiek</span></button>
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
  const paintWho = () => {
    $$('[data-who]', m).forEach(b => b.classList.toggle('on', who.has(b.dataset.who)))
    $('[data-who-any]', m).classList.toggle('on', who.size === 0)
    const all = $('[data-who-all]', m)
    if (all) all.classList.toggle('on', list.every(p => who.has(p.email)))
  }
  paintWhen()
  paintWho()

  $$('[data-when]', m).forEach(b => b.onclick = () => { when = b.dataset.when; paintWhen() })
  $$('[data-who]', m).forEach(b => b.onclick = () => {
    who.has(b.dataset.who) ? who.delete(b.dataset.who) : who.add(b.dataset.who)
    paintWho()
  })
  $('[data-who-any]', m).onclick = () => { who.clear(); paintWho() }
  const whoAll = $('[data-who-all]', m)
  if (whoAll) whoAll.onclick = () => { list.forEach(p => who.add(p.email)); paintWho() }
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
      assignees: people().map(p => p.email).filter(e => who.has(e))
    }
    data.assigneeEmail = data.assignees[0] || null
    data.assignee = people().find(p => p.email === data.assigneeEmail)?.uid || null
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
      <li>${avatarStack(assigneePeople(t), 24)}<span>${esc(whoText(t))}</span>${isOpen(t) && !t.done ? '<button class="take" id="d-take">Biorę to</button>' : ''}</li>
      <li>${icon('user')}<span>${t.createdBy === state.me.uid ? 'Dodane przez Ciebie' : `Dodane przez ${esc(t.createdByName)}`}</span></li>
      ${t.postponed ? `<li>${icon('clock')}<span>${esc(postponeText(t))}</span></li>` : ''}
      ${t.done ? `<li>${icon('check')}<span>Zrobione przez ${esc(t.doneByName)}${doneAt ? `, ${doneAt.toLocaleString('pl-PL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</span></li>` : ''}
    </ul>
    <div class="photo-grid" id="d-photos">${t.photoCount ? '<span class="muted">Ładuję zdjęcia…</span>' : ''}</div>
    <label class="add-photo">${icon('camera')}<span>Dodaj zdjęcia</span><input type="file" id="d-file" accept="image/*" multiple hidden></label>
    ${canCheck(t) && !t.done ? `<button class="cant" id="d-cant">${icon('clock')}<span>Nie dam rady, przełóż</span></button>` : ''}
    <div class="d-actions">
      ${mine ? `<button class="icon-btn danger" id="d-del" aria-label="Usuń task">${icon('trash')}</button>
      <button class="icon-btn" id="d-edit" aria-label="Edytuj task">${icon('edit')}</button>` : ''}
      ${canCheck(t) ? `<button class="primary grow${t.done ? ' ghost' : ''}" id="d-done">${t.done ? 'Cofnij zrobione' : 'Oznacz jako zrobione'}</button>` : ''}
    </div>`, 'detail')
  const take = $('#d-take', m)
  if (take) take.onclick = async () => {
    const e = myEmail()
    await updateTask(id, { assignees: [e], assigneeEmail: e, assignee: state.me.uid })
    m.close()
    toast('Task jest teraz Twój')
  }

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
  const cant = $('#d-cant', m)
  if (cant) cant.onclick = () => { m.close(); openPostpone(t) }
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

function postponeText(t) {
  const p = t.postponed
  const what = p.released ? 'Oddane innym' : `Przełożone z ${plDay(p.prevFrom)}`
  const who = p.byEmail === myEmail() ? 'Ty' : p.byName
  return `${what}. Kto: ${who}.${p.reason ? ` Powód: ${p.reason}` : ''}`
}

function openPostpone(t) {
  const len = daysBetween(t.from, t.to)
  let target = null
  const m = sheet(`
    <h2 class="d-title">Nie dam rady</h2>
    <p class="muted sub">${esc(t.title)}</p>
    <textarea id="c-reason" rows="2" placeholder="Powód, np. auto w warsztacie (opcjonalnie)"></textarea>
    <p class="label">Przełóż na</p>
    <div class="pick" id="c-when">
      <button data-shift="1">Jutro</button>
      <button data-shift="2">Pojutrze</button>
      <button data-shift="7">Za tydzień</button>
      <button data-shift="custom">${icon('cal')}Inny dzień</button>
    </div>
    <div class="range" id="c-range" hidden><label>Nowa data<input type="date" id="c-date" min="${today()}"></label></div>
    <div class="editor-bar">
      ${isOpen(t) ? '' : `<button class="ghost-btn plain" id="c-release">${icon('user')}Oddaj innym</button>`}
      <button class="primary" id="c-save" disabled>Przełóż</button>
    </div>`, 'postpone')
  const save = $('#c-save', m)
  const date = $('#c-date', m)
  const reason = () => $('#c-reason', m).value.trim()
  const pick = v => {
    $$('[data-shift]', m).forEach(b => b.classList.toggle('on', b.dataset.shift === v))
    $('#c-range', m).hidden = v !== 'custom'
    target = v === 'custom' ? (date.value || null) : addDays(today(), Number(v))
    save.disabled = !target
  }
  $$('[data-shift]', m).forEach(b => b.onclick = () => pick(b.dataset.shift))
  date.onchange = () => { target = date.value || null; save.disabled = !target }
  save.onclick = async () => {
    if (!target) return
    save.disabled = true
    await postponeTask(t.id, t, state.me, { from: target, to: addDays(target, len), reason: reason() })
    m.close()
    toast(`Przełożono na ${plDay(target)}`)
  }
  const release = $('#c-release', m)
  if (release) release.onclick = async () => {
    await postponeTask(t.id, t, state.me, { reason: reason(), release: true })
    m.close()
    toast('Task trafił do puli „Ktokolwiek”')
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
    if (Array.isArray(t.assignees) || state.migrated.has(t.id)) return
    let e = t.assigneeEmail || ''
    if (!e && t.assignee) {
      const u = state.users.find(x => x.id === t.assignee)
      if (!u?.email) return
      e = u.email.toLowerCase()
    }
    state.migrated.add(t.id)
    updateTask(t.id, e ? { assignees: [e], assigneeEmail: e } : { assignees: [] })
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
