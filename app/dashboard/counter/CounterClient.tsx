"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import type { Dict, Lang } from "@/lib/i18n";
import {
  type LookupResult,
  collect,
  createAdult,
  linkCard,
  lookupCard,
  purchase,
  searchMembers,
} from "./actions";

type Item = { id: string; nameBg: string; nameEn: string; priceCard: string };
type Found = Awaited<ReturnType<typeof searchMembers>>[number];

export function CounterClient({ lang, d, items }: { lang: Lang; d: Dict; items: Item[] }) {
  const C = d.counter;
  const nm = (x: { nameBg: string; nameEn: string }) => (lang === "bg" ? x.nameBg : x.nameEn);
  const [code, setCode] = useState("");
  const [result, setResult] = useState<LookupResult | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  // Keep the scan field focused so a USB NFC / barcode reader always types into it.
  useEffect(() => {
    const refocus = () => {
      const a = document.activeElement;
      if (!a || a === document.body) inputRef.current?.focus();
    };
    const t = setInterval(refocus, 1000);
    return () => clearInterval(t);
  }, []);

  function lookup(value: string) {
    setNotice(null);
    setCart({});
    start(async () => {
      setResult(await lookupCard(value));
      setCode("");
      inputRef.current?.focus();
    });
  }

  const cartTotal = Object.entries(cart).reduce((sum, [id, q]) => {
    const it = items.find((i) => i.id === id);
    return sum + (it ? Number(it.priceCard) * q : 0);
  }, 0);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <section className="card">
          <h1 className="h1">{C.title}</h1>
          <form
            className="mt-4 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              lookup(code);
            }}
          >
            <input
              ref={inputRef}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={C.scanHint}
              className="input text-lg"
              autoComplete="off"
            />
            <button className="btn-primary" disabled={pending}>
              {C.scan}
            </button>
          </form>
          <CameraScan label={C.camera} onCode={lookup} />
        </section>

        {result && !result.ok && (
          <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-6 text-xl font-semibold text-red-800">
            {result.reason === "notFound" ? C.notFound : C.inactive}
          </div>
        )}

        {result?.ok && (
          <section className="card border-2 border-green-300">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-2xl font-semibold">{result.member.name}</p>
                <p className="text-muted">
                  {result.member.type === "CHILD" ? `${d.common.grade} ${result.member.grade}` : d.owner.adults}
                </p>
              </div>
              <span className="badge bg-green-100 px-3 py-1 text-sm text-green-800">{C.valid}</span>
            </div>
            {result.allergens.length > 0 && (
              <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
                {C.allergies}: {result.allergens.map(nm).join(", ")}
              </p>
            )}

            {result.member.type === "CHILD" && (
              <div className="mt-5 rounded-xl bg-cream p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">{C.todaysMeal}</p>
                {!result.today || result.today.status === "SKIPPED" ? (
                  <p className="mt-1 text-lg">{C.noMealToday}</p>
                ) : (
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-2xl font-semibold">{result.today.item ? nm(result.today.item) : d.kitchen.noSafe}</p>
                    {result.today.status === "COLLECTED" ? (
                      <span className="badge bg-amber-100 px-3 py-1 text-sm text-amber-800">
                        {C.alreadyCollected}{" "}
                        {new Date(result.today.collectedAt!).toLocaleTimeString(lang === "bg" ? "bg-BG" : "en-GB", {
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "Europe/Sofia",
                        })}
                      </span>
                    ) : (
                      <button
                        className="btn-primary px-6 py-3 text-base"
                        disabled={pending}
                        onClick={() => start(async () => setResult(await collect(result.today!.orderId, result.member.id)))}
                      >
                        {C.markCollected}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="mt-5">
              <p className="text-sm font-medium">{C.recordPurchase}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {items.map((it) => (
                  <div key={it.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2 text-sm">
                    <span>
                      {nm(it)} <span className="text-muted">€{it.priceCard}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => setCart((c) => ({ ...c, [it.id]: Math.max(0, (c[it.id] ?? 0) - 1) }))}
                        aria-label="-"
                      >
                        −
                      </button>
                      <span className="w-5 text-center">{cart[it.id] ?? 0}</span>
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => setCart((c) => ({ ...c, [it.id]: (c[it.id] ?? 0) + 1 }))}
                        aria-label="+"
                      >
                        +
                      </button>
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="font-semibold">
                  {d.common.total}: €{cartTotal.toFixed(2)}
                </span>
                <button
                  className="btn-ghost"
                  disabled={pending || cartTotal === 0}
                  onClick={() =>
                    start(async () => {
                      const lines = Object.entries(cart).map(([menuItemId, qty]) => ({ menuItemId, qty }));
                      const r = await purchase(result.member.id, lines);
                      if (r) {
                        setNotice(`${C.recorded} · €${r.total}`);
                        setCart({});
                      }
                    })
                  }
                >
                  {d.common.save}
                </button>
              </div>
              {notice && <p className="mt-2 text-sm text-green-700">{notice}</p>}
            </div>
          </section>
        )}
      </div>

      <div className="space-y-6">
        <LinkCard d={d} />
        <NewAdult d={d} />
      </div>
    </div>
  );
}

function LinkCard({ d }: { d: Dict }) {
  const C = d.counter;
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [picked, setPicked] = useState<Found | null>(null);
  const [uid, setUid] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="card">
      <h2 className="h2">{C.linkCard}</h2>
      <p className="mt-1 text-xs text-muted">{C.linkHint}</p>
      {!picked ? (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => setFound(await searchMembers(q)));
          }}
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} className="input" placeholder={d.common.name} />
          <button className="btn-ghost" disabled={pending}>
            {d.common.search}
          </button>
        </form>
      ) : (
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await linkCard(picked.id, uid);
              setMsg(r.ok ? { ok: true, text: C.linked } : { ok: false, text: r.error === "uidInUse" ? C.uidInUse : "Error" });
              if (r.ok) {
                setPicked(null);
                setUid("");
                setFound([]);
                setQ("");
              }
            });
          }}
        >
          <p className="text-sm font-medium">
            {picked.firstName} {picked.lastName}
          </p>
          <input autoFocus value={uid} onChange={(e) => setUid(e.target.value)} className="input" placeholder="NFC UID" />
          <div className="flex gap-2">
            <button className="btn-primary btn-sm" disabled={pending || !uid}>
              {d.common.save}
            </button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setPicked(null)}>
              {d.common.cancel}
            </button>
          </div>
        </form>
      )}
      {!picked && found.length > 0 && (
        <ul className="mt-3 divide-y divide-line text-sm">
          {found.map((f) => (
            <li key={f.id} className="flex items-center justify-between py-2">
              <span>
                {f.firstName} {f.lastName}{" "}
                <span className="text-muted">{f.type === "CHILD" ? `· ${f.grade}` : ""}</span>
                {f.nfcUid && <span className="ml-1 text-xs text-green-700">NFC ✓</span>}
              </span>
              <button className="btn-ghost btn-sm" onClick={() => setPicked(f)}>
                {d.common.edit}
              </button>
            </li>
          ))}
        </ul>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}

function NewAdult({ d }: { d: Dict }) {
  const C = d.counter;
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <section className="card">
      <h2 className="h2">{C.addAdult}</h2>
      <form
        ref={formRef}
        className="mt-3 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          start(async () => {
            const r = await createAdult({
              firstName: String(f.get("firstName") ?? ""),
              lastName: String(f.get("lastName") ?? ""),
              contact: String(f.get("contact") ?? ""),
              uid: String(f.get("uid") ?? ""),
            });
            setMsg(r.ok ? { ok: true, text: "✓" } : { ok: false, text: r.error === "uidInUse" ? C.uidInUse : "Error" });
            if (r.ok) formRef.current?.reset();
          });
        }}
      >
        <input name="firstName" required placeholder={d.family.firstName} className="input" />
        <input name="lastName" placeholder={d.family.lastName} className="input" />
        <input name="contact" placeholder={C.contact} className="input" />
        <input name="uid" placeholder="NFC UID" className="input" />
        <button className="btn-primary btn-sm" disabled={pending}>
          {d.common.add}
        </button>
      </form>
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}

/** Optional camera QR scanning via the browser's BarcodeDetector (Chrome/Edge/Android). */
function CameraScan({ label, onCode }: { label: string; onCode: (c: string) => void }) {
  const [on, setOn] = useState(false);
  const [supported, setSupported] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => setSupported(typeof window !== "undefined" && "BarcodeDetector" in window), []);
  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const detector = new (window as any).BarcodeDetector({ formats: ["qr_code"] });
    (async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (!videoRef.current) return;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      const tick = async () => {
        if (stopped || !videoRef.current) return;
        const codes = await detector.detect(videoRef.current).catch(() => []);
        if (codes.length) {
          onCode(codes[0].rawValue);
          setOn(false);
          return;
        }
        raf = requestAnimationFrame(tick);
      };
      tick();
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, onCode]);
  if (!supported) return null;
  return (
    <div className="mt-3">
      <button type="button" className="text-xs text-muted underline" onClick={() => setOn((v) => !v)}>
        {label}
      </button>
      {on && <video ref={videoRef} className="mt-2 w-full max-w-xs rounded-xl" muted playsInline />}
    </div>
  );
}
