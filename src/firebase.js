import { initializeApp } from 'firebase/app'
import { Capacitor } from '@capacitor/core'
import {
  getAuth, initializeAuth, indexedDBLocalPersistence, GoogleAuthProvider,
  signInWithPopup, signInWithCredential, signOut, onAuthStateChanged
} from 'firebase/auth'
import { initializeFirestore, persistentLocalCache } from 'firebase/firestore'
import { FirebaseAuthentication } from '@capacitor-firebase/authentication'
import { firebaseConfig } from './firebase-config.js'

export const isNative = Capacitor.isNativePlatform()
export const app = initializeApp(firebaseConfig)
export const auth = isNative
  ? initializeAuth(app, { persistence: indexedDBLocalPersistence })
  : getAuth(app)
export const db = initializeFirestore(app, { localCache: persistentLocalCache() })

export async function login() {
  if (isNative) {
    const r = await FirebaseAuthentication.signInWithGoogle()
    await signInWithCredential(auth, GoogleAuthProvider.credential(r.credential?.idToken))
  } else {
    await signInWithPopup(auth, new GoogleAuthProvider())
  }
}

export async function logout() {
  if (isNative) await FirebaseAuthentication.signOut()
  await signOut(auth)
}

export const onUser = cb => onAuthStateChanged(auth, cb)
