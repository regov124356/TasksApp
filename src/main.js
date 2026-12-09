import '@fontsource-variable/roboto'
import './style.css'
import { App } from '@capacitor/app'
import { isNative, login, logout, onUser } from './firebase.js'
import {
  ensureMember, watchUsers, watchTasks, watchMembers, addMember, removeMember,
  createTask, updateTask, setDone, deleteTask, addPhotos, watchPhotos, deletePhoto, postponeTask
} from './data.js'
import { compressAll } from './photos.js'
import { checkUpdate, appVersion } from './update.js'
import { initUpdater, promptUpdate, showUpdateDialog } from './updater.js'
import { icon, googleLogo } from './icons.js'
import { initPush, stopPush, onPushOpen, onPushReceived } from './push.js'

const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const root = $('#app')
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const PALETTE = ['#5EEAD4', '#F59E0B', '#93C5FD', '#F472B6', '#A3E635', '#C4B5FD', '#FDBA74']
const UNKNOWN = { email: '', name: 'Nieprzypisane', first: '?', photo: '', color: '#52615E' }
const LOOK = {
  done: { label: 'Zrobione', c: '#16A34A' },
  expired: { label: 'Po terminie', c: '#DC2626' },
  moved: { label: 'Przełożone', c: '#F59E0B' },
  active: { label: 'Do zrobienia', c: '#2563EB' },
  upcoming: { label: 'Zaplanowane', c: '#2563EB' }
}
const TABS = [
  ['mine', 'Moje', 'userCheck', 'Moje taski'],
  ['all', 'Wszystkie', 'list', 'Wszystkie'],
  ['given', 'Zlecone', 'send', 'Zlecone'],
  ['done', 'Historia', 'history', 'Historia'],
  ['settings', 'Ustawienia', 'settings', 'Ustawienia']
]

