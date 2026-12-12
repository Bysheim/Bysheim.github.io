import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, Navigate } from "react-router-dom";
import { db, ref, update, remove, onValue, push, serverTimestamp } from "../firebase";
import { increment } from "firebase/database";
import type { DataSnapshot, GameMeta, PlayerEntry, TaskResult } from "../firebase";
import { useAuth, qrUrl, nynorskError, useServerNow } from "../util";
import Timer from "../components/Timer";
import InactiveGame from "./InactiveGame";
import { allPlayersAnswered, buzzerDecisionUpdates, completedQuestionResetUpdates, pointsByPlayer, questionResetUpdates, rankPlayerTotals, rankTaskResults } from "../scoring";
import LoadingScreen from "../components/LoadingScreen";
import { endGame } from "../endGame";
import { countdownSeconds, finaleRevealDelay, taskCelebrationVisible } from "../playerView";
import { scheduleFanfare } from "../fanfare";
import { playCountdownGong } from "../countdownGong";
import { newCompletionKeys, playCompletionChime } from "../completionSound";
import { calendarLayout } from "../calendarLayout";
import { ArrowLeft, ArrowRight, Circle, Crown, Heart, Minus, Plus, QrCode, Snowflake, TreePine } from "lucide-react";

function playDoorChime() {
  try {
    const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const start = context.currentTime;
    [1047, 1319, 1568].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const noteStart = start + index * 0.09;
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, noteStart);
      gain.gain.exponentialRampToValueAtTime(0.035, noteStart + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.32);
      oscillator.connect(gain);
      gain.connect(context.destination);
      if (index === 2) oscillator.onended = () => { void context.close().catch(() => undefined); };
      oscillator.start(noteStart);
      oscillator.stop(noteStart + 0.33);
    });
    if (context.state === "suspended") void context.resume().catch(() => context.close().catch(() => undefined));
  } catch {
    return;
  }
}

