import { useEffect, useMemo, useRef, useState } from "react";
import { CONSOLE_SCRIPT, buildEntries, fairIndex, parseHandles, readCommentsFile, textToComments } from "./giveaway.js";
import { Icon, PageHead, logo } from "./ui.jsx";

// /admin/giveaway: pick the winner of an Instagram giveaway.
//
//  1. Load the comments of the post: a file from a comment exporter (CSV,
//     Excel, JSON or TXT) or the comments pasted straight from Instagram.
//  2. The rules turn comments into entries: tag N friends, one entry per
//     person (or one per comment), our own account and past winners left out.
//  3. The wheel picks the winner fairly (crypto random) BEFORE it spins, then
//     spins slowly onto that name, for the suspense.
//  4. Staff check that the winner follows Tippin' Cowgirl (the profile shows
//     "Follow back") and confirm, or spin again without her.
//
// Winners are kept on this device (localStorage), so next Friday's draw can
// leave them out. Nothing is sent anywhere.

const WINNERS_KEY = "tc-giveaway-winners";
const RULES_KEY = "tc-giveaway-rules";
const SPEEDS = [
  { id: 10, name: "Quick", sub: "10 s" },
  { id: 20, name: "Suspense", sub: "20 s" },
  { id: 35, name: "Drama", sub: "35 s" },
];
const COLORS = ["#e8674a", "#faf1e2", "#22a493", "#2a1c13", "#f4b9a6", "#b04e28"];
const INK = { "#e8674a": "#fff", "#faf1e2": "#2b1a10", "#22a493": "#fff", "#2a1c13": "#faf1e2", "#f4b9a6": "#2b1a10", "#b04e28": "#fff" };

const store = {
  get(k, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(k));
      return v ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* private mode */
    }
  },
};

const today = () => new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

