"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Dict, Lang } from "@/lib/i18n";
import type { LookupResult } from "@/lib/services";

/* ---------- Web NFC typings (Chrome on Android) ---------- */
type NDEFReadingEvent = Event & { serialNumber: string };
interface NDEFReaderLike extends EventTarget {
  scan(opts?: { signal?: AbortSignal }): Promise<void>;
  onreading: ((e: NDEFReadingEvent) => void) | null;
  onreadingerror: ((e: Event) => void) | null;
}
declare global {
  interface Window {
    NDEFReader?: { new (): NDEFReaderLike };
  }
}

const TOKEN_KEY = "snax_reader_token";
const LANG_KEY = "snax_reader_lang";
const SOUND_KEY = "snax_reader_sound";
const IDLE_MS = 20_000;
const DEBOUNCE_MS = 2_500;

type Member = { id: string; firstName: string; lastName: string; grade: number | null; type: "CHILD" | "ADULT"; hasNfc: boolean };
type Mode = { kind: "scan" } | { kind: "linkSearch" } | { kind: "linkTap"; member: Member };
type Flash = { tone: "ok" | "bad" | "info"; text?: string } | null;

/* ---------- Sound ---------- */
let audio: AudioContext | null = null;
function beep(kind: "ok" | "bad") {
  try {
    audio ??= new AudioContext();
    const notes = kind === "ok" ? [880, 1320] : [220, 180];
    notes.forEach((f, i) => {
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      o.type = kind === "ok" ? "sine" : "square";
      o.frequency.value = f;
      const t0 = audio!.currentTime + i * 0.13;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
      o.connect(g).connect(audio!.destination);
      o.start(t0);
      o.stop(t0 + 0.13);
    });
  } catch {}
  try {
    navigator.vibrate?.(kind === "ok" ? 80 : [120, 60, 120]);
  } catch {}
}

/** "04:a2:3f:…" → "04A23F…" — the same normalisation the server uses. */
const normalise = (s: string) => s.trim().toUpperCase().replace(/[\s:-]/g, "");

