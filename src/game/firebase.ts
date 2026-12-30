import { initializeApp, FirebaseApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  doc,
  Firestore,
  getDoc,
  getFirestore,
  setDoc,
} from 'firebase/firestore';
import { CompanyState, DeliveryContract } from '../types';

export interface CloudSavePayload {
  company: CompanyState;
  activeDelivery: DeliveryContract | null;
  fuelPct: number;
  tripKm: number;
  updatedAt: number;
  displayName?: string | null;
  email?: string | null;
}

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let googleProvider: GoogleAuthProvider | null = null;

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export function getCurrentUser(): User | null {
  return auth?.currentUser ?? null;
}

export async function signInWithGoogle(): Promise<User> {
  if (!auth || !googleProvider) {
    throw new Error('Firebase is not configured yet. Add VITE_FIREBASE_* env vars or play as Guest.');
  }
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

export async function loadCloudSave(uid: string): Promise<CloudSavePayload | null> {
  if (!db) return null;
  const ref = doc(db, 'playerSaves', uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data() as Partial<CloudSavePayload>;
  if (!data.company) return null;
  return {
    company: data.company,
    activeDelivery: data.activeDelivery ?? null,
    fuelPct: typeof data.fuelPct === 'number' ? data.fuelPct : 100,
    tripKm: typeof data.tripKm === 'number' ? data.tripKm : 0,
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
    displayName: data.displayName ?? null,
    email: data.email ?? null,
  };
}

export async function writeCloudSave(
  uid: string,
  payload: CloudSavePayload
): Promise<void> {
  if (!db) return;
  const ref = doc(db, 'playerSaves', uid);
  await setDoc(ref, payload, { merge: true });
}
