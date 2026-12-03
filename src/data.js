import {
  collection, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, getDocs,
  onSnapshot, query, orderBy, serverTimestamp, increment, arrayUnion, arrayRemove, writeBatch
} from 'firebase/firestore'
import { db } from './firebase.js'

const membersRef = doc(db, 'config', 'members')
const MAX_THUMBS = 3

export async function ensureMember(user) {
  try {
    const snap = await getDoc(membersRef)
    if (!snap.exists()) {
      await setDoc(membersRef, { emails: [user.email] })
    }
  } catch (e) {
    if (e.code === 'permission-denied') return false
    throw e
  }
  await setDoc(doc(db, 'users', user.uid), {
    name: user.displayName || user.email,
    email: user.email.toLowerCase(),
    photo: user.photoURL || ''
  }, { merge: true })
  return true
}

export const watchMembers = cb => onSnapshot(membersRef, s => cb(s.data()?.emails || []))
export const addMember = email => updateDoc(membersRef, { emails: arrayUnion(email.trim().toLowerCase()) })
export const removeMember = email => updateDoc(membersRef, { emails: arrayRemove(email) })

export const watchUsers = cb =>
  onSnapshot(collection(db, 'users'), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))))

export const watchTasks = cb =>
  onSnapshot(query(collection(db, 'tasks'), orderBy('from')), s =>
    cb(s.docs.map(d => ({ id: d.id, ...d.data() }))))

export async function createTask(data, photos, me) {
  const ref = await addDoc(collection(db, 'tasks'), {
    ...data,
    createdBy: me.uid,
    createdByName: me.displayName || me.email,
    createdAt: serverTimestamp(),
    done: false,
    photoCount: 0,
    thumbs: []
  })
  await addPhotos(ref.id, photos, me, 0)
  return ref.id
}

export const updateTask = (id, data) => updateDoc(doc(db, 'tasks', id), data)

export function postponeTask(id, t, me, { from, to, reason, release }) {
  const postponed = {
    byEmail: me.email.toLowerCase(),
    byName: me.displayName || me.email,
    reason: reason || '',
    prevFrom: t.from,
    prevTo: t.to,
    released: !!release,
    at: new Date().toISOString()
  }
  const data = release
    ? { postponed, assignees: [], assigneeEmail: null, assignee: null }
    : { postponed, from, to, postponeCount: increment(1) }
  return updateDoc(doc(db, 'tasks', id), data)
}

export const setDone = (id, done, me) => updateDoc(doc(db, 'tasks', id), done
  ? { done: true, doneAt: serverTimestamp(), doneBy: me.uid, doneByName: me.displayName || me.email }
  : { done: false, doneAt: null, doneBy: null, doneByName: null })

export async function deleteTask(id) {
  const photos = await getDocs(collection(db, 'tasks', id, 'photos'))
  const batch = writeBatch(db)
  photos.forEach(p => batch.delete(p.ref))
  await batch.commit()
  await deleteDoc(doc(db, 'tasks', id))
}

export async function addPhotos(taskId, items, me, thumbCount) {
  let thumbs = thumbCount
  for (const { full, thumb } of items) {
    const ref = await addDoc(collection(db, 'tasks', taskId, 'photos'), { data: full, by: me.uid, createdAt: serverTimestamp() })
    const update = { photoCount: increment(1) }
    if (thumbs < MAX_THUMBS) {
      update.thumbs = arrayUnion({ id: ref.id, data: thumb })
      thumbs++
    }
    await updateDoc(doc(db, 'tasks', taskId), update)
  }
}

export const watchPhotos = (taskId, cb) =>
  onSnapshot(query(collection(db, 'tasks', taskId, 'photos'), orderBy('createdAt')), s =>
    cb(s.docs.map(d => ({ id: d.id, ...d.data() }))))

export async function deletePhoto(taskId, photoId, thumbs = []) {
  await deleteDoc(doc(db, 'tasks', taskId, 'photos', photoId))
  const update = { photoCount: increment(-1) }
  const thumb = thumbs.find(t => t.id === photoId)
  if (thumb) update.thumbs = arrayRemove(thumb)
  await updateDoc(doc(db, 'tasks', taskId), update)
}
