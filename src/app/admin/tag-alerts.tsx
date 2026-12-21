"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, BellOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { Alerts } from "./inbox/alerts/route";

const EVERY_MS = 10_000;
const SOUND_KEY = "sde-sound";

/** Two rising notes, twice: short, but loud enough to notice over a machine. */
function chime(context: AudioContext) {
  [0, 0.16, 0.55, 0.71].forEach((delay, index) => {
    const start = context.currentTime + delay;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.type = "triangle";
    tone.frequency.value = index % 2 === 0 ? 880 : 1318.5;
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.6, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.35);
  });
}

/**
 * Tells someone they were tagged, on whichever back office page they have open: a card in the corner, and a
 * sound once they turn it on. Browsers only allow sound after a click, so after the page is reloaded it
 * waits for the next click anywhere, and says so.
 */
export function TagAlerts() {
  const path = usePathname();
  const signedOutPage = path.startsWith("/admin/sign-in") || path.startsWith("/admin/welcome");
  // On phones the Texts page puts the reply box at the bottom right, where the bell would cover it.
  const onTexts = path.startsWith("/admin/texts");
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [sound, setSound] = useState<"off" | "waiting" | "on">("off");
  const audio = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (signedOutPage) return;
    let stopped = false;

    const ready = () => {
      if (audio.current === null || stopped) return;
      setSound(audio.current.state === "running" ? "on" : "waiting");
    };
    const wake = () => {
      if (localStorage.getItem(SOUND_KEY) === "on" && audio.current !== null && audio.current.state !== "running") void audio.current.resume().then(ready);
    };

    async function check() {
      if (localStorage.getItem(SOUND_KEY) === "on" && audio.current === null) {
        audio.current = new AudioContext();
        ready();
      }
      const response = await fetch("/admin/inbox/alerts", { cache: "no-store" }).catch(() => null);
      if (stopped || response === null) return;
      if (!response.ok) {
        if (response.status === 401) setAlerts(null);
        return;
      }
      const next = (await response.json()) as Alerts;
      if (stopped) return;
      setAlerts(next);
      // Remembered across pages and tabs, so one tag sounds once.
      const key = `sde-announced-${next.person}`;
      const announced = localStorage.getItem(key);
      if (next.latest > Number(announced ?? 0)) {
        localStorage.setItem(key, String(next.latest));
        const fresh = announced !== null || next.unread > 0;
        if (fresh && localStorage.getItem(SOUND_KEY) === "on" && audio.current?.state === "running") chime(audio.current);
      }
    }

    void check();
    const timer = setInterval(() => void check(), EVERY_MS);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [signedOutPage]);

  async function toggleSound() {
    if (sound === "on") {
      localStorage.setItem(SOUND_KEY, "off");
      setSound("off");
      return;
    }
    localStorage.setItem(SOUND_KEY, "on");
    audio.current ??= new AudioContext();
    await audio.current.resume();
    setSound("on");
    // So they know what to listen for, and that the speakers work.
    chime(audio.current);
  }

  if (signedOutPage || alerts === null) return null;
  const { newest, unread } = alerts;
  return (
    <aside aria-label="Tags" className="fixed right-4 bottom-4 z-40 flex max-w-[min(22rem,calc(100vw-2rem))] flex-col items-end gap-2 print:hidden">
      <div role="status">
        {newest ? (
          <Link href={`/admin/inbox?phone=${encodeURIComponent(newest.phone)}`} onClick={() => setAlerts({ ...alerts, unread: 0, newest: null })} className="block rounded-2xl border border-lime bg-raised p-4 text-sm shadow-lg hover:bg-charcoal">
            <span className="font-semibold text-lime">{unread === 1 ? "New for you" : `${unread} new for you`}</span>
            <span className="mt-1 block font-semibold">{newest.name}</span>
            <span className="line-clamp-3 block break-words">
              <span className="text-slate">{newest.from}:</span> {newest.note}
            </span>
          </Link>
        ) : null}
      </div>
      {/* Below lg (where the phone menu bar is) it is a small round icon, so it covers less of the page; the words stay for screen readers. */}
      <button
        type="button"
        onClick={() => void toggleSound()}
        className={`flex items-center justify-center gap-2 rounded-full border bg-raised font-semibold max-lg:size-11 max-lg:p-0 ${onTexts ? "max-lg:hidden" : ""} ${sound === "on" ? "h-9 border-line-strong px-3.5 text-xs text-slate hover:text-foreground" : "h-11 border-notice px-5 text-sm text-notice"}`}
      >
        {sound === "on" ? <Bell aria-hidden="true" className="size-4 lg:hidden" /> : <BellOff aria-hidden="true" className="size-4 lg:hidden" />}
        <span className="max-lg:sr-only">{sound === "on" ? "Sound is on" : sound === "waiting" ? "Click to turn the sound back on" : "Turn on sound"}</span>
      </button>
    </aside>
  );
}
