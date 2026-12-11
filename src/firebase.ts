import type { FirebaseApp } from 'firebase/app';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Object.values(config).every(
  (value) => typeof value === 'string' && value.length > 0 && !value.startsWith('your-')
);

let app: FirebaseApp | null = null;

export async function getFirebaseServices() {
  if (!isFirebaseConfigured) throw new Error('Firebase is not configured.');

  const [appSdk, authSdk, databaseSdk] = await Promise.all([
    import('firebase/app'),
    import('firebase/auth'),
    import('firebase/database'),
  ]);
  app ??= appSdk.getApps().length > 0 ? appSdk.getApp() : appSdk.initializeApp(config);

  return {
    auth: authSdk.getAuth(app),
    authSdk,
    database: databaseSdk.getDatabase(app),
    databaseSdk,
  };
}