const state = {
  me: null, users: [], tasks: [], members: [], tab: 'mine', update: null,
  subs: [], justDone: null, migrated: new Set(), person: null, onlyOpen: true,
  screen: { name: 'main' }, draftEmail: '', detailUnsub: null, push: null, openTask: null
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

function prettyDay(s) {
  const t = today()
  const base = cap(new Date(s + 'T12:00').toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' }))
  if (s === t) return `Dziś · ${base}`
  if (s === addDays(t, 1)) return `Jutro · ${base}`
  if (s === addDays(t, -1)) return `Wczoraj · ${base}`
  return base
}

function greeting() {
  const h = new Date().getHours()
  return h >= 5 && h < 12 ? 'Dzień dobry' : h >= 12 && h < 18 ? 'Cześć' : 'Dobry wieczór'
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

function lookOf(t) {
  const st = status(t)
  if (st === 'active' || st === 'upcoming') return t.postponeCount ? LOOK.moved : LOOK[st]
  return LOOK[st]
}

function initials(name) {
  const parts = String(name).trim().split(/\s+/)
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase()
}

function avatar(p, size = 32) {
  const img = p.photo ? `<img src="${esc(p.photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''
  return `<span class="av" style="--c:${p.color};--s:${size}px" title="${esc(p.name)}">${esc(initials(p.name))}${img}</span>`
}

function avatarStack(list, size) {
  if (!list.length) return `<span class="av anyone" style="--s:${size}px" title="Ktokolwiek">?</span>`
  const shown = list.slice(0, 3)
  const extra = list.length > 3 ? `<span class="av" style="--c:#2E3937;--s:${size}px">+${list.length - 3}</span>` : ''
  return `<span class="stack">${shown.map(p => avatar(p, size)).join('')}${extra}</span>`
}

const pill = (text, c) => `<span class="pill" style="--pc:${c}">${esc(text)}</span>`

function toast(text) {
  $('.toast')?.remove()
  const t = document.createElement('div')
  t.className = 'toast'
  t.textContent = text
  document.body.append(t)
  setTimeout(() => t.remove(), 2400)
}

function inScope(t) {
  if (state.tab === 'mine') return isMine(t)
  if (state.tab === 'given') return t.createdBy === state.me.uid && !isOnlyMine(t)
  if (!state.person) return true
  if (state.person === 'none') return isOpen(t)
  return assigneesOf(t).includes(state.person)
}

function dayKey(t) {
  const d = today()
  if (t.to < d) return t.to
  if (t.from <= d) return d
  return t.from
}

function groups() {
  if (state.tab === 'done') {
    const done = state.tasks.filter(t => t.done && inScope(t))
      .sort((a, b) => (b.doneAt?.seconds || 0) - (a.doneAt?.seconds || 0)).slice(0, 80)
    const map = new Map()
    done.forEach(t => {
      const k = t.doneAt?.toDate ? iso(t.doneAt.toDate()) : t.to
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(t)
    })
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([day, items]) => ({ day, items }))
  }
  const map = new Map()
  state.tasks.filter(t => inScope(t) && (!state.onlyOpen || !t.done)).forEach(t => {
    const k = dayKey(t)
    if (!map.has(k)) map.set(k, [])
    map.get(k).push(t)
  })
  const sort = list => list.sort((a, b) => (a.done - b.done) || a.to.localeCompare(b.to) || (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0))
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, items]) => ({ day, items: sort(items) }))
}

function dayExtra(day) {
  if (state.tab === 'done') return ''
  const d = today()
  if (day < d) return '<span class="extra error">po terminie</span>'
  if (day !== d) return ''
  const all = state.tasks.filter(t => inScope(t) && t.from <= d && t.to >= d)
  if (!all.length) return ''
  return `<span class="extra">${all.filter(t => t.done).length}/${all.length} zrobione</span>`
}

function taskCard(t) {
  const look = lookOf(t)
  const thumbs = (t.thumbs || []).slice(0, 3)
  const more = (t.photoCount || 0) - thumbs.length
  const sub = isOnlyMine(t) && t.note ? esc(t.note) : `${avatarStack(assigneePeople(t), 18)}<span>${esc(whoText(t))}</span>`
  const meta = [
    t.from !== t.to ? `<span class="mi">${icon('cal')}${status(t) === 'active' ? `do ${plDay(t.to)}` : `${plDay(t.from)} – ${plDay(t.to)}`}</span>` : '',
    t.photoCount ? `<span class="mi">${icon('camera')}${t.photoCount}</span>` : '',
    t.note && !isOnlyMine(t) ? `<span class="mi">${icon('note')}Opis</span>` : ''
  ].join('')
  return `<article class="tcard${t.done ? ' done' : ''}${state.justDone === t.id ? ' pop' : ''}" data-id="${t.id}">
    <span class="bar" style="background:${look.c}"></span>
    <div class="tbody">
      <h3>${esc(t.title)}</h3>
      <p class="sub">${sub}</p>
      <div class="meta">${pill(look.label, look.c)}${meta}</div>
      ${thumbs.length ? `<div class="thumbs">${thumbs.map(x => `<img src="${x.data}" alt="">`).join('')}${more > 0 ? `<span class="more">+${more}</span>` : ''}</div>` : ''}
    </div>
    <button class="tcheck" data-check="${t.id}" ${canCheck(t) ? '' : 'disabled'} aria-label="${t.done ? 'Cofnij zrobione' : 'Oznacz jako zrobione'}">${icon('check')}</button>
  </article>`
}

function emptyState(ic, title, sub) {
  return `<div class="empty"><span class="empty-ic">${icon(ic)}</span><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div>`
}

function listView() {
  const gs = groups()
  const chips = []
  if (state.tab !== 'done') chips.push(`<button class="fchip${state.onlyOpen ? ' on' : ''}" id="only-open">${state.onlyOpen ? icon('check') : ''}Tylko niezrobione</button>`)
  if (state.tab === 'all' || state.tab === 'done') {
    chips.push(`<button class="fchip${!state.person ? ' on' : ''}" data-person="">Wszyscy</button>`)
    people().forEach(p => chips.push(`<button class="fchip av-chip${state.person === p.email ? ' on' : ''}" data-person="${esc(p.email)}">${avatar(p, 22)}${esc(p.email === myEmail() ? 'Ja' : p.first)}</button>`))
    chips.push(`<button class="fchip av-chip${state.person === 'none' ? ' on' : ''}" data-person="none">${avatarStack([], 22)}Bez przypisania</button>`)
  }
  const empty = state.tab === 'done' ? emptyState('history', 'Brak historii', 'Odhaczone taski pojawią się tutaj.')
    : state.tab === 'given' ? emptyState('send', 'Brak zleconych tasków', 'Taski dodane dla innych pojawią się tutaj.')
    : emptyState('taskAlt', 'Brak tasków', 'Wszystko zrobione. Nowy task dodasz przyciskiem na dole.')
  return `<div class="chips">${chips.join('')}</div>
    ${gs.length ? gs.map(g => `
      <div class="day"><h2>${prettyDay(g.day)}</h2><span class="badge">${g.items.length}</span>${dayExtra(g.day)}</div>
      <div class="cards">${g.items.map(taskCard).join('')}</div>`).join('') : empty}`
}

function settingRow(ic, title, sub, attrs = '', trailing = '', cls = '') {
  return `<button class="srow ${cls}" ${attrs}><span class="sic">${icon(ic)}</span><span class="stext"><strong>${title}</strong>${sub ? `<small>${sub}</small>` : ''}</span>${trailing}</button>`
}

function pushRow() {
  const s = state.push
  if (!s || s === 'error') return ''
  if (s === 'unsupported') return isIos && !isNative && !isStandalone
    ? settingRow('inbox', 'Powiadomienia', 'Na iPhonie działają po dodaniu Taski do ekranu początkowego', 'disabled')
    : ''
  const sub = s === 'granted' ? 'Włączone: nowe taski, zrobione, przełożone'
    : s === 'denied' ? `Zablokowane. Zezwól w ustawieniach ${isNative ? 'telefonu' : 'przeglądarki'}`
    : 'Dotknij, aby włączyć'
  return settingRow('inbox', 'Powiadomienia', sub, `id="s-push"${s === 'prompt' ? '' : ' disabled'}`)
}

function settingsView() {
  const me = personByEmail(myEmail())
  return `<div class="card profile">
      ${avatar({ ...me, photo: me.photo || state.me.photoURL || '' }, 52)}
      <div><h3>${esc(state.me.displayName || me.name)}</h3><p>${esc(state.me.email)}</p></div>
    </div>
    <p class="slabel">Osoby w grupie</p>
    <div class="card">
      ${people().map(p => `<div class="prow">${avatar(p, 40)}<span class="stext"><strong>${esc(p.name)}</strong><small>${esc(p.email)}${p.uid ? '' : ', jeszcze bez logowania'}</small></span>
        ${p.email !== myEmail() ? `<button class="ibtn" data-rm="${esc(p.email)}" aria-label="Usuń ${esc(p.email)}">${icon('trash')}</button>` : ''}</div>`).join('')}
      <form class="add-member" id="s-form">
        <input id="s-email" type="email" placeholder="Gmail osoby, np. kolega@gmail.com" autocomplete="off" value="${esc(state.draftEmail)}">
        <button class="btn tonal" type="submit">Dodaj</button>
      </form>
    </div>
    <p class="hint">Dodana osoba od razu pojawia się przy przydzielaniu tasków. Widzi je po zalogowaniu tym kontem Google.</p>
    <p class="slabel">Konto</p>
    <div class="card">
      ${pushRow()}
      ${settingRow('update', 'Aktualizacje', state.update ? `Dostępna wersja ${state.update.latest}` : 'Masz najnowszą wersję', 'id="s-upd"')}
      ${settingRow('logout', 'Wyloguj', '', 'id="s-out"')}
      ${settingRow('info', `Taski ${appVersion}`, isNative ? 'Android' : 'Wersja w przeglądarce', 'disabled')}
    </div>`
}

function renderMain() {
  const me = personByEmail(myEmail())
  const tab = TABS.find(t => t[0] === state.tab)
  root.innerHTML = `<div class="screen main">
    <header class="hdr">
      <div><p>${greeting()}, ${esc(me.first)}</p><h1>${tab[3]}</h1></div>
      <button class="ibtn" id="refresh" aria-label="Odśwież">${icon('refresh')}</button>
    </header>
    ${state.update && state.tab !== 'settings' ? `<button class="card update" id="upd"><span class="sic">${icon('update')}</span><span class="stext"><strong>Nowa wersja ${state.update.latest}</strong><small>${state.update.url ? 'Dotknij, aby zaktualizować' : 'Dotknij, aby odświeżyć stronę'}</small></span></button>` : ''}
    <main class="content">${state.tab === 'settings' ? settingsView() : listView()}</main>
    ${state.tab === 'settings' ? '' : `<button class="efab" id="add">${icon('plus')}<span>Dodaj task</span></button>`}
    <nav class="navbar">${TABS.map(([k, l, ic]) => `<button data-tab="${k}" class="${state.tab === k ? 'on' : ''}"><span class="ind">${icon(ic)}</span><span>${l}</span></button>`).join('')}</nav>
  </div>`

  state.justDone = null
  $$('[data-tab]').forEach(b => b.onclick = () => { state.tab = b.dataset.tab; window.scrollTo(0, 0); render() })
  $$('[data-person]').forEach(b => b.onclick = () => { state.person = b.dataset.person || null; render() })
  $$('.tcard').forEach(c => c.onclick = e => { if (!e.target.closest('.tcheck')) go({ name: 'detail', id: c.dataset.id }) })
  $$('[data-check]').forEach(b => b.onclick = () => toggleDone(b.dataset.check))
  const only = $('#only-open')
  if (only) only.onclick = () => { state.onlyOpen = !state.onlyOpen; render() }
  const add = $('#add')
  if (add) add.onclick = () => go({ name: 'edit', id: null })
  $('#refresh').onclick = refresh
  const upd = $('#upd')
  if (upd) upd.onclick = openUpdate
  if (state.tab === 'settings') bindSettings()
  maybeInstallTip()
}

function bindSettings() {
  $$('[data-rm]').forEach(b => b.onclick = () => {
    if (confirm(`Usunąć ${b.dataset.rm} z grupy?`)) removeMember(state.members.find(e => e.toLowerCase() === b.dataset.rm) || b.dataset.rm)
  })
  const input = $('#s-email')
  input.oninput = () => { state.draftEmail = input.value }
  $('#s-form').onsubmit = async e => {
    e.preventDefault()
    const v = input.value.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { toast('Wpisz pełny adres e-mail'); return }
    if (state.members.some(x => x.toLowerCase() === v)) { toast('Ta osoba już jest w grupie'); return }
    state.draftEmail = ''
    await addMember(v)
    toast('Dodano do grupy')
  }
  $('#s-upd').onclick = async () => { await refresh(); if (state.update) openUpdate(); else toast('Masz najnowszą wersję') }
  const push = $('#s-push')
  if (push) push.onclick = async () => {
    state.push = await initPush(state.me, true)
    render()
    if (state.push === 'granted') toast('Powiadomienia włączone')
  }
  $('#s-out').onclick = async () => { await stopPush(); logout() }
}

function openUpdate() {
  if (state.update) showUpdateDialog(state.update)
}

function topbar(title, extra = '') {
  return `<header class="topbar"><button class="ibtn" id="back" aria-label="Wstecz">${icon('back')}</button><h1>${title}</h1>${extra}</header>`
}

function renderDetail(id) {
  const t = state.tasks.find(x => x.id === id)
  if (!t) return back()
  const look = lookOf(t)
  const mine = t.createdBy === state.me.uid
  const doneAt = t.doneAt?.toDate?.()
  const line = (ic, html) => `<div class="hline">${ic}<span>${html}</span></div>`
  root.innerHTML = `<div class="screen detail">
    ${topbar('Task')}
    <main class="content">
      <section class="hero">
        ${pill(look.label, '#FFFFFF')}
        <h2>${esc(t.title)}</h2>
        ${t.note ? `<p class="hnote">${esc(t.note)}</p>` : ''}
        ${line(icon('cal'), t.from === t.to ? prettyDay(t.from) : `${prettyDay(t.from)} do ${plDay(t.to)}`)}
        ${line(icon('group'), esc(whoText(t)))}
        ${line(icon('user'), t.createdBy === state.me.uid ? 'Dodane przez Ciebie' : `Dodane przez ${esc(t.createdByName)}`)}
        ${t.postponed ? line(icon('clock'), esc(postponeText(t))) : ''}
        ${t.done ? line(icon('taskAlt'), `Zrobione przez ${esc(t.doneByName)}${doneAt ? `, ${doneAt.toLocaleString('pl-PL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}`) : ''}
      </section>
      ${t.done ? `<div class="card ok"><span class="sic">${icon('taskAlt')}</span><span>To zadanie jest już zrobione.</span></div>` : ''}
      ${isOpen(t) && !t.done ? `<div class="card take"><span class="sic">${icon('hand')}</span><span class="stext"><strong>Nikt tego jeszcze nie wziął</strong><small>Weź task, żeby był tylko Twój.</small></span><button class="btn tonal" id="d-take">Biorę to</button></div>` : ''}
      <p class="slabel">Zdjęcia${t.photoCount ? ` · ${t.photoCount}` : ''}</p>
      <div class="card photos">
        <div class="pgrid" id="d-photos"></div>
        <label class="padd">${icon('addPhoto')}<span>Dodaj zdjęcia</span><input type="file" id="d-file" accept="image/*" multiple hidden></label>
      </div>
      <p class="slabel">Akcje</p>
      <div class="card">
        ${canCheck(t) && !t.done ? settingRow('clock', 'Nie dam rady', 'Przełóż na inny dzień albo oddaj innym', 'id="d-cant"') : ''}
        ${mine ? settingRow('edit', 'Edytuj', 'Zmień nazwę, termin albo osoby', 'id="d-edit"') : ''}
        ${mine ? settingRow('trash', 'Usuń task', 'Razem ze zdjęciami', 'id="d-del"', '', 'danger') : ''}
        ${!mine && !(canCheck(t) && !t.done) ? settingRow('info', 'Tylko podgląd', 'Ten task należy do innej osoby', 'disabled') : ''}
      </div>
    </main>
    ${canCheck(t) ? `<div class="bottombar"><button class="btn big${t.done ? ' tonal' : ''}" id="d-done">${icon(t.done ? 'refresh' : 'taskAlt')}<span>${t.done ? 'Cofnij zrobione' : 'Oznacz jako zrobione'}</span></button></div>` : ''}
  </div>`

  $('#back').onclick = back
  state.detailUnsub?.()
  state.detailUnsub = watchPhotos(id, photos => {
    const box = $('#d-photos')
    if (!box) return
    box.innerHTML = photos.map(ph => `<div class="ph"><img src="${ph.data}" alt="">
      ${ph.by === state.me.uid || mine ? `<button class="x" data-del="${ph.id}" aria-label="Usuń zdjęcie">${icon('x')}</button>` : ''}</div>`).join('')
    $$('.ph img', box).forEach(img => img.onclick = () => viewer(img.src))
    $$('[data-del]', box).forEach(b => b.onclick = () => {
      const cur = state.tasks.find(x => x.id === id)
      if (confirm('Usunąć to zdjęcie?')) deletePhoto(id, b.dataset.del, cur?.thumbs || [])
    })
  })
  const take = $('#d-take')
  if (take) take.onclick = async () => {
    const e = myEmail()
    await updateTask(id, { assignees: [e], assigneeEmail: e, assignee: state.me.uid, editedBy: e })
    toast('Task jest teraz Twój')
  }
  const file = $('#d-file')
  file.onchange = async () => {
    const items = await compressAll(file.files)
    file.value = ''
    const cur = state.tasks.find(x => x.id === id)
    await addPhotos(id, items, state.me, (cur?.thumbs || []).length)
    toast(items.length === 1 ? 'Dodano zdjęcie' : `Dodano zdjęcia (${items.length})`)
  }
  const done = $('#d-done')
  if (done) done.onclick = async () => { const wasDone = t.done; await toggleDone(id); if (!wasDone) back() }
  const cant = $('#d-cant')
  if (cant) cant.onclick = () => openPostpone(t)
  const edit = $('#d-edit')
  if (edit) edit.onclick = () => go({ name: 'edit', id })
  const del = $('#d-del')
  if (del) del.onclick = async () => {
    if (!confirm('Usunąć ten task razem ze zdjęciami?')) return
    back()
    await deleteTask(id)
    toast('Usunięto task')
  }
}

function whenFor(from, to) {
  const t = today()
  for (const n of [0, 1, 2]) if (from === addDays(t, n) && to === from) return String(n)
  return 'custom'
}

function renderEditor(id) {
  const task = id ? state.tasks.find(x => x.id === id) : null
  const list = people()
  const t = task || { title: '', note: '', from: addDays(today(), 1), to: addDays(today(), 1), assignees: [myEmail()] }
  const who = new Set(assigneesOf(t))
  let when = whenFor(t.from, t.to)
  let photos = []
  root.innerHTML = `<div class="screen editor">
    ${topbar(task ? 'Edytuj task' : 'Nowy task')}
    <main class="content">
      <label class="field"><span>Co trzeba zrobić?</span><input id="e-title" value="${esc(t.title)}" placeholder="np. Kup mleko i chleb" autocomplete="off" enterkeyhint="done"></label>
      <p class="slabel">Kiedy</p>
      <div class="chips wrap">
        <button class="fchip" data-when="0">Dziś</button>
        <button class="fchip" data-when="1">Jutro</button>
        <button class="fchip" data-when="2">Pojutrze</button>
        <button class="fchip" data-when="custom">${icon('cal')}Inny termin</button>
      </div>
      <div class="range" id="e-range" hidden>
        <label class="field"><span>Od</span><input type="date" id="e-from" value="${t.from}"></label>
        <label class="field"><span>Do</span><input type="date" id="e-to" value="${t.to}"></label>
      </div>
      <p class="slabel">Kto robi · można kilka osób</p>
      <div class="chips wrap">
        ${list.map(p => `<button class="fchip av-chip" data-who="${esc(p.email)}">${avatar(p, 24)}${esc(p.email === myEmail() ? 'Ja' : p.first)}</button>`).join('')}
        ${list.length > 1 ? '<button class="fchip" data-who-all>Wszyscy</button>' : ''}
        <button class="fchip av-chip" data-who-any>${avatarStack([], 24)}Ktokolwiek</button>
      </div>
      <p class="slabel">Opis</p>
      <label class="field"><textarea id="e-note" rows="3" placeholder="Szczegóły, np. gdzie, ile, jaka marka">${esc(t.note)}</textarea></label>
      ${task ? '' : `<p class="slabel">Zdjęcia</p>
      <div class="card photos"><div class="pgrid" id="e-photos"></div>
        <label class="padd">${icon('addPhoto')}<span>Dodaj zdjęcia</span><input type="file" id="e-file" accept="image/*" multiple hidden></label></div>`}
    </main>
    <div class="bottombar"><button class="btn big" id="e-save">${icon(task ? 'check' : 'plus')}<span>${task ? 'Zapisz zmiany' : 'Dodaj task'}</span></button></div>
  </div>`

  $('#back').onclick = back
  const title = $('#e-title')
  const from = $('#e-from')
  const to = $('#e-to')
  const paintWhen = () => {
    $$('[data-when]').forEach(b => b.classList.toggle('on', b.dataset.when === when))
    $('#e-range').hidden = when !== 'custom'
    if (when !== 'custom') from.value = to.value = addDays(today(), Number(when))
  }
  const paintWho = () => {
    $$('[data-who]').forEach(b => b.classList.toggle('on', who.has(b.dataset.who)))
    $('[data-who-any]').classList.toggle('on', who.size === 0)
    const all = $('[data-who-all]')
    if (all) all.classList.toggle('on', list.every(p => who.has(p.email)))
  }
  paintWhen()
  paintWho()
  $$('[data-when]').forEach(b => b.onclick = () => { when = b.dataset.when; paintWhen() })
  $$('[data-who]').forEach(b => b.onclick = () => { who.has(b.dataset.who) ? who.delete(b.dataset.who) : who.add(b.dataset.who); paintWho() })
  $('[data-who-any]').onclick = () => { who.clear(); paintWho() }
  const whoAll = $('[data-who-all]')
  if (whoAll) whoAll.onclick = () => { list.forEach(p => who.add(p.email)); paintWho() }
  from.onchange = () => { if (to.value < from.value) to.value = from.value }
  const file = $('#e-file')
  if (file) file.onchange = async () => {
    photos = photos.concat(await compressAll(file.files))
    file.value = ''
    $('#e-photos').innerHTML = photos.map(p => `<div class="ph"><img src="${p.thumb}" alt=""></div>`).join('')
  }

  const save = async () => {
    const data = {
      title: title.value.trim(),
      note: $('#e-note').value.trim(),
      from: from.value,
      to: to.value,
      assignees: people().map(p => p.email).filter(e => who.has(e))
    }
    data.assigneeEmail = data.assignees[0] || null
    data.assignee = people().find(p => p.email === data.assigneeEmail)?.uid || null
    if (!data.title) { title.focus(); title.closest('.field').classList.add('error'); toast('Wpisz, co trzeba zrobić'); return }
    if (!data.from || !data.to || data.to < data.from) { toast('Sprawdź daty: „do” nie może być przed „od”'); return }
    const btn = $('#e-save')
    btn.disabled = true
    btn.lastElementChild.textContent = 'Zapisuję…'
    try {
      if (task) await updateTask(task.id, { ...data, editedBy: myEmail() })
      else await createTask(data, photos, state.me)
      task ? go({ name: 'detail', id: task.id }) : back()
      toast(task ? 'Zapisano zmiany' : 'Dodano task')
    } catch (err) {
      toast('Nie udało się zapisać: ' + err.message)
      btn.disabled = false
      btn.lastElementChild.textContent = task ? 'Zapisz zmiany' : 'Dodaj task'
    }
  }
  $('#e-save').onclick = save
  title.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save() } }
  title.oninput = () => title.closest('.field').classList.remove('error')
  if (!task) setTimeout(() => title.focus(), 80)
}

function postponeText(t) {
  const p = t.postponed
  const what = p.released ? 'Oddane innym' : `Przełożone z ${plDay(p.prevFrom)}`
  const who = p.byEmail === myEmail() ? 'Ty' : p.byName
  return `${what}. Kto: ${who}.${p.reason ? ` Powód: ${p.reason}` : ''}`
}

function dialog(html) {
  const m = document.createElement('div')
  m.className = 'scrim'
  m.innerHTML = `<div class="dialog" role="dialog" aria-modal="true">${html}</div>`
  m.close = () => m.remove()
  m.onclick = e => { if (e.target === m) m.close() }
  document.body.append(m)
  return m
}

function openPostpone(t) {
  const len = daysBetween(t.from, t.to)
  let target = null
  const m = dialog(`
    <span class="dic">${icon('clock')}</span>
    <h2>Nie dam rady</h2>
    <p class="dsub">${esc(t.title)}</p>
    <label class="field"><span>Powód (opcjonalnie)</span><textarea id="c-reason" rows="2" placeholder="np. auto w warsztacie"></textarea></label>
    <p class="slabel">Przełóż na</p>
    <div class="chips wrap">
      <button class="fchip" data-shift="1">Jutro</button>
      <button class="fchip" data-shift="2">Pojutrze</button>
      <button class="fchip" data-shift="7">Za tydzień</button>
      <button class="fchip" data-shift="custom">${icon('cal')}Inny dzień</button>
    </div>
    <label class="field" id="c-range" hidden><span>Nowa data</span><input type="date" id="c-date" min="${today()}"></label>
    <div class="dactions">
      ${isOpen(t) ? '' : '<button class="btn text" id="c-release">Oddaj innym</button>'}
      <span class="grow"></span>
      <button class="btn text" id="c-cancel">Anuluj</button>
      <button class="btn" id="c-save" disabled>Przełóż</button>
    </div>`)
  const save = $('#c-save', m)
  const date = $('#c-date', m)
  const reason = () => $('#c-reason', m).value.trim()
  $$('[data-shift]', m).forEach(b => b.onclick = () => {
    const v = b.dataset.shift
    $$('[data-shift]', m).forEach(x => x.classList.toggle('on', x === b))
    $('#c-range', m).hidden = v !== 'custom'
    target = v === 'custom' ? (date.value || null) : addDays(today(), Number(v))
    save.disabled = !target
  })
  date.onchange = () => { target = date.value || null; save.disabled = !target }
  $('#c-cancel', m).onclick = m.close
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
  v.innerHTML = `<img src="${src}" alt=""><button class="ibtn" aria-label="Zamknij">${icon('x')}</button>`
  v.onclick = () => v.remove()
  document.body.append(v)
}

async function toggleDone(id) {
  const t = state.tasks.find(x => x.id === id)
  if (!t || !canCheck(t)) return
  if (!t.done) state.justDone = id
  await setDone(id, !t.done, state.me)
  toast(t.done ? 'Przywrócono task' : 'Zrobione')
}

function go(screen) {
  if (state.screen.name === 'detail' && screen.name !== 'detail') { state.detailUnsub?.(); state.detailUnsub = null }
  state.screen = screen
  window.scrollTo(0, 0)
  render(true)
}

function back() {
  const s = state.screen
  if (s.name === 'edit' && s.id) return go({ name: 'detail', id: s.id })
  go({ name: 'main' })
}

function render(force = false) {
  if (!state.me) return
  const s = state.screen
  if (s.name === 'edit') { if (force) renderEditor(s.id); return }
  if (s.name === 'detail') return renderDetail(s.id)
  const y = window.scrollY
  renderMain()
  if (!force) window.scrollTo(0, y)
}

async function refresh() {
  state.update = await checkUpdate()
  render()
  promptUpdate(state.update)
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

const inApp = /FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly/i.test(navigator.userAgent)
const isAndroid = /Android/i.test(navigator.userAgent)

const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
let installTipShown = false

function installTipOff() {
  try { return localStorage.getItem('taski-install-tip') === 'off' } catch { return false }
}

function maybeInstallTip() {
  if (installTipShown || isNative || inApp || !isIos || isStandalone || installTipOff()) return
  installTipShown = true
  const m = dialog(`
    <span class="dic">${icon('addHome')}</span>
    <h2>Dodaj Taski do ekranu</h2>
    <p class="dsub">Z ikony na ekranie początkowym Taski otwiera się jak zwykła apka.</p>
    <ol class="steps">
      <li>Dotknij ${icon('share')} <b>Udostępnij</b> przy pasku adresu albo w menu ⋯</li>
      <li>Wybierz <b>Do ekranu początkowego</b></li>
      <li>Dotknij <b>Dodaj</b></li>
    </ol>
    <p class="dsub">W apce z ekranu zaloguj się jeszcze raz, to osobne okno od Safari.</p>
    <label class="check"><input type="checkbox" id="i-off"><span>Nie pokazuj więcej</span></label>
    <div class="dactions"><button class="btn" id="i-ok">OK</button></div>`)
  m.close = () => {
    if ($('#i-off', m).checked) try { localStorage.setItem('taski-install-tip', 'off') } catch {}
    m.remove()
  }
  $('#i-ok', m).onclick = m.close
}

function inAppScreen() {
  const url = location.href.split('#')[0]
  root.innerHTML = `<div class="login">
    <span class="empty-ic big">${icon('taskAlt')}</span>
    <h1>Taski</h1>
    <p>Otwórz Taski w ${isAndroid ? 'Chrome' : 'Safari'}. Logowanie Google nie działa w przeglądarce Messengera ani Instagrama.</p>
    ${isAndroid ? `<a class="btn big" href="intent://${url.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end">${icon('send')}<span>Otwórz w Chrome</span></a>` : ''}
    <button class="btn big${isAndroid ? ' outline' : ''}" id="copy">${icon('note')}<span>Kopiuj link</span></button>
    <p class="hint">Albo dotknij ⋯ u góry i wybierz otwieranie w przeglądarce.</p>
  </div>`
  $('#copy').onclick = async () => {
    try { await navigator.clipboard.writeText(url); toast(`Skopiowano. Wklej w ${isAndroid ? 'Chrome' : 'Safari'}`) } catch { prompt('Skopiuj link:', url) }
  }
}

function loginScreen(msg = '') {
  if (inApp && !isNative) return inAppScreen()
  root.innerHTML = `<div class="login">
    <span class="empty-ic big">${icon('taskAlt')}</span>
    <h1>Taski</h1>
    <p>Wspólna lista rzeczy do zrobienia. Ty dodajesz, ktoś odhacza.</p>
    ${msg ? `<p class="err">${msg}</p>` : ''}
    <button class="btn big outline" id="login">${googleLogo}<span>Zaloguj przez Google</span></button>
  </div>`
  $('#login').onclick = async () => {
    try { await login() } catch (e) { loginScreen('Logowanie nieudane: ' + esc(e.message)) }
  }
  maybeInstallTip()
}

function deniedScreen(email) {
  root.innerHTML = `<div class="login">
    <span class="empty-ic big error">${icon('user')}</span>
    <h1>Brak dostępu</h1>
    <p>Konta <b>${esc(email)}</b> nie ma w grupie. Poproś kogoś z grupy, żeby dodał ten e-mail w ustawieniach.</p>
    <button class="btn big outline" id="out">${icon('logout')}<span>Zaloguj innym kontem</span></button>
  </div>`
  $('#out').onclick = logout
}

onUser(async user => {
  state.subs.forEach(u => u())
  state.subs = []
  state.me = user
  state.screen = { name: 'main' }
  if (!user) return loginScreen()
  root.innerHTML = '<div class="loading"></div>'
  if (!(await ensureMember(user))) return deniedScreen(user.email)
  state.subs.push(
    watchUsers(u => { state.users = u; migrate(); render() }),
    watchTasks(t => { state.tasks = t; migrate(); render(); openPending() }),
    watchMembers(e => { state.members = e; render() })
  )
  refresh()
  initPush(user, isNative).then(s => { state.push = s; if (state.tab === 'settings') render() })
})

function openPending() {
  const id = state.openTask
  if (!id || !state.me || !state.tasks.some(t => t.id === id)) return
  state.openTask = null
  document.querySelectorAll('.scrim, .viewer').forEach(el => el.remove())
  go({ name: 'detail', id })
}

onPushOpen(id => { state.openTask = id; openPending() })
onPushReceived(n => { if (n.title) toast(n.body ? `${n.title}: ${n.body}` : n.title) })

if (isNative) {
  initUpdater()
  App.addListener('resume', refresh)
  App.addListener('backButton', () => {
    if ($('.viewer')) return $('.viewer').remove()
    const s = $('.scrim')
    if (s) return s.close ? s.close() : s.remove()
    if (state.screen.name !== 'main') return back()
    if (state.tab !== 'mine') { state.tab = 'mine'; return render(true) }
    App.exitApp()
  })
}