export default function GiveawayScreen() {
  const saved = store.get(RULES_KEY, {});
  const [comments, setComments] = useState(null);
  const [source, setSource] = useState("");
  const [paste, setPaste] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [minTags, setMinTags] = useState(saved.minTags ?? 3);
  const [perPerson, setPerPerson] = useState(saved.perPerson ?? "one");
  const [excludeText, setExcludeText] = useState(saved.exclude ?? "tippincowgirl");
  const [skipPast, setSkipPast] = useState(saved.skipPast ?? true);
  const [title, setTitle] = useState(`Boots giveaway, ${today()}`);
  const [speed, setSpeed] = useState(saved.speed ?? 20);
  const [sound, setSound] = useState(saved.sound ?? true);
  const [winners, setWinners] = useState(() => store.get(WINNERS_KEY, []));
  const [removed, setRemoved] = useState(() => new Set());
  const [showOut, setShowOut] = useState(false);

  useEffect(() => store.set(RULES_KEY, { minTags, perPerson, exclude: excludeText, skipPast, speed, sound }), [minTags, perPerson, excludeText, skipPast, speed, sound]);
  useEffect(() => store.set(WINNERS_KEY, winners), [winners]);

  const result = useMemo(() => {
    if (!comments) return null;
    const pastWinners = skipPast ? new Set(winners.map((w) => w.user)) : new Set();
    return buildEntries(comments, { minTags, perPerson, exclude: parseHandles(excludeText), pastWinners });
  }, [comments, minTags, perPerson, excludeText, skipPast, winners]);

  const entries = useMemo(() => (result ? result.entries.filter((e) => !removed.has(e.user)) : []), [result, removed]);
  const people = new Set(entries.map((e) => e.user)).size;

  const load = (list, label) => {
    setLoadError("");
    if (!list.length) {
      setLoadError("We could not find any usernames in that. Try the CSV or Excel file from the exporter, or paste the comments again.");
      return;
    }
    setComments(list);
    setSource(label);
    setRemoved(new Set());
  };

  const onFile = async (file) => {
    if (!file) return;
    try {
      load(await readCommentsFile(file), file.name);
    } catch (e) {
      setLoadError(e.message === "old-excel" ? "That is an old Excel file (.xls). Save it as .xlsx or CSV and try again." : "That file could not be read. Try the CSV version.");
    }
  };

  const confirmWinner = (entry) => {
    setWinners((w) => [{ user: entry.user, text: entry.texts[0] || "", giveaway: title, at: new Date().toISOString() }, ...w]);
  };

  return (
    <>
      <PageHead title="Giveaway" sub="Pick a winner from the comments of an Instagram post, with a wheel and a lot of suspense." />

      <div className="gw-grid">
        <section className="ad-card gw-step">
          <div className="ad-card-h">
            <span className="gw-num">1</span>
            <div>
              <h2>Load the comments</h2>
              <p>A file from a comment exporter, or paste them.</p>
            </div>
          </div>

          <label
            className="gw-drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              onFile(e.dataTransfer.files?.[0]);
            }}
          >
            <input type="file" accept=".csv,.tsv,.xlsx,.json,.txt" className="ad-sr" onChange={(e) => onFile(e.target.files?.[0])} data-testid="gw-file" />
            <Icon name="inbox" size={28} />
            <b>{source ? source : "Drop the file here or tap to choose"}</b>
            <span>{comments ? `${comments.length} comments loaded` : "CSV, Excel (.xlsx), JSON or TXT"}</span>
          </label>

          <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={() => setShowPaste(!showPaste)} style={{ marginTop: 10 }}>
            {showPaste ? "Hide" : "Or paste the comments"}
          </button>
          {showPaste && (
            <div style={{ marginTop: 10 }}>
              <textarea
                className="ad-input gw-paste"
                rows={6}
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder={"Copy the comments from Instagram on a computer and paste them here.\nOr one per line: username comment"}
                data-testid="gw-paste"
              />
              <button type="button" className="ad-btn ad-btn--sm" style={{ marginTop: 8 }} onClick={() => load(textToComments(paste), "Pasted comments")} disabled={!paste.trim()}>
                Use these comments
              </button>
            </div>
          )}
          {loadError && (
            <p className="gw-error" role="alert">
              {loadError}
            </p>
          )}

          <details className="gw-help">
            <summary>How do I get the comments?</summary>
            <ol>
              <li>On a computer, in Chrome, open the Chrome Web Store and install a free Instagram comment exporter (search "export Instagram comments").</li>
              <li>Sign in to the Tippin' Cowgirl Instagram in that Chrome and open the giveaway post.</li>
              <li>Click the extension, export the comments as CSV or Excel and drop the file here.</li>
            </ol>
            <p>Some exporters are free only up to 100 comments per post. If the post has more, check the file has them all.</p>
            <p className="gw-help-h">No extension? Use the console</p>
            <ol>
              <li>On a computer, in Chrome, sign in to Instagram (any account works if the profile is public) and open the giveaway post.</li>
              <li>Press F12 (Mac: Cmd + Option + J) and open the Console tab.</li>
              <li>Copy the script, paste it there and press Enter. The first time, Chrome asks you to type allow pasting.</li>
              <li>Wait until it says Done. A CSV downloads by itself: drop it here.</li>
            </ol>
            <CopyScript />
          </details>
        </section>

        <section className="ad-card gw-step">
          <div className="ad-card-h">
            <span className="gw-num">2</span>
            <div>
              <h2>Rules</h2>
              <p>Who gets into the wheel.</p>
            </div>
          </div>

          <label className="ad-label" htmlFor="gw-title">
            Giveaway
          </label>
          <input id="gw-title" className="ad-input" value={title} onChange={(e) => setTitle(e.target.value)} />

          <span className="ad-label" style={{ marginTop: 14 }}>
            Friends tagged, at least
          </span>
          <div className="ad-seg" role="group" aria-label="Friends tagged">
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" aria-pressed={minTags === n} onClick={() => setMinTags(n)}>
                {n === 0 ? "Any" : n}
              </button>
            ))}
          </div>

          <span className="ad-label" style={{ marginTop: 14 }}>
            Entries
          </span>
          <div className="ad-seg" role="group" aria-label="Entries">
            <button type="button" aria-pressed={perPerson === "one"} onClick={() => setPerPerson("one")}>
              One per person
            </button>
            <button type="button" aria-pressed={perPerson === "each"} onClick={() => setPerPerson("each")}>
              One per comment
            </button>
          </div>

          <label className="ad-label" htmlFor="gw-exclude" style={{ marginTop: 14 }}>
            Leave out these accounts
          </label>
          <input id="gw-exclude" className="ad-input" value={excludeText} onChange={(e) => setExcludeText(e.target.value)} placeholder="tippincowgirl, staff accounts" />

          <label className="gw-check" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={skipPast} onChange={(e) => setSkipPast(e.target.checked)} />
            Leave out past winners ({winners.length})
          </label>

          {result && (
            <div className="gw-stats" data-testid="gw-stats">
              <div>
                <b>{result.comments}</b>
                <span>comments</span>
              </div>
              <div>
                <b>{result.people}</b>
                <span>people</span>
              </div>
              <div className="gw-stats-in">
                <b>{people}</b>
                <span>in the wheel</span>
              </div>
            </div>
          )}
          {result && (result.out.length > 0 || removed.size > 0) && (
            <>
              <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={() => setShowOut(!showOut)} style={{ marginTop: 10 }}>
                {showOut ? "Hide" : "See"} who is out ({result.out.length + removed.size})
              </button>
              {showOut && (
                <ul className="gw-out">
                  {[...removed].map((u) => (
                    <li key={`r-${u}`}>
                      <a href={`https://instagram.com/${u}`} target="_blank" rel="noreferrer">
                        @{u}
                      </a>
                      <span>Did not qualify (removed in this draw)</span>
                    </li>
                  ))}
                  {result.out.map((o) => (
                    <li key={o.user}>
                      <a href={`https://instagram.com/${o.user}`} target="_blank" rel="noreferrer">
                        @{o.user}
                      </a>
                      <span>{o.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      </div>

      <Wheel
        entries={entries}
        speed={speed}
        setSpeed={setSpeed}
        sound={sound}
        setSound={setSound}
        title={title}
        onConfirm={confirmWinner}
        onDisqualify={(e) => setRemoved((r) => new Set(r).add(e.user))}
      />

      <section className="ad-card" style={{ marginTop: 16 }}>
        <div className="ad-card-h">
          <div>
            <h2>Winners</h2>
            <p>Saved on this device. Past winners stay out of the next draws.</p>
          </div>
        </div>
        {winners.length === 0 ? (
          <p className="ad-muted">No winners yet.</p>
        ) : (
          <ul className="gw-winners" data-testid="gw-winners">
            {winners.map((w, i) => (
              <li key={`${w.user}-${w.at}`}>
                <a href={`https://instagram.com/${w.user}`} target="_blank" rel="noreferrer">
                  @{w.user}
                </a>
                <span>{w.giveaway}</span>
                <span className="ad-muted">{new Date(w.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                <button
                  type="button"
                  className="ad-iconbtn"
                  aria-label={`Remove @${w.user}`}
                  onClick={() => {
                    if (window.confirm(`Remove @${w.user} from the winners list?`)) setWinners((all) => all.filter((_, j) => j !== i));
                  }}
                >
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function CopyScript() {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="ad-btn ad-btn--sm"
      data-testid="gw-copy-script"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(CONSOLE_SCRIPT);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          window.prompt("Copy the script:", CONSOLE_SCRIPT);
        }
      }}
    >
      {done ? "Copied" : "Copy the script"}
    </button>
  );
}

// ---- the wheel -----------------------------------------------------------------------------

function useAudio(on) {
  const ctx = useRef(null);
  const get = () => {
    if (!on) return null;
    if (!ctx.current) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx.current = new AC();
    }
    if (ctx.current.state === "suspended") ctx.current.resume();
    return ctx.current;
  };
  const beep = (freq, dur, vol, type = "square", when = 0) => {
    const a = get();
    if (!a) return;
    const t = a.currentTime + when;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  };
  return {
    prime: get,
    tick: () => beep(1900, 0.025, 0.05),
    win: () => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => beep(f, 0.5, 0.09, "triangle", i * 0.12));
    },
  };
}

function Wheel({ entries, speed, setSpeed, sound, setSound, title, onConfirm, onDisqualify }) {
  const stage = useRef(null);
  const canvas = useRef(null);
  const face = useRef(null);
  const ticker = useRef(null);
  const rot = useRef(0);
  const raf = useRef(0);
  const [spinning, setSpinning] = useState(false);
  const [winner, setWinner] = useState(null);
  const [size, setSize] = useState(520);
  const audio = useAudio(sound);
  const n = entries.length;

  // Full screen: the stage covers the whole window (works on every phone,
  // iPhone included, where Safari has no real full screen for a page), and
  // where the browser allows it, real full screen on top.
  const [present, setPresent] = useState(false);
  const realFs = useRef(false);
  const wheelBox = useRef(null);

  // size to the card, or to the screen when presenting
  useEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    const fit = () => {
      const w = el.clientWidth - 24;
      let h = 640;
      if (present) {
        const vh = window.visualViewport?.height || window.innerHeight;
        const used = el.scrollHeight - (wheelBox.current?.offsetHeight || 0);
        h = vh - used - 8;
      }
      setSize((old) => {
        const next = Math.max(220, Math.floor(Math.min(w, h)));
        return Math.abs(next - old) > 2 ? next : old;
      });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener("resize", fit);
    window.visualViewport?.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
      window.visualViewport?.removeEventListener("resize", fit);
    };
  }, [present]);

  useEffect(() => {
    if (!present) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => e.key === "Escape" && !document.fullscreenElement && setPresent(false);
    const onFs = () => {
      if (realFs.current && !(document.fullscreenElement || document.webkitFullscreenElement)) {
        realFs.current = false;
        setPresent(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("webkitfullscreenchange", onFs);
    };
  }, [present]);

  // the wheel face, drawn once per entries/size, then only rotated
  useEffect(() => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(size * dpr);
    const off = document.createElement("canvas");
    off.width = off.height = px;
    const c = off.getContext("2d");
    const R = px / 2;
    c.translate(R, R);
    if (!n) {
      c.fillStyle = "#f3e9d9";
      c.beginPath();
      c.arc(0, 0, R - 4 * dpr, 0, Math.PI * 2);
      c.fill();
    } else {
      const s = (Math.PI * 2) / n;
      const palette = n % COLORS.length === 1 ? COLORS.slice(0, 5) : COLORS;
      for (let i = 0; i < n; i++) {
        const col = palette[i % palette.length];
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, R - 4 * dpr, -Math.PI / 2 + i * s, -Math.PI / 2 + (i + 1) * s);
        c.closePath();
        c.fillStyle = col;
        c.fill();
        if (n <= 160) {
          c.strokeStyle = "rgba(43,26,16,.18)";
          c.lineWidth = Math.max(0.5, dpr * 0.8);
          c.stroke();
        }
      }
      // names along the radius, while they still fit
      const arc = s * R * 0.72;
      const fs = Math.min(22 * dpr, arc * 0.62, (R * 0.6) / 7);
      if (fs >= 7 * dpr) {
        c.textAlign = "right";
        c.textBaseline = "middle";
        c.font = `800 ${fs}px Satoshi, system-ui, sans-serif`;
        for (let i = 0; i < n; i++) {
          const col = palette[i % palette.length];
          c.save();
          c.rotate(-Math.PI / 2 + (i + 0.5) * s);
          c.fillStyle = INK[col];
          let label = `@${entries[i].user}`;
          const maxW = R * 0.66;
          while (label.length > 4 && c.measureText(label).width > maxW) label = `${label.slice(0, -2)}…`;
          c.fillText(label, R - 18 * dpr, 0);
          c.restore();
        }
      }
    }
    // rim
    c.beginPath();
    c.arc(0, 0, R - 3 * dpr, 0, Math.PI * 2);
    c.lineWidth = 6 * dpr;
    c.strokeStyle = "#2a1c13";
    c.stroke();
    face.current = off;
    draw();
    if (ticker.current) ticker.current.textContent = n ? `@${entries[indexAt(rot.current)].user}` : "Load the comments to fill the wheel";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, size]);

  const indexAt = (r) => {
    if (!n) return 0;
    const s = (Math.PI * 2) / n;
    const theta = (((-r % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    return Math.min(n - 1, Math.floor(theta / s));
  };

  const draw = () => {
    const cv = canvas.current;
    const f = face.current;
    if (!cv || !f) return;
    if (cv.width !== f.width) cv.width = cv.height = f.width;
    const c = cv.getContext("2d");
    const R = cv.width / 2;
    c.clearRect(0, 0, cv.width, cv.height);
    c.save();
    c.translate(R, R);
    c.rotate(rot.current);
    c.drawImage(f, -R, -R);
    c.restore();
  };

  const spin = () => {
    if (!n || spinning) return;
    audio.prime();
    setWinner(null);
    const w = fairIndex(n);
    const s = (Math.PI * 2) / n;
    const jitter = (fairIndex(1000) / 1000 - 0.5) * 0.7;
    const theta = (w + 0.5 + jitter) * s;
    const r0 = rot.current % (Math.PI * 2);
    rot.current = r0;
    const turns = Math.round(speed * 0.55) + 3;
    const to = r0 + turns * Math.PI * 2 + ((((-theta - r0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    const ms = speed * 1000;
    const start = performance.now();
    let last = indexAt(r0);
    let lastTick = 0;
    setSpinning(true);
    const step = (now) => {
      const t = Math.min(1, (now - start) / ms);
      // fast start, a long slow crawl at the end
      const e = 1 - Math.pow(1 - t, 4.2);
      rot.current = r0 + (to - r0) * e;
      draw();
      const i = indexAt(rot.current);
      if (i !== last) {
        last = i;
        if (ticker.current) ticker.current.textContent = `@${entries[i].user}`;
        if (now - lastTick > 38) {
          audio.tick();
          lastTick = now;
        }
      }
      if (t < 1) raf.current = requestAnimationFrame(step);
      else {
        setTimeout(() => {
          setSpinning(false);
          setWinner(entries[w]);
          audio.win();
        }, 700);
      }
    };
    raf.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const fullscreen = () => {
    const el = stage.current;
    if (!el) return;
    if (present) {
      setPresent(false);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else if (document.webkitFullscreenElement) document.webkitExitFullscreen?.();
      realFs.current = false;
      return;
    }
    setPresent(true);
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) {
      try {
        const p = req.call(el);
        realFs.current = true;
        p?.catch?.(() => {
          realFs.current = false;
        });
      } catch {
        realFs.current = false;
      }
    }
  };

  return (
    <section className={`ad-card gw-stage${present ? " is-present" : ""}`} ref={stage} style={{ marginTop: present ? 0 : 16 }} data-testid="gw-stage">
      <div className="ad-card-h gw-stage-h">
        <span className="gw-num">3</span>
        <div>
          <h2>Spin</h2>
          <p>{title}</p>
        </div>
        <div className="gw-controls">
          <div className="ad-seg" role="group" aria-label="Spin length">
            {SPEEDS.map((sp) => (
              <button key={sp.id} type="button" aria-pressed={speed === sp.id} onClick={() => setSpeed(sp.id)} disabled={spinning} title={sp.sub}>
                {sp.name}
              </button>
            ))}
          </div>
          <button type="button" className="ad-iconbtn" aria-pressed={sound} aria-label={sound ? "Sound on" : "Sound off"} onClick={() => setSound(!sound)} title={sound ? "Sound on" : "Sound off"}>
            <span aria-hidden style={{ fontSize: 16 }}>{sound ? "🔊" : "🔇"}</span>
          </button>
          <button type="button" className={`ad-btn ad-btn--sm ${present ? "" : "ad-btn--ghost"}`} onClick={fullscreen} data-testid="gw-full">
            {present ? "Exit" : "Full screen"}
          </button>
        </div>
      </div>

      <div className="gw-ticker" ref={ticker} aria-live="off" data-testid="gw-ticker" />

      <div className="gw-wheel" ref={wheelBox} style={{ width: size, height: size }}>
        <span className="gw-pointer" aria-hidden />
        <canvas ref={canvas} style={{ width: size, height: size }} aria-label={`Wheel with ${n} entries`} role="img" />
        <img className="gw-hub" src={logo} alt="" />
      </div>

      <button type="button" className="ad-btn ad-btn--coral gw-spin" onClick={spin} disabled={!n || spinning} data-testid="gw-spin">
        {spinning ? "Spinning…" : winner ? "Spin again" : n ? `Spin (${new Set(entries.map((e) => e.user)).size} in the wheel)` : "Load the comments first"}
      </button>

      {winner && (
        <WinnerCard
          entry={winner}
          onConfirm={() => {
            onConfirm(winner);
            setWinner({ ...winner, confirmed: true });
          }}
          onDisqualify={() => {
            onDisqualify(winner);
            setWinner(null);
          }}
          onClose={() => setWinner(null)}
        />
      )}
    </section>
  );
}

function Confetti() {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    const c = cv.getContext("2d");
    const W = (cv.width = cv.offsetWidth);
    const H = (cv.height = cv.offsetHeight);
    const bits = Array.from({ length: 140 }, () => ({
      x: W / 2 + (Math.random() - 0.5) * 80,
      y: H * 0.35,
      vx: (Math.random() - 0.5) * 14,
      vy: -Math.random() * 14 - 4,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.4,
      w: 6 + Math.random() * 6,
      col: COLORS[Math.floor(Math.random() * COLORS.length)],
    }));
    let id = 0;
    const start = performance.now();
    const frame = (now) => {
      c.clearRect(0, 0, W, H);
      for (const b of bits) {
        b.vy += 0.35;
        b.vx *= 0.99;
        b.x += b.vx;
        b.y += b.vy;
        b.r += b.vr;
        c.save();
        c.translate(b.x, b.y);
        c.rotate(b.r);
        c.fillStyle = b.col;
        c.fillRect(-b.w / 2, -b.w / 4, b.w, b.w / 2);
        c.restore();
      }
      if (now - start < 3500) id = requestAnimationFrame(frame);
      else c.clearRect(0, 0, W, H);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, []);
  return <canvas ref={ref} className="gw-confetti" aria-hidden />;
}

function WinnerCard({ entry, onConfirm, onDisqualify, onClose }) {
  const [follows, setFollows] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = `https://instagram.com/${entry.user}`;
  const message = `Congrats @${entry.user}, you're our winner... as of right now 👀🤠 Check your DMs, cowgirl!`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* no clipboard */
    }
  };
  return (
    <div className="gw-win" role="dialog" aria-modal="true" aria-label="Winner" data-testid="gw-winner">
      <Confetti />
      <div className="gw-win-card">
        <button type="button" className="ad-iconbtn gw-win-x" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
        <p className="ad-eyebrow">{entry.confirmed ? "Confirmed winner" : "And the winner is"}</p>
        <h3 className="gw-win-name">@{entry.user}</h3>
        {entry.texts[0] && <blockquote className="gw-win-quote">“{entry.texts[0]}”</blockquote>}
        <p className="ad-muted" style={{ margin: "6px 0 0", fontSize: 13 }}>
          Tagged {entry.tags.length} {entry.tags.length === 1 ? "friend" : "friends"} · {entry.comments} {entry.comments === 1 ? "comment" : "comments"}
        </p>

        {!entry.confirmed ? (
          <>
            <div className="gw-verify">
              <a className="ad-btn ad-btn--sm" href={url} target="_blank" rel="noreferrer">
                Open the profile
              </a>
              <p>
                Open it from the Tippin' Cowgirl account. If the profile shows a <b>Follow back</b> button, they follow us. If it only says <b>Follow</b>, they do not.
              </p>
              <label className="gw-check">
                <input type="checkbox" checked={follows} onChange={(e) => setFollows(e.target.checked)} data-testid="gw-follows" />
                Follows Tippin' Cowgirl
              </label>
            </div>
            <div className="gw-win-actions">
              <button type="button" className="ad-btn ad-btn--coral" onClick={onConfirm} disabled={!follows} data-testid="gw-confirm">
                Confirm winner
              </button>
              <button type="button" className="ad-btn ad-btn--ghost" onClick={onDisqualify} data-testid="gw-disqualify">
                Does not qualify, take them out
              </button>
            </div>
          </>
        ) : (
          <div className="gw-win-actions">
            <button type="button" className="ad-btn ad-btn--coral" onClick={copy}>
              {copied ? "Copied" : "Copy a comment for them"}
            </button>
            <a className="ad-btn ad-btn--ghost" href={url} target="_blank" rel="noreferrer">
              Send a DM on Instagram
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
