import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { getMessaging } from 'firebase-admin/messaging'
import { onDocumentWritten } from 'firebase-functions/v2/firestore'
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

async function send(ev, taskId) {
  const skip = new Set((ev.skip || []).filter(Boolean))
  const to = [...new Set(ev.to.filter(e => e && !skip.has(e)))]
  if (!to.length) return
  const tokens = (await tokensFor(to)).filter(t => t.token)
  if (!tokens.length) return
  const res = await getMessaging().sendEachForMulticast({
    tokens: tokens.map(t => t.token),
    notification: { title: ev.title, body: ev.body },
    data: { taskId },
    android: { priority: 'high', notification: { channelId: 'news', tag: `task-${taskId}` } },
    webpush: { fcmOptions: { link: `${WEB_URL}?task=${taskId}` } }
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