export default function GameAdmin() {
  const { handle } = useParams();
  const nav = useNavigate();
  const authUser = useAuth();
  const user = authUser?.isAnonymous ? null : authUser;
  const now = useServerNow();
  const [gameId, setGameId] = useState<string | null>(null);
  const [meta, setMeta] = useState<GameMeta | null>(null);
  const [questionImages, setQuestionImages] = useState<Record<string, string>>({});
  const [playerSounds, setPlayerSounds] = useState<Record<string, string>>({});
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [lobbyMusicBlocked, setLobbyMusicBlocked] = useState(false);
  const [players, setPlayers] = useState<Record<string, PlayerEntry>>({});
  const [taskResults, setTaskResults] = useState<Record<string, Record<string, TaskResult>>>({});
  const [selectedQuestionNo, setSelectedQuestionNo] = useState<number | null>(null);
  const [hostView, setHostView] = useState<"calendar" | "countdown" | "intro" | "task" | "scoreboard">("calendar");
  const [doorTransition, setDoorTransition] = useState<"opening" | "closing" | null>(null);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [endingGame, setEndingGame] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [calendarGrid, setCalendarGrid] = useState<HTMLDivElement | null>(null);
  const [calendarWidth, setCalendarWidth] = useState(0);
  const [calendarCompact, setCalendarCompact] = useState(false);
  const expiredTaskRef = useRef("");
  const transitionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startingCountdown = useRef(false);
  const lastBuzzSound = useRef("");
  const buzzAudio = useRef<HTMLAudioElement | null>(null);
  const lobbyMusic = useRef<HTMLAudioElement | null>(null);
  const completionContext = useRef<AudioContext | null>(null);
  const countdownContext = useRef<AudioContext | null>(null);
  const lastCountdownGong = useRef("");
  const fanfareContext = useRef<AudioContext | null>(null);
  const playedFinale = useRef<number | null>(null);
  const playedTaskFanfare = useRef("");
  const completingOrderTask = useRef("");
  const completedQuestionsRef = useRef(meta?.completedQuestions || {});
  completedQuestionsRef.current = meta?.completedQuestions || {};

  useEffect(() => {
    if (!user || !gameId || endingGame || meta?.ownerId !== user.uid || meta.phase !== "lobby") return;
    const audio = new Audio(`${import.meta.env.BASE_URL}KVISS.mp3`);
    audio.loop = true;
    lobbyMusic.current = audio;
    setLobbyMusicBlocked(false);
    void audio.play().catch(() => {
      if (lobbyMusic.current === audio) setLobbyMusicBlocked(true);
    });
    return () => {
      lobbyMusic.current = null;
      audio.pause();
    };
  }, [gameId, user?.uid, meta?.ownerId, meta?.phase, endingGame]);

  useEffect(() => () => {
    if (transitionTimer.current) clearTimeout(transitionTimer.current);
    if (fanfareContext.current) void fanfareContext.current.close().catch(() => undefined);
    if (countdownContext.current) void countdownContext.current.close().catch(() => undefined);
    if (completionContext.current) {
      void completionContext.current.close().catch(() => undefined);
      completionContext.current = null;
    }
  }, []);

  function prepareCountdownSound() {
    try {
      const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return;
      if (countdownContext.current && countdownContext.current.state !== "closed") void countdownContext.current.close().catch(() => undefined);
      const context = new AudioContextClass();
      countdownContext.current = context;
      if (context.state === "suspended") void context.resume().catch(() => undefined);
    } catch {
      countdownContext.current = null;
    }
  }

  useEffect(() => {
    if (hostView !== "countdown") return;
    return () => {
      if (countdownContext.current) void countdownContext.current.close().catch(() => undefined);
      countdownContext.current = null;
      lastCountdownGong.current = "";
    };
  }, [hostView]);

  useEffect(() => {
    if (hostView !== "countdown" || doorTransition || !meta?.countdown || now === null) return;
    const seconds = countdownSeconds(meta.countdown.startedAt, now);
    if (seconds < 1) return;
    const key = `${meta.countdown.startedAt}:${seconds}`;
    if (lastCountdownGong.current === key) return;
    const context = countdownContext.current;
    if (!context || context.state !== "running") return;
    lastCountdownGong.current = key;
    try { playCountdownGong(context); } catch { return; }
  }, [hostView, doorTransition, meta?.countdown?.startedAt, now]);

  function prepareCompletionSound() {
    try {
      const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return;
      const context = completionContext.current?.state !== "closed" ? completionContext.current : null;
      const audio = context || new AudioContextClass();
      completionContext.current = audio;
      if (audio.state === "suspended") void audio.resume().catch(() => undefined);
    } catch {
      completionContext.current = null;
    }
  }

  function playTaskFanfare(taskKey: string) {
    if (playedTaskFanfare.current === taskKey) return;
    playedTaskFanfare.current = taskKey;
    if (!completionContext.current || completionContext.current.state === "closed") prepareCompletionSound();
    const context = completionContext.current;
    if (!context || context.state === "closed") return;
    const play = () => {
      if (context.state !== "running") return;
      try { scheduleFanfare(context, 0, finaleRevealDelay(1)); } catch { return; }
    };
    if (context.state === "running") play();
    else void context.resume().then(play).catch(() => undefined);
  }

  useEffect(() => {
    const startedAt = meta?.phase === "active" ? meta.finale?.startedAt : undefined;
    if (startedAt === undefined) {
      if (playedFinale.current !== null && fanfareContext.current) {
        void fanfareContext.current.close().catch(() => undefined);
        fanfareContext.current = null;
      }
      playedFinale.current = null;
      return;
    }
    if (now === null) return;
    const elapsed = now - startedAt;
    if (elapsed >= finaleRevealDelay(1)) {
      if (fanfareContext.current) void fanfareContext.current.close().catch(() => undefined);
      fanfareContext.current = null;
      playedFinale.current = startedAt;
      return;
    }
    const context = fanfareContext.current;
    if (!context || context.state === "closed" || playedFinale.current !== null) return;
    playedFinale.current = startedAt;
    try {
      scheduleFanfare(context, elapsed, finaleRevealDelay(1));
    } catch {
      void context.close().catch(() => undefined);
      fanfareContext.current = null;
    }
  }, [meta?.finale?.startedAt, meta?.phase, now]);

  useEffect(() => {
    if (!calendarGrid) return;
    const measure = () => {
      setCalendarWidth(calendarGrid.clientWidth);
      setCalendarCompact(window.innerWidth <= 520);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(calendarGrid);
    window.addEventListener("resize", measure);
    measure();
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [calendarGrid]);

  useEffect(() => {
    if (!handle) return;
    return onValue(ref(db, `handles/${handle}`), (snapshot: DataSnapshot) => {
      setGameId(snapshot.val()?.gameId || "");
    });
  }, [handle]);

  useEffect(() => {
    if (!gameId) return;
    const gameListener = onValue(ref(db, `games/${gameId}`), snapshot => setMeta(snapshot.val()));
    const playersListener = onValue(ref(db, `games/${gameId}/players`), snapshot => setPlayers(snapshot.val() || {}));
    const resultsListener = onValue(ref(db, `games/${gameId}/taskResults`), snapshot => setTaskResults(snapshot.val() || {}));
    return () => { gameListener(); playersListener(); resultsListener(); };
  }, [gameId]);

  const participantKeys = Object.entries(players)
    .filter(([, player]) => typeof player?.name === "string" && typeof player.device === "string")
    .map(([key]) => key);
  const participantSignature = JSON.stringify(participantKeys);

  useEffect(() => {
    if (!gameId || !user || meta?.ownerId !== user.uid || meta.phase !== "active"
      || meta.activeQuestionType !== "order" || meta.activeQuestionStatus !== "active" || !meta.activeQuestionNo) return;
    let previous: Set<string> | null = null;
    const questionNo = meta.activeQuestionNo;
    const attempt = meta.activeQuestionAttempt;
    return onValue(ref(db, `games/${gameId}/taskResults/${questionNo}`), snapshot => {
      const results = (snapshot.val() || {}) as Record<string, TaskResult>;
      const newKeys = previous ? newCompletionKeys(previous, results, attempt) : [];
      previous = new Set(Object.keys(results));
      if (allPlayersAnswered(participantKeys, results, attempt)) {
        const taskKey = `${gameId}:${questionNo}:${attempt || ""}`;
        if (completingOrderTask.current !== taskKey) {
          completingOrderTask.current = taskKey;
          playTaskFanfare(taskKey);
          void update(ref(db, `games/${gameId}`), {
            activeQuestionStatus: "stopped",
            pausedRemainingMs: null,
            endsAt: null,
            taskCelebration: { startedAt: serverTimestamp(), questionNo, ...(attempt ? { attempt } : {}) },
            completedQuestions: { ...completedQuestionsRef.current, [String(questionNo)]: true }
          }).catch(reason => {
            completingOrderTask.current = "";
            setActionError(nynorskError(reason, "Klarte ikkje å avslutte oppgåva automatisk."));
          });
        }
        return;
      }
      const context = completionContext.current;
      if (!context || context.state !== "running") return;
      try { newKeys.forEach((_, index) => playCompletionChime(context, index * 0.3)); } catch { return; }
    });
  }, [gameId, user, meta?.ownerId, meta?.phase, meta?.activeQuestionType, meta?.activeQuestionStatus, meta?.activeQuestionNo, meta?.activeQuestionAttempt, participantSignature]);

  useEffect(() => {
    if (!gameId || !user) return;
    return onValue(ref(db, `hostQuestionImages/${user.uid}/${gameId}`), snapshot => setQuestionImages(snapshot.val() || {}), () => {
      setActionError("Klarte ikkje å laste bileta til oppgåvene.");
    });
  }, [gameId, user]);

  useEffect(() => {
    if (!gameId || !user || meta?.ownerId !== user.uid) return;
    return onValue(ref(db, `playerSounds/${gameId}`), snapshot => setPlayerSounds(snapshot.val() || {}), () => {
      setActionError("Klarte ikkje å laste spelarlydane.");
    });
  }, [gameId, user, meta?.ownerId]);

  const currentBuzz = meta?.phase === "active" && meta.activeQuestionType === "buzzer" && meta.activeQuestionStatus === "active" && meta.activeQuestionNo
    ? meta.buzzes?.[String(meta.activeQuestionNo)] : undefined;
  const currentBuzzSound = currentBuzz ? playerSounds[currentBuzz.key] : undefined;

  useEffect(() => {
    if (!currentBuzz || !meta?.activeQuestionNo) {
      lastBuzzSound.current = "";
      setSoundBlocked(false);
      return;
    }
    if (!currentBuzzSound) return;
    const buzzId = `${meta.activeQuestionNo}:${currentBuzz.attempt || ""}:${currentBuzz.key}:${currentBuzz.completedAt}`;
    if (lastBuzzSound.current === buzzId) return;
    lastBuzzSound.current = buzzId;
    setSoundBlocked(false);
    buzzAudio.current?.pause();
    const audio = new Audio(currentBuzzSound);
    buzzAudio.current = audio;
    void audio.play().catch(() => {
      if (buzzAudio.current === audio) setSoundBlocked(true);
    });
  }, [currentBuzz?.key, currentBuzz?.attempt, currentBuzz?.completedAt, currentBuzzSound, meta?.activeQuestionNo]);

  useEffect(() => () => { buzzAudio.current?.pause(); buzzAudio.current = null; }, []);

  useEffect(() => {
    if (now === null || !user || !gameId || !meta || meta.phase !== "active"
      || meta.activeQuestionStatus !== "active" || !meta.activeQuestionNo
      || !meta.endsAt || now < meta.endsAt) return;

    const taskKey = `${gameId}:${meta.activeQuestionNo}:${meta.endsAt}`;
    if (expiredTaskRef.current === taskKey) return;
    expiredTaskRef.current = taskKey;
    const completedQuestions = { ...(meta.completedQuestions || {}), [String(meta.activeQuestionNo)]: true };
    void update(ref(db, `games/${gameId}`), {
      activeQuestionStatus: "stopped",
      endsAt: null,
      completedQuestions
    }).catch(reason => {
      expiredTaskRef.current = "";
      setActionError(nynorskError(reason, "Klarte ikkje å avslutte oppgåva då tida gjekk ut."));
    });
  }, [gameId, meta, now, user]);

  async function runHostAction(action: () => Promise<void>, fallback: string): Promise<boolean> {
    setActionError("");
    setBusy(true);
    try {
      await action();
      return true;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "";
      setActionError(message.toLowerCase().includes("invalid token in path")
        ? fallback
        : nynorskError(reason, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function beginGame() {
    if (!gameId || !user) return;
    prepareCompletionSound();
    await runHostAction(async () => {
      const historyRef = push(ref(db, `profiles/${user.uid}/history`));
      await update(ref(db, `games/${gameId}`), { phase: "active", historyId: historyRef.key });
    }, "Klarte ikkje å starte spelet.");
  }

  async function startTask(questionNo: number): Promise<boolean> {
    if (!gameId || !meta) return false;
    if (meta.activeQuestionType === "buzzer" && meta.activeQuestionStatus === "active" && meta.activeQuestionNo !== questionNo) {
      setActionError("Godkjenn trykkoppgåva før du startar ei anna oppgåve.");
      return false;
    }
    const question = meta.questions?.[questionNo - 1];
    if (question?.type !== "buzzer" && now === null) {
      setActionError("Vent litt medan serverklokka blir lasta.");
      return false;
    }
    if (!question) {
      setActionError("Fann ikkje oppgåva.");
      return false;
    }
    const answer = question.answer;
    if (question.type !== "buzzer" && (!Array.isArray(answer) || answer.length !== question.routes
      || answer.some(value => !Number.isInteger(value) || value < 1 || value > question.routes)
      || new Set(answer).size !== question.routes)) {
      setActionError("Oppgåva manglar ein gyldig fasit.");
      return false;
    }

    setActionError("");
    setBusy(true);
    let failedStep = "lagre oppgåvetilstanden";
    try {
      const attempt = push(ref(db, `games/${gameId}/questionAttempts`)).key;
      if (!attempt) throw new Error("Klarte ikkje å lage ein ny oppgåverunde.");
      const previousNo = meta.activeQuestionNo;
      const completedQuestions = { ...(meta.completedQuestions || {}) };
      delete completedQuestions[String(questionNo)];
      if (previousNo && previousNo !== questionNo
        && (meta.activeQuestionStatus === "paused"
          || (meta.activeQuestionStatus === "active" && (meta.activeQuestionType === "buzzer" || (meta.endsAt !== undefined && now !== null && now < meta.endsAt))))) {
        completedQuestions[String(previousNo)] = true;
      }
      const updates: Record<string, unknown> = {
        phase: "active",
        activeQuestionNo: questionNo,
        activeQuestionKey: String(questionNo),
        activeQuestionAttempt: attempt,
        activeQuestionStatus: "active",
        activeQuestionType: question.type === "buzzer" ? "buzzer" : "order",
        countdown: null,
        pausedRemainingMs: null,
        endsAt: question.type === "buzzer" ? null : now! + question.durationSec * 1000,
        taskCelebration: null,
        n: question.routes,
        durationSec: question.durationSec,
        answer: question.type === "buzzer" ? null : answer,
        completedQuestions,
        ...questionResetUpdates(questionNo, question.type)
      };
      await update(ref(db, `games/${gameId}`), updates);
      setSelectedQuestionNo(questionNo);
      setHostView("task");
      return true;
    } catch (reason) {
      console.error("Start av oppgåve feila", { failedStep, gameId, questionNo, reason });
      const message = reason instanceof Error ? reason.message.toLowerCase() : "";
      setActionError(message.includes("invalid token in path")
        ? `Firebase avviste ei databaseadresse då appen prøvde å ${failedStep}.`
        : nynorskError(reason, `Klarte ikkje å ${failedStep}.`));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const startTaskRef = useRef(startTask);
  startTaskRef.current = startTask;
  useEffect(() => {
    if (hostView !== "countdown" || doorTransition || busy || !selectedQuestionNo || now === null
      || meta?.countdown?.questionNo !== selectedQuestionNo || startingCountdown.current
      || countdownSeconds(meta.countdown.startedAt, now) > 0) return;
    startingCountdown.current = true;
    void startTaskRef.current(selectedQuestionNo).then(async started => {
      if (!started) {
        try {
          if (gameId) await update(ref(db, `games/${gameId}`), { countdown: null });
        } catch {
          setActionError("Klarte ikkje å stoppe nedteljinga. Prøv igjen.");
        }
        setHostView("intro");
      }
      startingCountdown.current = false;
    });
  }, [hostView, selectedQuestionNo, doorTransition, busy, meta?.countdown, now, gameId]);

  useEffect(() => {
    if (!user || !meta || user.uid !== meta.ownerId || meta.phase !== "active" || !meta.countdown
      || hostView !== "calendar" || doorTransition) return;
    setSelectedQuestionNo(meta.countdown.questionNo);
    setHostView("countdown");
  }, [user, meta, hostView, doorTransition]);

  async function beginCountdown(questionNo: number) {
    if (!gameId || busy) return;
    setHostView("countdown");
    const success = await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), { countdown: { questionNo, startedAt: serverTimestamp() } });
    }, "Klarte ikkje å starte nedteljinga.");
    if (!success) setHostView("intro");
  }

  async function cancelCountdown() {
    if (!gameId || busy || startingCountdown.current) return;
    const success = await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), { countdown: null });
    }, "Klarte ikkje å avbryte nedteljinga.");
    if (success) closeDoor();
  }

  async function stopTask(questionNo: number) {
    if (!gameId) return;
    await runHostAction(async () => {
      const completedQuestions = { ...(meta?.completedQuestions || {}), [String(questionNo)]: true };
      await update(ref(db, `games/${gameId}`), {
        activeQuestionStatus: "stopped",
        pausedRemainingMs: null,
        endsAt: null,
        completedQuestions
      });
    }, "Klarte ikkje å stoppe oppgåva.");
  }

  async function pauseTask(questionNo: number) {
    if (!gameId || !meta || now === null || meta.activeQuestionNo !== questionNo || !meta.endsAt) return;
    await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), {
        activeQuestionStatus: "paused",
        pausedRemainingMs: Math.max(0, meta.endsAt! - now),
        endsAt: null
      });
    }, "Klarte ikkje å pause oppgåva.");
  }

  async function resumeTask(questionNo: number) {
    if (!gameId || !meta || now === null || meta.activeQuestionNo !== questionNo) return;
    prepareCompletionSound();
    const remaining = meta.pausedRemainingMs;
    if (remaining === undefined || remaining <= 0) {
      await startTask(questionNo);
      return;
    }
    await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), {
        activeQuestionStatus: "active",
        endsAt: now + remaining,
        pausedRemainingMs: null
      });
    }, "Klarte ikkje å halde fram oppgåva.");
  }

  async function kickPlayer(player: PlayerEntry & { key: string; uid?: string }) {
    if (!gameId) return;
    await runHostAction(async () => {
      await remove(ref(db, `playerSounds/${gameId}/${player.key}`));
      await remove(ref(db, `games/${gameId}/scoreAdjustments/${player.key}`));
      await remove(ref(db, `games/${gameId}/players/${player.key}`));
      if (player.uid) await remove(ref(db, `games/${gameId}/playerUids/${player.uid}`));
    }, `Klarte ikkje å kaste ut ${player.name}.`);
  }

  async function adjustScore(playerKey: string, delta: number) {
    if (!gameId || !user || busy) return;
    await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), { [`scoreAdjustments/${playerKey}`]: increment(delta) });
    }, "Klarte ikkje å justere poenga.");
  }

  async function judgeBuzz(questionNo: number, decision: "approve" | "reject" | "continue") {
    if (!gameId || !meta || meta.activeQuestionNo !== questionNo || meta.activeQuestionStatus !== "active") return;
    const press = meta.buzzes?.[String(questionNo)];
    if (!press || press.points !== undefined) return;
    const approved = await runHostAction(async () => {
      const updates = buzzerDecisionUpdates(
        questionNo, press, meta.taskResults?.[String(questionNo)]?.[press.key], meta.completedQuestions || {}, decision
      );
      if (decision === "approve") updates.taskCelebration = {
        startedAt: serverTimestamp(), questionNo,
        ...(meta.activeQuestionAttempt ? { attempt: meta.activeQuestionAttempt } : {})
      };
      await update(ref(db, `games/${gameId}`), updates);
    }, "Klarte ikkje å registrere avgjerda.");
    if (approved && decision === "approve") playTaskFanfare(`${gameId}:${questionNo}:${meta.activeQuestionAttempt || ""}`);
  }

  async function resetTask(questionNo: number) {
    if (!gameId || !meta || busy || doorTransition) return;
    if (!window.confirm("Er du sikker på at du vil tilbakestille oppgåva? Alle poenga frå denne oppgåva blir fjerna.")) return;
    const success = await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), completedQuestionResetUpdates(questionNo, meta.activeQuestionNo));
    }, "Klarte ikkje å tilbakestille oppgåva.");
    if (success) closeDoor();
  }

  async function showFinale() {
    if (!gameId || !meta || busy || doorTransition || meta.countdown || meta.activeQuestionStatus === "active" || meta.activeQuestionStatus === "paused") return;
    const validPlayers = Object.entries(players).filter(([, player]) => typeof player?.name === "string" && typeof player.device === "string");
    if (!validPlayers.length) return;
    const names = new Map(validPlayers.map(([key, player]) => [key, player.name]));
    const ranking = rankPlayerTotals(validPlayers.map(([key]) => key), taskResults, meta.scoreAdjustments);
    try {
      const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) {
        fanfareContext.current = new AudioContextClass();
        if (fanfareContext.current.state === "suspended") void fanfareContext.current.resume().catch(() => undefined);
      }
    } catch {
      fanfareContext.current = null;
    }
    const success = await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), {
        finale: { startedAt: serverTimestamp(), players: Object.fromEntries(ranking.map(player => [player.key, { name: names.get(player.key), place: player.place, points: player.points }])) }
      });
    }, "Klarte ikkje å vise podiet.");
    if (!success && fanfareContext.current) {
      void fanfareContext.current.close().catch(() => undefined);
      fanfareContext.current = null;
    }
  }

  async function closeFinale() {
    if (!gameId || busy) return;
    await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), { finale: null });
    }, "Klarte ikkje å lukke podiet.");
  }

  async function finishGame() {
    if (!gameId || !user || busy || endingGame) return;
    if (!window.confirm("Er du sikker på at du vil avslutte spelet?")) return;
    setActionError("");
    setEndingGame(true);
    try {
      await endGame(gameId, user.uid);
      nav("/", { replace: true });
    } catch (reason) {
      setActionError(nynorskError(reason, "Klarte ikkje å avslutte spelet."));
      setEndingGame(false);
    }
  }

  function openDoor(questionNo: number) {
    if (!meta || doorTransition) return;
    prepareCompletionSound();
    const currentTask = meta.activeQuestionNo === questionNo && (meta.activeQuestionStatus === "active" || meta.activeQuestionStatus === "paused");
    if (!currentTask && !meta.completedQuestions?.[String(questionNo)]) { prepareCountdownSound(); playDoorChime(); }
    setActionError("");
    setSelectedQuestionNo(questionNo);
    setDoorTransition("opening");
    transitionTimer.current = setTimeout(() => {
      const currentTask = meta.activeQuestionNo === questionNo;
      setDoorTransition(null);
      if (currentTask && (meta.activeQuestionStatus === "active" || meta.activeQuestionStatus === "paused")) setHostView("task");
      else if (meta.completedQuestions?.[String(questionNo)]) setHostView("scoreboard");
      else void beginCountdown(questionNo);
    }, 650);
  }

  function closeDoor() {
    if (doorTransition) return;
    setActionError("");
    setDoorTransition("closing");
    transitionTimer.current = setTimeout(() => {
      setHostView("calendar");
      transitionTimer.current = setTimeout(() => {
        setDoorTransition(null);
        setSelectedQuestionNo(null);
      }, 450);
    }, 500);
  }

  if (endingGame || user === undefined || gameId === null) return <LoadingScreen />;
  if (gameId === "") return <InactiveGame />;
  if (!user) return <Navigate to="/" replace />;
  if (meta && meta.ownerId !== user.uid) return <Navigate to="/" replace />;

  const playerList = Object.entries(players)
    .filter(([, player]) => typeof player?.name === "string" && typeof player.device === "string")
    .map(([key, player]) => ({ key, ...player }));
  const taskScores = pointsByPlayer(taskResults, meta?.scoreAdjustments);
  const scoreboard = playerList
    .map(player => ({ ...player, score: taskScores.get(player.key) || 0 }))
    .sort((a, b) => b.score - a.score);
  const questions = meta?.questions || [];
  const calendarGap = calendarCompact ? 8 : 12;
  const layout = calendarLayout(questions.length, calendarWidth, calendarCompact ? 80 : 110, calendarGap);
  const calendarCellSize = calendarWidth > 0 ? Math.max(0, (calendarWidth - calendarGap * (layout.columns - 1)) / layout.columns) : 110;
  const selectedQuestion = selectedQuestionNo ? questions[selectedQuestionNo - 1] : null;
  const countdown = meta?.countdown && now !== null ? countdownSeconds(meta.countdown.startedAt, now) : null;
  const activeQuestion = meta?.activeQuestionNo === selectedQuestionNo && meta.activeQuestionStatus === "active";
  const pausedQuestion = meta?.activeQuestionNo === selectedQuestionNo && meta.activeQuestionStatus === "paused";
  const correctAnswers = selectedQuestionNo ? rankTaskResults(taskResults[String(selectedQuestionNo)] || {}) : [];
  const currentTaskScores = new Map(correctAnswers.map(entry => [entry.key, entry.points]));
  const questionScoreboard = scoreboard.map(player => ({ ...player, taskScore: currentTaskScores.get(player.key) || 0 }))
    .sort((first, second) => second.taskScore - first.taskScore || first.name.localeCompare(second.name));
  const taskTimeLeft = meta?.endsAt && now !== null ? Math.max(0, meta.endsAt - now) : 0;
  const taskRemainingMs = pausedQuestion ? meta?.pausedRemainingMs || 0 : taskTimeLeft;
  const taskTimePercent = selectedQuestion && selectedQuestion.type !== "buzzer" && (activeQuestion || pausedQuestion)
    ? Math.max(0, Math.min(100, taskRemainingMs / (selectedQuestion.durationSec * 1000) * 100))
    : 0;
  const joinLink = `${location.origin}/g/${handle}/join`;
  const showTaskFireworks = taskCelebrationVisible(meta?.taskCelebration, now);

  const button: React.CSSProperties = { padding: "10px 14px", border: 0, borderRadius: 4, background: "#155b4c", color: "#fff", cursor: "pointer", fontSize: 14, fontWeight: 600 };
  const secondary: React.CSSProperties = { ...button, border: "1px solid #155b4c", background: "#fff", color: "#155b4c" };
  const danger: React.CSSProperties = { ...button, background: "#a8342c" };
  const panel: React.CSSProperties = { background: "#fff", borderRadius: 6, padding: 20, boxShadow: "0 6px 24px rgba(28,45,38,.07)" };
  const page: React.CSSProperties = { minHeight: "100vh", boxSizing: "border-box", padding: 24, background: "#f2f4ef", color: "#202b27", fontFamily: "system-ui, sans-serif" };

  if (!meta) return <LoadingScreen />;
  if (meta.phase === "ended") return <InactiveGame />;
  if (meta.phase === "lobby") return (
    <main className="game-page game-lobby" style={{ ...page, maxWidth: 850, margin: "0 auto" }}>
      <section className="festive-panel" style={{ ...panel, textAlign: "center" }}>
        <h1 className="host-game-title">{meta.title || `Spel «${handle}»`}</h1>
        <img style={{ width: 200, height: 200, border: "1px solid #ddd", borderRadius: 6 }} src={qrUrl(joinLink)} alt="QR-kode for å bli med i spelet" />
        <div><button type="button" className="host-brand festive-eyebrow" onClick={() => nav("/")} title="Tilbake til spela dine">Høveleg Gissing</button></div>
        <p style={{ margin: "6px 0 0", fontSize: 13 }}><a href={joinLink} target="_blank" rel="noreferrer" style={{ color: "#000" }}>eller trykk her</a></p>
        <h2>Spelarar ({playerList.length})</h2>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
          {playerList.map(player => (
            <button
              key={player.key}
              type="button"
              title={`Trykk for å kaste ut ${player.name}`}
              aria-label={`Kast ut ${player.name}`}
              disabled={busy}
              onClick={() => kickPlayer(player)}
              style={{ padding: "7px 12px", border: "1px solid #cbd9cf", background: "#e4f2e9", borderRadius: 4, color: "#202b27", cursor: busy ? "default" : "pointer" }}
            >{player.name}</button>
          ))}
          {playerList.length === 0 && <p>Ingen har blitt med enno.</p>}
        </div>
        {actionError && <p role="alert" style={{ color: "#a8342c" }}>{actionError}</p>}
        {lobbyMusicBlocked && <p role="alert">Nettlesaren blokkerte musikken. <button type="button" style={secondary} onClick={() => { void lobbyMusic.current?.play().then(() => setLobbyMusicBlocked(false)).catch(() => setActionError("Klarte ikkje å spele av musikken.")); }}>Spel musikk</button></p>}
        <button type="button" style={{ ...button, marginTop: 20 }} onClick={beginGame} disabled={busy || playerList.length === 0}>Start spelet</button>
      </section>
    </main>
  );

  return (
    <main className="host-experience">
      {showTaskFireworks && !meta.finale && <div className="fireworks task-celebration-fireworks" aria-hidden="true"><span /><span /><span /></div>}
      {meta.finale ? <div className="host-stage finale-screen">
        <div className="fireworks" aria-hidden="true"><span /><span /><span /></div>
        <div className="finale-content">
          <p className="stage-eyebrow">Høveleg Gissing</p>
          <h1>Nissen sine favorittar</h1>
          <div className="finale-podium">
            {[2, 1, 3].map(place => {
              const winners = Object.entries(meta.finale!.players || {}).filter(([, player]) => player.place === place);
              const revealed = now !== null && now >= meta.finale!.startedAt + finaleRevealDelay(place);
              return <div key={place} className={`podium-place podium-place--${place}`}>
                <div className="podium-winners">{revealed && winners.map(([key, player]) => <div key={key} className="podium-winner">{place === 1 && <Crown className="podium-crown" size={28} aria-hidden="true" />}<strong>{player.name}</strong><span>{player.points} poeng</span></div>)}</div>
                <div className="podium-step"><span>{place}</span></div>
              </div>;
            })}
          </div>
          {actionError && <p role="alert" className="host-error">{actionError}</p>}
          <div className="host-actions">
            <button type="button" className="host-light-button" onClick={closeFinale} disabled={busy}><ArrowLeft size={18} aria-hidden="true" /> Tilbake</button>
            <button type="button" className="host-danger" onClick={finishGame} disabled={busy}>Avslutt spel</button>
          </div>
        </div>
      </div> : hostView === "calendar" ? <div className={`calendar-screen${doorTransition === "opening" ? " calendar-screen--entering" : doorTransition === "closing" ? " calendar-screen--returning" : ""}`}>
        <header className="calendar-header">
          <button type="button" className="host-text-button" onClick={() => nav("/")}><ArrowLeft size={18} aria-hidden="true" /> Spela mine</button>
        </header>
        <div className="calendar-content">
          <p className="calendar-eyebrow">Høveleg Gissing</p>
          <div className="calendar-title-row">
            <h1>{meta.title || `Spel «${handle}»`}</h1>
            <button type="button" className="calendar-qr" onClick={() => setQrOpen(true)} aria-label="Vis QR-kode" title="Vis QR-kode"><QrCode size={21} aria-hidden="true" /></button>
          </div>
          <p className="calendar-count">{Object.keys(meta.completedQuestions || {}).length} av {questions.length} oppgåver</p>
          <div className="calendar-layout">
          <div className="calendar-main">
          <div ref={setCalendarGrid} className="calendar-grid" style={{ gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`, gridAutoRows: calendarCellSize }}>
            {questions.map((_, index) => {
              const questionNo = index + 1;
              const completed = Boolean(meta.completedQuestions?.[String(questionNo)]);
              const isOpening = doorTransition === "opening" && selectedQuestionNo === questionNo;
              const isClosing = doorTransition === "closing" && selectedQuestionNo === questionNo && !completed;
              const otherActive = Boolean(meta.activeQuestionNo && meta.activeQuestionNo !== questionNo && (meta.activeQuestionStatus === "active" || meta.activeQuestionStatus === "paused"));
              const isNewOpening = isOpening && !completed && !(meta.activeQuestionNo === questionNo && (meta.activeQuestionStatus === "active" || meta.activeQuestionStatus === "paused"));
              const decorations = [<span className="calendar-bauble"><Circle size={32} /></span>, <TreePine size={32} />, <Heart size={32} />, <Snowflake size={32} />];
              return <button key={questionNo} type="button" className={`calendar-door${completed ? " calendar-door--completed" : ""}${isOpening ? " calendar-door--opening" : ""}${isClosing ? " calendar-door--closing" : ""}`} style={{ gridColumn: `span ${layout.spans[index]}` }} onClick={() => openDoor(questionNo)} disabled={Boolean(doorTransition) || (otherActive && !completed)} aria-label={`Oppgåve ${questionNo}, ${completed ? "fullført" : "ikkje fullført"}`}>
                <span className="calendar-door-inside" aria-hidden="true">{completed ? decorations[index % decorations.length] : "✦"}</span>
                <span className="calendar-door-front"><span className="calendar-door-number">{questionNo}</span></span>
                {isNewOpening && <span className="calendar-sparkles" aria-hidden="true"><span>✦</span><span>✦</span><span>✦</span><span>✦</span><span>✦</span><span>✦</span><span>✦</span></span>}
              </button>;
            })}
          </div>
          {questions.length === 0 && <p>Spelet har ingen oppgåver.</p>}
          {questions.length > 0 && questions.every((_, index) => meta.completedQuestions?.[String(index + 1)]) && <p className="calendar-finished">Alle oppgåvene er fullførte.</p>}
          </div>
          <div className="calendar-score-column"><aside className="calendar-scoreboard santa-list" aria-labelledby="calendar-score-title">
            <h2 id="calendar-score-title">Snille born</h2>
            {scoreboard.map((player, index) => <div key={player.key} className="calendar-score-row"><span><b className="santa-list-rank">{index + 1}.</b> {player.name}</span><div className="score-adjust-controls"><button type="button" onClick={() => adjustScore(player.key, -1)} disabled={busy || Boolean(doorTransition)} aria-label={`Trekk eitt poeng frå ${player.name}`} title="Trekk eitt poeng"><Minus size={16} aria-hidden="true" /></button><strong>{player.score}</strong><button type="button" onClick={() => adjustScore(player.key, 1)} disabled={busy || Boolean(doorTransition)} aria-label={`Gje eitt poeng til ${player.name}`} title="Gje eitt poeng"><Plus size={16} aria-hidden="true" /></button></div></div>)}
            {scoreboard.length === 0 && <p className="santa-list-empty">Lista er tom enno.</p>}
          </aside>
          <button type="button" className="host-white-button finale-open" onClick={showFinale} disabled={busy || Boolean(doorTransition) || !playerList.length || Boolean(meta.countdown) || meta.activeQuestionStatus === "active" || meta.activeQuestionStatus === "paused"}>Vis podiet</button>
          {actionError && <p role="alert" className="calendar-error">{actionError}</p>}
          </div>
          </div>
        </div>
      </div> : selectedQuestion && selectedQuestionNo ? <div className={`host-stage host-stage--${hostView}${doorTransition === "closing" ? " host-stage--leaving" : ""}`}>
        {hostView === "countdown" ? <div className="host-intro">
          <p className="stage-eyebrow">Oppgåve {selectedQuestionNo}</p>
          <div className={`host-countdown${countdown === 0 ? " host-countdown--starting" : ""}`} role="status" aria-live="polite">{countdown === null ? "…" : countdown || "Startar…"}</div>
          {countdown !== 0 && <button type="button" className="host-light-button" onClick={cancelCountdown} disabled={busy || Boolean(doorTransition)}>Avbryt</button>}
          {actionError && <p role="alert" className="host-error">{actionError}</p>}
        </div> : hostView === "intro" ? <div className="host-intro">
          <p className="stage-eyebrow">Oppgåve {selectedQuestionNo}</p>
          <h1>{selectedQuestion.type === "buzzer" ? "Trykknapp" : "Talrekkjefølgje"}</h1>
          {actionError && <p role="alert" className="host-error">{actionError}</p>}
          <div className="host-actions">
            <button type="button" className="host-light-button" onClick={closeDoor} disabled={Boolean(doorTransition) || busy}><ArrowLeft size={18} aria-hidden="true" /> Tilbake</button>
            <button type="button" className="host-white-button" onClick={() => { prepareCountdownSound(); void beginCountdown(selectedQuestionNo); }} disabled={busy || Boolean(doorTransition)}>Prøv igjen <ArrowRight size={18} aria-hidden="true" /></button>
          </div>
        </div> : hostView === "task" ? <div className="host-stage-content">
          <p className="stage-eyebrow">Oppgåve {selectedQuestionNo} · {selectedQuestion.type === "buzzer" ? "Trykknapp" : "Talrekkjefølgje"}</p>
          <h1 className="host-task-title">{selectedQuestion.text}</h1>
          {questionImages[String(selectedQuestionNo - 1)] && <img className="host-task-image" src={questionImages[String(selectedQuestionNo - 1)]} alt={`Bilete til oppgåve ${selectedQuestionNo}`} />}
          {selectedQuestion.type === "buzzer" ? <>
            {activeQuestion && (meta.buzzes?.[String(selectedQuestionNo)] ? <>
              <p role="status" className="buzzer-player-name">{meta.buzzes[String(selectedQuestionNo)].name}</p>
              {soundBlocked && <p role="alert">Nettlesaren blokkerte lyden. <button type="button" className="host-light-button" onClick={() => { void buzzAudio.current?.play().then(() => setSoundBlocked(false)).catch(() => setActionError("Klarte ikkje å spele av lyden.")); }}>Spel av lyden</button></p>}
              <div className="host-actions">
                <button type="button" className="host-primary" onClick={() => judgeBuzz(selectedQuestionNo, "approve")} disabled={busy}>Godkjenn</button>
                <button type="button" className="host-danger" onClick={() => judgeBuzz(selectedQuestionNo, "reject")} disabled={busy}>Underkjenn</button>
                <button type="button" className="host-secondary" onClick={() => judgeBuzz(selectedQuestionNo, "continue")} disabled={busy}>Fortsett</button>
              </div>
            </> : <><p role="status">Ventar på første trykk.</p><div className="host-actions"><button type="button" className="host-danger" onClick={() => stopTask(selectedQuestionNo)} disabled={busy}>Avslutt oppgåva</button></div></>)}
            {meta.buzzes?.[String(selectedQuestionNo)]?.points !== undefined && <p role="status" className="buzzer-player-name"><span style={{ textTransform: "none" }}>Klart av </span>{meta.buzzes[String(selectedQuestionNo)].name}</p>}
          </> : <>
            {(activeQuestion || pausedQuestion) && <>
              <div className="host-timer">{pausedQuestion ? <Timer remainingMs={taskRemainingMs} size="big" /> : <Timer endsAt={meta.endsAt} size="big" />}</div>
              <div role="progressbar" aria-label="Tid att på oppgåva" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(taskTimePercent)} className="host-progress"><div style={{ width: `${taskTimePercent}%`, height: "100%", background: taskTimePercent <= 20 ? "#a8342c" : "#25805d", transition: "width .2s linear" }} /></div>
              <div className="host-actions">
                {activeQuestion ? <button type="button" className="host-secondary" onClick={() => pauseTask(selectedQuestionNo)} disabled={busy}>Pause tida</button> : <button type="button" className="host-primary" onClick={() => resumeTask(selectedQuestionNo)} disabled={busy}>Hald fram</button>}
                <button type="button" className="host-secondary" onClick={() => { prepareCompletionSound(); void startTask(selectedQuestionNo); }} disabled={busy}>Start tida på nytt</button>
                <button type="button" className="host-danger" onClick={() => stopTask(selectedQuestionNo)} disabled={busy}>Avslutt oppgåva</button>
              </div>
            </>}
            <div className="host-correct"><h2>Har svart rett ({correctAnswers.length})</h2>
              {correctAnswers.map(({ key, result, place }) => <div key={key} className="host-correct-row">{place}. {result.name}</div>)}
              {correctAnswers.length === 0 && <p>Ingen har svart rett enno.</p>}
            </div>
          </>}
          {actionError && <p role="alert" className="host-error">{actionError}</p>}
          {meta.completedQuestions?.[String(selectedQuestionNo)] && <button type="button" className="host-primary host-score-button" onClick={() => setHostView("scoreboard")} disabled={busy}>Poengtavle <ArrowRight size={18} aria-hidden="true" /></button>}
        </div> : <div className="host-stage-content host-scoreboard">
          <section className="santa-list santa-list--results" aria-labelledby="task-score-title">
            <p className="santa-list-eyebrow">Oppgåve {selectedQuestionNo}</p>
            <h1 id="task-score-title">Snille born</h1>
            {questionScoreboard.map((player, index) => <div className="host-score-row" key={player.key}><span><b className="santa-list-rank">{index + 1}.</b> {player.name}</span><strong>{player.taskScore}</strong></div>)}
            {questionScoreboard.length === 0 && <p className="santa-list-empty">Lista er tom enno.</p>}
          </section>
          {actionError && <p role="alert" className="host-error">{actionError}</p>}
          <div className="host-actions host-score-actions">
            <button type="button" className="host-secondary" onClick={() => resetTask(selectedQuestionNo)} disabled={busy || Boolean(doorTransition)}>Tilbakestill</button>
            <button type="button" className="host-primary" onClick={closeDoor} disabled={busy || Boolean(doorTransition)}>Neste <ArrowRight size={18} aria-hidden="true" /></button>
          </div>
        </div>}
      </div> : null}

      {qrOpen && <div role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setQrOpen(false); }} style={{ position: "fixed", inset: 0, zIndex: 5, display: "grid", placeItems: "center", padding: 16, background: "rgba(18,30,26,.48)" }}>
        <section role="dialog" aria-modal="true" aria-labelledby="join-qr-title" style={{ width: "min(100%, 340px)", padding: 20, background: "#fff", borderRadius: 6, textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}><h2 id="join-qr-title" style={{ margin: 0, fontSize: 18 }}>Bli med i spelet</h2><button type="button" onClick={() => setQrOpen(false)} style={secondary}>Lukk</button></div>
          <img style={{ display: "block", width: 240, height: 240, maxWidth: "100%", margin: "16px auto 0" }} src={qrUrl(joinLink)} alt="QR-kode for å bli med i spelet" />
          <p style={{ margin: "6px 0 0", fontSize: 13 }}><a href={joinLink} target="_blank" rel="noreferrer" style={{ color: "#000" }}>eller trykk her</a></p>
        </section>
      </div>}
    </main>
  );
}
