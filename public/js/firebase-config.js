import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.3.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  browserLocalPersistence,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut
} from 'https://www.gstatic.com/firebasejs/11.3.0/firebase-auth.js';
import { getAnalytics } from 'https://www.gstatic.com/firebasejs/11.3.0/firebase-analytics.js';

const firebaseConfig = {
  apiKey: 'AIzaSyDbj_huUrS7KMIiyGeSN-XfmunUVhP6JkA',
  authDomain: 'collect-pro-7b55d.firebaseapp.com',
  projectId: 'collect-pro-7b55d',
  storageBucket: 'collect-pro-7b55d.firebasestorage.app',
  messagingSenderId: '679444277849',
  appId: '1:679444277849:web:e337149ed7f25ca7701f48',
  measurementId: 'G-EBWQJ4EYS3'
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

try {
  getAnalytics(app);
} catch {
  // Ignore analytics errors if blocked by browser privacy extensions
}

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

export const persistenceReady = setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Could not explicitly set local persistence:', err);
});

export async function resolvePendingRedirect() {
  await persistenceReady;
  try {
    return await getRedirectResult(auth);
  } catch (err) {
    throw err;
  }
}

export async function signInWithGooglePopup() {
  await persistenceReady;
  return signInWithPopup(auth, provider);
}

export async function signInWithGoogleRedirect() {
  await persistenceReady;
  return signInWithRedirect(auth, provider);
}

export async function signOutAdmin() {
  return signOut(auth);
}

export function subscribeAuthState(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function getActiveIdToken(forceRefresh = false) {
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken(forceRefresh);
}