export function ReaderApp({ dicts }: { dicts: Record<Lang, Dict> }) {
  const [lang, setLang] = useState<Lang>("bg");
  const d = dicts[lang];
  const R = d.readers;
  const nm = (x: { nameBg: string; nameEn: string }) => (lang === "bg" ? x.nameBg : x.nameEn);

  const [token, setToken] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);
  const [deviceName, setDeviceName] = useState("");
  const [canLink, setCanLink] = useState(false);
  const [pairCode, setPairCode] = useState("");
  const [pairError, setPairError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [supported, setSupported] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [nfcError, setNfcError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [sound, setSound] = useState(true);

  const [mode, setMode] = useState<Mode>({ kind: "scan" });
  const [result, setResult] = useState<LookupResult | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Member[]>([]);

  const last = useRef<{ uid: string; at: number }>({ uid: "", at: 0 });
  const modeRef = useRef(mode);
  modeRef.current = mode;
  // A new mode (e.g. "tap the card to link") must accept the card just seen.
  useEffect(() => {
    last.current = { uid: "", at: 0 };
  }, [mode]);
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const abortRef = useRef<AbortController | null>(null);
  const wantScan = useRef(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeLock = useRef<{ release(): Promise<void> } | null>(null);

  const play = (k: "ok" | "bad") => soundRef.current && beep(k);

  /* ---------- API ---------- */
  const api = useCallback(async <T,>(path: string, body?: unknown): Promise<T | null> => {
    try {
      const res = await fetch(path, {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: `Bearer ${tokenRef.current}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
      setOffline(false);
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
        setNotice(dicts[lang].readers.unpaired);
        return null;
      }
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      setOffline(true);
      return null;
    }
  }, [dicts, lang]);

  /* ---------- Boot: language, sound, pairing via ?pair= ---------- */
  useEffect(() => {
    const savedLang = localStorage.getItem(LANG_KEY);
    if (savedLang === "en" || savedLang === "bg") setLang(savedLang);
    setSound(localStorage.getItem(SOUND_KEY) !== "off");
    setSupported(typeof window !== "undefined" && "NDEFReader" in window);
    const url = new URL(window.location.href);
    const code = url.searchParams.get("pair");
    if (code) {
      url.searchParams.delete("pair");
      window.history.replaceState(null, "", url.pathname);
      void pair(code);
    } else {
      setToken(localStorage.getItem(TOKEN_KEY));
    }
    setBooted(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!token) return;
    api<{ name: string; canLink: boolean }>("/api/reader/me").then((me) => {
      if (me) {
        setDeviceName(me.name);
        setCanLink(me.canLink);
      }
    });
  }, [token, api]);

  async function pair(code: string) {
    setPairError(null);
    try {
      const res = await fetch("/api/reader/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!res.ok) {
        setPairError(dicts[lang].readers.badCode);
        return;
      }
      const j = (await res.json()) as { token: string; name: string; canLink: boolean };
      localStorage.setItem(TOKEN_KEY, j.token);
      setToken(j.token);
      setNotice(null);
    } catch {
      setOffline(true);
    }
  }

  /* ---------- Idle reset ---------- */
  const armIdle = () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      setResult(null);
      setFlash(null);
    }, IDLE_MS);
  };

  /* ---------- Card handling ---------- */
  const onCard = useCallback(
    async (rawUid: string) => {
      const uid = normalise(rawUid);
      const now = Date.now();
      if (!uid) {
        play("bad");
        setFlash({ tone: "bad", text: dicts[lang].readers.notFound });
        return;
      }
      if (uid === last.current.uid && now - last.current.at < DEBOUNCE_MS) return;
      last.current = { uid, at: now };

      const m = modeRef.current;
      if (m.kind === "linkTap") {
        const r = await api<{ ok: boolean; error?: string }>("/api/reader/link", { memberId: m.member.id, uid });
        if (r?.ok) {
          play("ok");
          setFlash({ tone: "ok", text: `${dicts[lang].readers.linked} ${m.member.firstName} ${m.member.lastName}` });
          setMode({ kind: "scan" });
          setFound([]);
          setQuery("");
        } else {
          play("bad");
          setFlash({ tone: "bad", text: r?.error === "uidInUse" ? dicts[lang].readers.uidInUse : dicts[lang].readers.offline });
        }
        armIdle();
        return;
      }
      if (m.kind !== "scan") return;

      setBusy(true);
      const r = await api<LookupResult>("/api/reader/lookup", { uid });
      setBusy(false);
      if (!r) return;
      setResult(r);
      const bad = !r.ok || r.today?.status === "COLLECTED";
      setFlash({ tone: bad ? "bad" : "ok" });
      play(bad ? "bad" : "ok");
      armIdle();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, dicts, lang],
  );
  const onCardRef = useRef(onCard);
  onCardRef.current = onCard;

  /* ---------- Web NFC ---------- */
  async function startScan() {
    if (!window.NDEFReader) {
      setSupported(false);
      return;
    }
    // Unlock audio on the user gesture.
    try {
      audio ??= new AudioContext();
      await audio.resume();
    } catch {}
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const reader = new window.NDEFReader();
      await reader.scan({ signal: ctrl.signal });
      reader.onreading = (e) => void onCardRef.current(e.serialNumber);
      reader.onreadingerror = () => {
        play("bad");
        setFlash({ tone: "bad", text: dicts[lang].readers.notFound });
      };
      wantScan.current = true;
      setScanning(true);
      setNfcError(null);
      await keepAwake();
    } catch (e) {
      const name = (e as DOMException)?.name;
      setScanning(false);
      setNfcError(name === "NotAllowedError" ? dicts[lang].readers.denied : dicts[lang].readers.nfcOff);
    }
  }

  async function keepAwake() {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } };
      wakeLock.current = (await nav.wakeLock?.request("screen")) ?? null;
    } catch {}
  }

  // Android pauses NFC when the screen turns off; restart when we come back.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && wantScan.current) void startScan();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  /* ---------- Actions ---------- */
  async function collect() {
    if (!result?.ok || !result.today) return;
    setBusy(true);
    const r = await api<LookupResult>("/api/reader/collect", { orderId: result.today.orderId, memberId: result.member.id });
    setBusy(false);
    if (r) {
      setResult(r);
      setFlash({ tone: "ok", text: R.collectedNow });
      play("ok");
      armIdle();
    }
  }

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const r = await api<Member[]>(`/api/reader/search?q=${encodeURIComponent(query)}`);
    setFound(r ?? []);
  }

  function switchLang(l: Lang) {
    setLang(l);
    localStorage.setItem(LANG_KEY, l);
  }

  function toggleSound() {
    const next = !sound;
    setSound(next);
    localStorage.setItem(SOUND_KEY, next ? "on" : "off");
  }

  function unpair() {
    if (!confirm(R.revokeConfirm)) return;
    abortRef.current?.abort();
    wantScan.current = false;
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setScanning(false);
  }

  /* ---------- Render ---------- */
  if (!booted) return null;

  const bg =
    flash?.tone === "ok" ? "bg-green-600 text-white" : flash?.tone === "bad" ? "bg-red-600 text-white" : "bg-ink text-white";

  const Header = (
    <header className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
      <span className="font-display text-lg font-bold">
        SNAX<span className="text-brand"> Lab</span> <span className="ml-1 text-xs font-normal opacity-70">{deviceName || R.appTitle}</span>
      </span>
      <div className="flex items-center gap-2">
        <button onClick={toggleSound} className="rounded-lg border border-white/30 px-2 py-1 text-xs" aria-pressed={sound}>
          {R.sound} {sound ? "✓" : "✕"}
        </button>
        {(["bg", "en"] as const).map((l) => (
          <button
            key={l}
            onClick={() => switchLang(l)}
            className={`rounded-lg px-2 py-1 text-xs uppercase ${l === lang ? "bg-white text-ink" : "border border-white/30"}`}
          >
            {l}
          </button>
        ))}
      </div>
    </header>
  );

  // ----- Pairing screen -----
  if (!token) {
    return (
      <div className="flex min-h-dvh flex-col bg-ink text-white">
        {Header}
        <main className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <h1 className="font-display text-3xl font-bold">{R.appTitle}</h1>
          {notice && <p className="mt-3 rounded-xl bg-red-600 px-4 py-2 text-sm">{notice}</p>}
          <p className="mt-4 max-w-sm text-white/80">{R.enterCode}</p>
          <form
            className="mt-6 flex w-full max-w-sm flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void pair(pairCode);
            }}
          >
            <input
              value={pairCode}
              onChange={(e) => setPairCode(e.target.value.toUpperCase())}
              maxLength={8}
              autoCapitalize="characters"
              autoComplete="off"
              className="rounded-2xl bg-white px-4 py-4 text-center font-mono text-3xl tracking-[0.3em] text-ink"
              placeholder="XXXXXXXX"
              aria-label={R.pairCode}
            />
            <button className="btn-primary py-4 text-lg">{R.pair}</button>
          </form>
          {pairError && <p className="mt-3 text-red-300">{pairError}</p>}
          {offline && <p className="mt-3 text-amber-300">{R.offline}</p>}
        </main>
      </div>
    );
  }

  // ----- Main screen -----
  return (
    <div className={`flex min-h-dvh flex-col transition-colors duration-200 ${bg}`}>
      {Header}
      {offline && <div className="bg-amber-400 px-5 py-2 text-center text-sm font-medium text-ink">{R.offline}</div>}

      <main className="flex flex-1 flex-col items-center justify-center px-6 py-6 text-center">
        {!supported ? (
          <p className="max-w-md text-xl">{R.unsupported}</p>
        ) : !scanning ? (
          <>
            <button
              onClick={() => void startScan()}
              className="flex h-56 w-56 items-center justify-center rounded-full bg-brand text-2xl font-semibold shadow-2xl active:scale-95"
            >
              {R.start}
            </button>
            <p className="mt-6 max-w-sm text-white/80">{R.startHint}</p>
            {nfcError && <p className="mt-4 max-w-sm rounded-xl bg-red-600 px-4 py-3">{nfcError}</p>}
          </>
        ) : mode.kind === "linkSearch" ? (
          <div className="w-full max-w-md text-left">
            <h2 className="text-center text-2xl font-semibold">{R.linkMode}</h2>
            <form onSubmit={search} className="mt-4 flex gap-2">
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={R.searchPlaceholder}
                className="flex-1 rounded-xl bg-white px-4 py-3 text-ink"
              />
              <button className="btn-primary">{d.common.search}</button>
            </form>
            <ul className="mt-4 space-y-2">
              {found.map((f) => (
                <li key={f.id}>
                  <button
                    onClick={() => setMode({ kind: "linkTap", member: f })}
                    className="w-full rounded-xl bg-white/10 px-4 py-3 text-left hover:bg-white/20"
                  >
                    <span className="font-medium">
                      {f.firstName} {f.lastName}
                    </span>
                    <span className="ml-2 text-sm opacity-70">
                      {f.type === "CHILD" ? `${d.common.grade} ${f.grade}` : d.owner.adults}
                      {f.hasNfc ? ` · NFC ✓` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : mode.kind === "linkTap" ? (
          <div className="max-w-md">
            <Pulse />
            <p className="mt-6 text-2xl">
              {R.tapToLink} <strong>{mode.member.firstName} {mode.member.lastName}</strong>
            </p>
            {mode.member.hasNfc && (
              <p className="mt-2 text-sm opacity-80">
                {mode.member.firstName} {R.alreadyHasCard}
              </p>
            )}
            {flash?.text && <p className="mt-4 rounded-xl bg-black/20 px-4 py-3 text-lg">{flash.text}</p>}
          </div>
        ) : result ? (
          <ResultView result={result} R={R} d={d} nm={nm} lang={lang} busy={busy} onCollect={collect} note={flash?.text} />
        ) : (
          <>
            <Pulse />
            <p className="mt-6 text-3xl font-semibold">{R.ready}</p>
            {flash?.text && <p className="mt-4 rounded-xl bg-black/20 px-4 py-3 text-lg">{flash.text}</p>}
          </>
        )}
      </main>

      {scanning && (
        <footer className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
          {canLink ? (
            mode.kind === "scan" ? (
              <button
                onClick={() => {
                  setResult(null);
                  setFlash(null);
                  setMode({ kind: "linkSearch" });
                }}
                className="rounded-xl border border-white/40 px-4 py-2"
              >
                {R.linkMode}
              </button>
            ) : (
              <button
                onClick={() => {
                  setMode({ kind: "scan" });
                  setFlash(null);
                }}
                className="rounded-xl border border-white/40 px-4 py-2"
              >
                {R.scanMode}
              </button>
            )
          ) : (
            <span />
          )}
          <button onClick={unpair} className="text-xs underline opacity-60">
            {R.unpair}
          </button>
        </footer>
      )}
    </div>
  );
}

function Pulse() {
  return (
    <div className="relative mx-auto h-40 w-40">
      <span className="absolute inset-0 animate-ping rounded-full bg-white/20" />
      <span className="absolute inset-6 rounded-full border-4 border-white/70" />
      <span className="absolute inset-14 rounded-full bg-white/80" />
    </div>
  );
}

function ResultView({
  result,
  R,
  d,
  nm,
  lang,
  busy,
  onCollect,
  note,
}: {
  result: LookupResult;
  R: Dict["readers"];
  d: Dict;
  nm: (x: { nameBg: string; nameEn: string }) => string;
  lang: Lang;
  busy: boolean;
  onCollect: () => void;
  note?: string;
}) {
  if (!result.ok) {
    return <p className="font-display text-5xl font-bold">{result.reason === "notFound" ? R.notFound : R.inactive}</p>;
  }
  const t = result.today;
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString(lang === "bg" ? "bg-BG" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Sofia" });
  return (
    <div className="w-full max-w-xl">
      <p className="text-sm uppercase tracking-widest opacity-80">{R.validCard}</p>
      <p className="mt-2 font-display text-5xl font-bold leading-tight">{result.member.name}</p>
      <p className="mt-1 text-xl opacity-90">
        {result.member.type === "CHILD" ? `${d.common.grade} ${result.member.grade}` : d.owner.adults}
      </p>

      {result.allergens.length > 0 && (
        <p className="mx-auto mt-5 inline-block rounded-2xl bg-white px-5 py-2 text-lg font-semibold text-red-700">
          ⚠ {R.allergies}: {result.allergens.map(nm).join(", ")}
        </p>
      )}

      {result.member.type === "CHILD" && (
        <div className="mt-6 rounded-3xl bg-black/20 p-6">
          <p className="text-sm uppercase tracking-widest opacity-80">{R.todaysMeal}</p>
          {!t ? (
            <p className="mt-2 text-2xl">{R.noMeal}</p>
          ) : t.status === "SKIPPED" ? (
            <p className="mt-2 text-2xl">{R.skipped}</p>
          ) : (
            <>
              <p className="mt-2 text-4xl font-bold">{t.item ? nm(t.item) : R.noSafe}</p>
              {t.status === "COLLECTED" ? (
                <p className="mt-4 text-2xl font-bold">
                  {note === R.collectedNow ? R.collectedNow : `${R.already} ${time(t.collectedAt!)}`}
                </p>
              ) : (
                <button
                  onClick={onCollect}
                  disabled={busy}
                  className="mt-5 w-full rounded-2xl bg-white px-6 py-5 text-2xl font-bold text-green-700 active:scale-[0.98] disabled:opacity-60"
                >
                  {R.collect}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
