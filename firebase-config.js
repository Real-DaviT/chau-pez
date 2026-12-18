// =========================================================================
// CONFIGURACIÓN DE FIREBASE — CHAO PESCAO
// =========================================================================
// Paso 1: Crea tu proyecto gratis en https://console.firebase.google.com/
// Paso 2: Activa "Realtime Database" y registra una App Web (</>).
// Paso 3: Pega aquí el objeto firebaseConfig que te entrega Firebase.
// =========================================================================

export const firebaseConfig = {
  apiKey: "AIzaSyDP0wMeNW0rRu_K_ByHWqjbFquTKQHf9-k",
  authDomain: "chau-pez.firebaseapp.com",
  databaseURL: "https://chau-pez-default-rtdb.firebaseio.com",
  projectId: "chau-pez",
  storageBucket: "chau-pez.firebasestorage.app",
  messagingSenderId: "645210519725",
  appId: "1:645210519725:web:1180dc65595b7038f72e24"
};

export function isFirebaseConfigured() {
  return (
    typeof firebaseConfig.apiKey === "string" &&
    firebaseConfig.apiKey.trim().length > 10 &&
    !firebaseConfig.apiKey.includes("PEGA_AQUI") &&
    typeof firebaseConfig.databaseURL === "string" &&
    firebaseConfig.databaseURL.trim().startsWith("https://") &&
    !firebaseConfig.databaseURL.includes("PEGA_AQUI")
  );
}
