import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  updatePassword,
  updateProfile
} from "firebase/auth";
import { runTransaction } from "firebase/database";
import { auth, db, get, ref, set, update } from "./firebase";
import type { User } from "./firebase";

export function normalizeUsername(value: string) {
  const username = value.trim();
  if (!/^[a-zA-Z0-9_-]{3,24}$/.test(username)) {
    throw new Error("Profilnamnet må vere 3–24 teikn.");
  }
  return username.toLowerCase();
}

function accountEmail(usernameKey: string) {
  return `u${usernameKey}@profiles.invalid`;
}

async function authPassword(authKey: string, password: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const result = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    hash: "SHA-256",
    salt: encoder.encode(`hoveleg-gissing:${authKey}`),
    iterations: 120_000
  }, key, 256);
  const digest = Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, "0")).join("");
  return `Aa1!${digest}`;
}

async function claimUsername(usernameKey: string, uid: string, authKey = usernameKey) {
  const result = await runTransaction(ref(db, `usernames/${usernameKey}`), current => {
    return !current || current.uid === uid ? { uid, authKey: current?.authKey || authKey } : undefined;
  });
  if (!result.committed) throw new Error("Dette namnet er allereie i bruk.");
}

export async function registerWithUsername(username: string, password: string) {
  const usernameKey = normalizeUsername(username);
  let createdUser: User | undefined;
  let usernameClaimed = false;
  try {
    const credential = await createUserWithEmailAndPassword(auth, accountEmail(usernameKey), await authPassword(usernameKey, password));
    createdUser = credential.user;
    await claimUsername(usernameKey, createdUser.uid);
    usernameClaimed = true;
    await updateProfile(createdUser, { displayName: username.trim() });
    await set(ref(db, `profiles/${createdUser.uid}`), { username: username.trim(), usernameKey, authKey: usernameKey });
    return createdUser;
  } catch (error) {
    if (usernameClaimed && createdUser) {
      await runTransaction(ref(db, `usernames/${usernameKey}`), current => current?.uid === createdUser!.uid ? null : undefined).catch(() => undefined);
    }
    if (createdUser) await set(ref(db, `profiles/${createdUser.uid}`), null).catch(() => undefined);
    if (createdUser) await deleteUser(createdUser).catch(() => undefined);
    throw error;
  }
}

export async function signInWithUsername(value: string, password: string) {
  let usernameKey: string;
  try {
    usernameKey = normalizeUsername(value);
  } catch {
    throw new Error("Feil profilnamn eller passord.");
  }
  const usernameSnapshot = await get(ref(db, `usernames/${usernameKey}`));
  if (!usernameSnapshot.exists() || !usernameSnapshot.val()?.uid) {
    throw new Error("Feil profilnamn eller passord.");
  }
  const authKey = usernameSnapshot.val().authKey || usernameKey;
  const email = accountEmail(authKey);
  const derivedPassword = await authPassword(authKey, password);
  return signInWithEmailAndPassword(auth, email, derivedPassword);
}

export async function updateUsername(user: User, value: string) {
  const username = value.trim();
  const usernameKey = normalizeUsername(username);
  const profileRef = ref(db, `profiles/${user.uid}`);
  const profileSnapshot = await get(profileRef);
  const oldProfile = profileSnapshot.val();
  const oldKey = oldProfile?.usernameKey as string | undefined;
  const authKey = oldProfile?.authKey || oldKey || usernameKey;
  const oldDisplayName = user.displayName;

  if (oldKey !== usernameKey) await claimUsername(usernameKey, user.uid, authKey);
  try {
    await updateProfile(user, { displayName: username });
    await update(profileRef, { username, usernameKey, authKey });
    if (oldKey && oldKey !== usernameKey) {
      const oldRef = ref(db, `usernames/${oldKey}`);
      const oldSnapshot = await get(oldRef);
      if (oldSnapshot.val()?.uid === user.uid) await set(oldRef, null);
    }
  } catch (error) {
    if (oldProfile) {
      await update(profileRef, { username: oldProfile.username, usernameKey: oldKey, authKey }).catch(() => undefined);
    }
    await updateProfile(user, { displayName: oldDisplayName }).catch(() => undefined);
    if (oldKey !== usernameKey) {
      await runTransaction(ref(db, `usernames/${usernameKey}`), current => current?.uid === user.uid ? null : undefined).catch(() => undefined);
    }
    throw error;
  }
}

export async function updateAccountPassword(user: User, currentPassword: string, newPassword: string) {
  if (!user.email) throw new Error("Kan ikkje stadfeste denne kontoen med passord.");
  const profileSnapshot = await get(ref(db, `profiles/${user.uid}`));
  const authKey = profileSnapshot.val()?.authKey || user.email.match(/^u(.+)@profiles\.invalid$/)?.[1];
  if (!authKey) throw new Error("Fann ikkje innloggingsnøkkelen til profilen.");
  const credential = EmailAuthProvider.credential(user.email, await authPassword(authKey, currentPassword));
  try {
    await reauthenticateWithCredential(user, credential);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && ["auth/invalid-credential", "auth/wrong-password"].includes(String(error.code))) {
      throw new Error("Det noverande passordet er feil.");
    }
    throw error;
  }
  await updatePassword(user, await authPassword(authKey, newPassword));
}