import { initializeApp } from "firebase/app";
import {
  getAuth, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, onAuthStateChanged
} from "firebase/auth";
import {
  getDatabase, ref, get, set, update, push, remove,
  onValue, onDisconnect, serverTimestamp, DataSnapshot
} from "firebase/database";
import type { User } from "firebase/auth";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? "AIzaSyBSpDow4pLHjOBknB2EMeGMSSUJGy7DyYE",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? "uinformert.firebaseapp.com",
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL ?? "https://uinformert-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? "uinformert",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? "uinformert.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? "769297016408",
  appId: import.meta.env.VITE_FIREBASE_APP_ID ?? "1:769297016408:web:9b3d2f6af5a22d5d430c2d",
};

if (!firebaseConfig.apiKey || !firebaseConfig.authDomain || !firebaseConfig.projectId) {
  throw new Error(
    "Missing Firebase configuration. Add a .env.local file with VITE_FIREBASE_* values from your Firebase project settings."
  );
}

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
export {
  ref, get, set, update, push, remove, onValue, onDisconnect,
  serverTimestamp, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signOut, onAuthStateChanged
};
export type { User, DataSnapshot };

// ===== Typar for spelet =====
export type Phase = "lobby" | "active" | "ended";
export type TaskStatus = "active" | "paused" | "stopped";
export interface GameQuestion {
  type?: "order" | "buzzer";
  text: string;
  routes: number;
  durationSec: number;
  answer: number[];
}

export interface GameMeta {
  handle: string;
  ownerId: string;
  title?: string;
  historyId?: string;
  questions?: GameQuestion[];
  n: number;
  durationSec: number;
  createdAt: number;
  phase: Phase;
  questionNo: number;
  activeQuestionNo?: number;
  activeQuestionKey?: string;
  activeQuestionAttempt?: string;
  activeQuestionStatus?: TaskStatus;
  activeQuestionType?: "order" | "buzzer";
  countdown?: { questionNo: number; startedAt: number };
  finale?: { startedAt: number; players: Record<string, { name: string; place: number; points: number }> };
  taskCelebration?: { startedAt: number; questionNo: number; attempt?: string };
  pausedRemainingMs?: number;
  completedQuestions?: Record<string, boolean>;
  buzzes?: Record<string, BuzzerPress>;
  taskResults?: Record<string, Record<string, TaskResult>>;
  scoreAdjustments?: Record<string, number>;
  endsAt?: number;        // servertid i ms
  answer?: number[];      // HVIS: lesbar for alle
}
export interface TaskResult {
  uid: string;
  name: string;
  completedAt: number;
  points?: number;
  attempt?: string;
}
export interface BuzzerPress {
  uid: string;
  key: string;
  name: string;
  completedAt: number;
  points?: number;
  attempt?: string;
}
export interface GameHistoryEntry {
  title: string;
  endedAt: number;
  participantCount: number;
  scoreboard: Array<{ name: string; score: number }>;
}
export interface PlayerEntry {
  name: string;
  device: string;
  score: number;
  online: boolean;
}

