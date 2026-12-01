import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  getDocs,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

export const OperationType = {
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write",
};

const cfg = window.__FIELDNOTE_FIREBASE__;

let app = null;
let db = null;
let auth = null;

if (cfg && cfg.projectId && cfg.apiKey) {
  app = getApps().length ? getApp() : initializeApp(cfg);
  db = cfg.firestoreDatabaseId
    ? getFirestore(app, cfg.firestoreDatabaseId)
    : getFirestore(app);
  auth = getAuth(app);

  // Startup connection validation per Firebase integration guidelines
  (async function testConnection() {
    try {
      await getDocFromServer(doc(db, "test", "connection"));
    } catch (error) {
      if (error instanceof Error && error.message.includes("the client is offline")) {
        console.error("Please check your Firebase configuration.");
      }
    }
  })();
}

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function getVerifiedUser() {
  if (!auth || !db || !auth.currentUser || !auth.currentUser.emailVerified) {
    return null;
  }
  return auth.currentUser;
}

export async function syncUserProfileToFirestore(profile) {
  const user = getVerifiedUser();
  if (!user) return false;
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, "users", user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        name: String(profile.name || user.displayName || "Farmer").slice(0, 80),
        email: String(user.email || profile.email || "").slice(0, 254),
        farmName: String(profile.farmName || "").slice(0, 120),
        state: String(profile.state || "").slice(0, 80),
        district: String(profile.district || "").slice(0, 80),
        soilType: String(profile.soilType || "").slice(0, 60),
        preferredLang: profile.preferredLang || "en",
        preferredUnit: profile.preferredUnit || "acres",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: String(profile.name || snap.data().name || "Farmer").slice(0, 80),
        farmName: String(profile.farmName || "").slice(0, 120),
        state: String(profile.state || "").slice(0, 80),
        district: String(profile.district || "").slice(0, 80),
        soilType: String(profile.soilType || "").slice(0, 60),
        preferredLang: profile.preferredLang || "en",
        preferredUnit: profile.preferredUnit || "acres",
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return false;
  }
}

export async function syncDetectionToFirestore(det) {
  const user = getVerifiedUser();
  if (!user) return false;
  const docId = `det_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `detections/${docId}`;
  try {
    await setDoc(doc(db, "detections", docId), {
      userId: user.uid,
      imageName: String(det.imageName || "field_scan.jpg").slice(0, 120),
      weedCount: Number(det.weedCount || 0),
      cropCount: Number(det.cropCount || 0),
      confidence: Number(det.confidence || 0.25),
      seasonId: det.seasonId ? String(det.seasonId).slice(0, 128) : null,
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return false;
  }
}

export async function syncStudioCreationToFirestore(item) {
  const user = getVerifiedUser();
  if (!user) return false;
  const docId = `studio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `studioCreations/${docId}`;
  try {
    await setDoc(doc(db, "studioCreations", docId), {
      userId: user.uid,
      mode: item.mode === "edit" ? "edit" : "create",
      prompt: String(item.prompt || "").slice(0, 1000),
      aspectRatio: String(item.aspectRatio || "1:1").slice(0, 10),
      imageSize: String(item.imageSize || "1K").slice(0, 8),
      model: String(item.model || "gemini-nano-banana-2.1").slice(0, 64),
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return false;
  }
}

export async function loadUserFirestoreSummary() {
  const user = getVerifiedUser();
  if (!user) return null;
  try {
    const profileSnap = await getDoc(doc(db, "users", user.uid));
    const seasonsSnap = await getDocs(
      query(collection(db, "seasons"), where("userId", "==", user.uid))
    );
    const detectionsSnap = await getDocs(
      query(collection(db, "detections"), where("userId", "==", user.uid))
    );
    const studioSnap = await getDocs(
      query(collection(db, "studioCreations"), where("userId", "==", user.uid))
    );
    return {
      profile: profileSnap.exists() ? profileSnap.data() : null,
      seasonsCount: seasonsSnap.size,
      detectionsCount: detectionsSnap.size,
      studioCount: studioSnap.size,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
    return null;
  }
}

if (auth) {
  onAuthStateChanged(auth, async (user) => {
    if (!user || !user.emailVerified) return;
    if (window.__FIELDNOTE_USER__) {
      const u = window.__FIELDNOTE_USER__;
      try {
        const ref = doc(db, "users", user.uid);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          await syncUserProfileToFirestore({
            name: u.name,
            email: u.email,
            farmName: u.farmName || "",
            state: u.state || "",
            district: u.district || "",
            soilType: u.soilType || "",
            preferredLang: u.preferredLang || "en",
            preferredUnit: u.preferredUnit || "acres",
          });
        }
      } catch {
        // Handled cleanly via handleFirestoreError logs
      }
    }
  });
}

window.FieldnoteSync = {
  syncUserProfileToFirestore,
  syncDetectionToFirestore,
  syncStudioCreationToFirestore,
  loadUserFirestoreSummary,
};
