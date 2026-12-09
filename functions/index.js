import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { getMessaging } from 'firebase-admin/messaging'
import { onDocumentWritten } from 'firebase-functions/v2/firestore'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { defineString } from 'firebase-functions/params'

initializeApp()
const db = getFirestore()
const region = defineString('REGION', { default: 'europe-west1' })

const WEB_URL = 'https://regov124356.github.io/TasksApp/'
const DEAD = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument'])

const lower = e => String(e || '').toLowerCase()
const list = a => Array.isArray(a) ? a.map(lower) : null
const first = n => String(n || 'Ktoś').split(' ')[0]
const day = s => s ? `${s.slice(8, 10)}.${s.slice(5, 7)}` : ''

async function emailOf(uid) {
  if (!uid) return ''
  const u = await db.doc(`users/${uid}`).get()
  return lower(u.get('email'))
}

async function members() {
  const m = await db.doc('config/members').get()
  return (m.get('emails') || []).map(lower)
}

function events(before, after, all, creator) {
  const out = []
  const title = after.title || 'Task'
  const assignees = list(after.assignees) || []

  if (!before) {
    out.push({
      to: assignees.length ? assignees : all,
      skip: [creator],
      title: `Nowy task od ${first(after.createdByName)}`,
      body: title
    })
    return out
  }

  if (!before.done && after.done && after.doneBy !== after.createdBy) {
    out.push({
      to: [creator],
      title: `Zrobione: ${title}`,
      body: `Odhaczone przez ${after.doneByName || 'kogoś z grupy'}`
    })
  }

  const p = after.postponed
  const released = p?.at && p.at !== before.postponed?.at && p.released
  if (p?.at && p.at !== before.postponed?.at) {
    const reason = p.reason ? ` Powód: ${p.reason}` : ''
    out.push(p.released
      ? { to: all, skip: [lower(p.byEmail)], title: 'Task do wzięcia', body: `${first(p.byName)} nie da rady: ${title}.${reason}` }
      : { to: [creator, ...assignees], skip: [lower(p.byEmail)], title: 'Task przełożony', body: `${title} na ${day(after.from)}, ${first(p.byName)}.${reason}` })
  }

  const was = list(before.assignees)
  if (was && !released) {
    const added = assignees.filter(e => !was.includes(e))
    if (added.length) {
      out.push({ to: added, skip: [lower(after.editedBy)], title: 'Nowy task dla Ciebie', body: title })
    }
  }
  return out
}

async function tokensFor(emails) {
  const found = []
  for (let i = 0; i < emails.length; i += 30) {
    const snap = await db.collection('tokens').where('email', 'in', emails.slice(i, i + 30)).get()
    snap.forEach(d => found.push({ ref: d.ref, token: d.get('token') }))
  }
  return found
}

async function send(ev, taskId = '', channel = 'news') {
  const skip = new Set((ev.skip || []).filter(Boolean))
  const to = [...new Set(ev.to.filter(e => e && !skip.has(e)))]
  if (!to.length) return
  const tokens = (await tokensFor(to)).filter(t => t.token)
  if (!tokens.length) return
  const res = await getMessaging().sendEachForMulticast({
    tokens: tokens.map(t => t.token),
    notification: { title: ev.title, body: ev.body },
    data: { taskId },
    android: { priority: 'high', notification: { channelId: channel, tag: taskId ? `task-${taskId}` : 'daily' } },
    webpush: { fcmOptions: { link: taskId ? `${WEB_URL}?task=${taskId}` : WEB_URL } }
  })
  await Promise.all(res.responses.map((r, i) =>
    !r.success && DEAD.has(r.error?.code) ? tokens[i].ref.delete() : null))
}

export const taskNotify = onDocumentWritten({ document: 'tasks/{id}', region }, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null
  const after = event.data?.after?.exists ? event.data.after.data() : null
  if (!after) return
  const creator = lower(after.createdByEmail) || await emailOf(after.createdBy)
  const evs = events(before, after, await members(), creator)
  for (const ev of evs) await send(ev, event.params.id)
})

const warsawDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date())

function countTasks(n) {
  if (n === 1) return 'Masz task na dziś'
  const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
  return `Masz ${n} ${few ? 'taski' : 'tasków'} na dziś`
}

export const dailyReminder = onSchedule({ schedule: '0 12 * * *', timeZone: 'Europe/Warsaw', region }, async () => {
  const today = warsawDay()
  const snap = await db.collection('tasks').where('done', '==', false).get()
  const open = snap.docs.filter(d => d.get('from') <= today && d.get('to') >= today)
  for (const email of await members()) {
    const mine = open.filter(d => {
      const a = list(d.get('assignees'))
      return a ? a.length === 0 || a.includes(email) : lower(d.get('assigneeEmail')) === email
    })
    if (!mine.length) continue
    const ev = { to: [email], title: countTasks(mine.length), body: mine.map(d => d.get('title')).join(', ') }
    await send(ev, mine.length === 1 ? mine[0].id : '', 'tasks')
  }
})
