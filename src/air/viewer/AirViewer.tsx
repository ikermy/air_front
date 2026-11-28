"use client";

import React, { useEffect, useRef, useState } from "react";
import { grpc } from "@improbable-eng/grpc-web";
import { RelayFrame, WatchRequest } from "../gen/air/v1/air_pb";
import { getAuthToken, refreshToken } from "../../utils/easyUtils";

type Origin = "mic" | "loopback" | "screenshot" | "text";

interface ViewerState {
  answers: Record<string, string[]>;
  selected: Origin;
  unseen: Record<string, boolean>;
  mic: boolean;
  loopback: boolean;
  buffer: number;
  srcCtx: number;
  interim: string;
  finals: { text: string; at: number }[];
  connected: boolean;
  spark: boolean;
  font: number;
}

const ORIGINS: [Origin, string][] = [
  ["mic", "mic"],
  ["loopback", "lop"],
  ["screenshot", "src"],
  ["text", "txt"],
];

const HOLD_MS = 3500;
const FADE_MS = 1500;

function initialState(): ViewerState {
  const font = typeof window !== "undefined"
    ? Math.min(48, Math.max(10, parseInt(localStorage.getItem("air_phantom_font") || "18", 10) || 18))
    : 18;
  return {
    answers: {},
    selected: "mic",
    unseen: {},
    mic: false,
    loopback: false,
    buffer: 0,
    srcCtx: 0,
    interim: "",
    finals: [],
    connected: false,
    spark: false,
    font,
  };
}

function currentAnswer(s: ViewerState, origin: string): string {
  const list = s.answers[origin] || [];
  return list.length ? list[list.length - 1] : "";
}

function reduceEvent(s: ViewerState, ev: any): ViewerState {
  switch (ev?.type) {
    case "status":
      return {
        ...s,
        mic: !!ev.mic,
        loopback: !!ev.loopback,
        buffer: ev.count || 0,
        connected: true,
      };

    case "stt": {
      if (ev.final) {
        const text = String(ev.text || "").trim();
        if (!text) return { ...s, interim: "" };
        const finals = [...s.finals, { text, at: Date.now() }].slice(-30);
        return { ...s, finals, interim: "" };
      }
      return { ...s, interim: String(ev.text || "") };
    }

    case "request_started": {
      const origin = ev.origin as Origin;
      if (!origin) return s;
      const list = s.answers[origin] || [];
      const shown = s.selected === origin || !currentAnswer(s, s.selected).trim();
      const selected = shown ? origin : s.selected;
      return {
        ...s,
        answers: { ...s.answers, [origin]: [...list, ""].slice(-20) },
        selected,
        unseen: shown ? { ...s.unseen, [origin]: false } : s.unseen,
        srcCtx: origin === "screenshot" ? 0 : s.srcCtx,
      };
    }

    case "answer_delta": {
      const origin = ev.origin as Origin;
      if (!origin) return s;
      const list = s.answers[origin] || [];
      const text = String(ev.text || "");
      const prev = list.length ? list[list.length - 1] : "";
      const wasBlank = !prev.trim();
      const next = list.length ? [...list.slice(0, -1), prev + text] : [text];
      const first = wasBlank && !!text.trim();
      const currentEmpty = !currentAnswer(s, s.selected).trim();
      const selected = currentEmpty ? origin : s.selected;
      return {
        ...s,
        answers: { ...s.answers, [origin]: next },
        selected,
        unseen: first && selected !== origin ? { ...s.unseen, [origin]: true } : s.unseen,
        spark: first ? !s.spark : s.spark,
      };
    }

    case "answer_done": {
      const origin = ev.origin as Origin;
      if (!origin) return s;
      const list = s.answers[origin] || [];
      const msg = String(ev.message || "").trim();
      const prev = list.length ? list[list.length - 1] : "";
      let next = list;
      if (!prev.trim() && msg) {
        next = list.length ? [...list.slice(0, -1), ev.message] : [ev.message];
      } else if (!prev.trim()) {
        next = list.slice(0, -1);
      }
      const currentEmpty = !currentAnswer(s, s.selected).trim();
      const selected = currentEmpty ? origin : s.selected;
      return {
        ...s,
        answers: { ...s.answers, [origin]: next },
        selected,
        srcCtx: origin === "screenshot" ? 0 : s.srcCtx,
      };
    }

    case "tab": {
      const dir = Number(ev.tab || 0);
      if (!dir) return s;
      const idx = Math.max(0, ORIGINS.findIndex(([o]) => o === s.selected));
      const next = ORIGINS[((idx + dir) % ORIGINS.length + ORIGINS.length) % ORIGINS.length][0];
      return { ...s, selected: next, unseen: { ...s.unseen, [next]: false } };
    }

    case "screenshot_added":
      return { ...s, buffer: ev.count || 0 };

    case "screenshot_cleared":
      return { ...s, buffer: 0, srcCtx: 0 };

    case "screenshot_context":
      return { ...s, srcCtx: ev.count || 0 };

    case "context_reset":
      return { ...initialState(), connected: s.connected, font: s.font };

    case "error":
      return s;

    default:
      return s;
  }
}

export default function AirViewer() {
  const [state, setState] = useState<ViewerState>(() => initialState());
  const [error, setError] = useState("");
  const [hasToken, setHasToken] = useState(false);
  const streamRef = useRef<any>(null);
  const reconnectRef = useRef<any>(null);
  const sessionRef = useRef("");
  const codeRef = useRef("");
  const wakeRef = useRef<any>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    sessionRef.current = params.get("session") || "";
    codeRef.current = params.get("code") || "";
    void connect();
    return () => {
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      try { streamRef.current?.close(); } catch { /* ignore */ }
      try { wakeRef.current?.release?.(); } catch { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function connect() {
    let token = getAuthToken();
    if (!token) {
      token = await refreshToken({ logoutOnFail: false });
    }
    if (!token) {
      setError("Войдите в аккаунт, чтобы открыть viewer.");
      return;
    }
    setHasToken(true);

    // Claim идемпотентен: для уже активной сессии с тем же кодом вернёт успех.
    if (sessionRef.current && codeRef.current) {
      try {
        await fetch("/v1/air/session/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ session_id: sessionRef.current, pairing_code: codeRef.current }),
        });
      } catch {
        // claim не критичен для уже активной сессии; Watch проверит доступ
      }
    }

    watch(token);
  }

  function watch(token: string) {
    if (!sessionRef.current) {
      setError("В ссылке нет session. Откройте QR заново.");
      return;
    }
    const method = {
      methodName: "Watch",
      service: { serviceName: "air.v1.AirData" },
      requestStream: false,
      responseStream: true,
      requestType: WatchRequest,
      responseType: RelayFrame,
    } as any;

    const req = new WatchRequest();
    req.setSessionId(sessionRef.current);
    req.setPairingCode(codeRef.current);

    const metadata = new grpc.Metadata();
    metadata.set("authorization", `Bearer ${token}`);

    const host = process.env.NEXT_PUBLIC_GRPC_WEB_HOST || (window.location.protocol === "http:"
        ? `http://${window.location.hostname}:50444`
        : `https://${window.location.hostname}:50443`);
    try {
      streamRef.current = grpc.invoke(method, {
        host,
        metadata,
        request: req as any,
        onMessage: (frame: any) => {
          try {
            const raw = frame.getPayload_asU8 ? frame.getPayload_asU8() : frame.getPayload();
            const text = new TextDecoder().decode(raw);
            const ev = JSON.parse(text);
            setState((prev) => reduceEvent(prev, ev));
          } catch (e) {
            console.warn("air viewer: bad frame", e);
          }
        },
        onEnd: (code: number) => {
          setState((prev) => ({ ...prev, connected: false }));
          if (code === 0) return;
          if (reconnectRef.current) clearTimeout(reconnectRef.current);
          reconnectRef.current = setTimeout(async () => {
            let t = getAuthToken();
            if (!t) t = await refreshToken({ logoutOnFail: false });
            if (t) watch(t);
          }, 1500);
        },
      });
      setError("");
      requestWakeLock();
    } catch (e: any) {
      setError(e?.message || "Не удалось открыть поток.");
    }
  }

  async function requestWakeLock() {
    if (!("wakeLock" in navigator)) return;
    if (wakeRef.current && !wakeRef.current.released) return;
    try {
      wakeRef.current = await (navigator as any).wakeLock.request("screen");
    } catch {
      // требует user gesture / HTTPS
    }
  }

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") void requestWakeLock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  function selectTab(o: Origin) {
    setState((prev) => ({ ...prev, selected: o, unseen: { ...prev.unseen, [o]: false } }));
  }

  function changeFont(delta: number) {
    setState((prev) => {
      const font = Math.min(48, Math.max(10, prev.font + delta));
      if (typeof window !== "undefined") localStorage.setItem("air_phantom_font", String(font));
      return { ...prev, font };
    });
  }

  function closeViewer() {
    if (typeof window !== "undefined") window.history.length > 1 ? window.history.back() : window.close();
  }

  if (!sessionRef.current && !error) {
    return <div style={{ background: "#000", color: "#fff", minHeight: "100dvh", padding: 24 }}>Загрузка…</div>;
  }

  if (error && !hasToken) {
    const next = typeof window !== "undefined" ? window.location.pathname + window.location.search : "/";
    return (
      <div style={{ background: "#000", color: "#fff", minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24 }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ marginBottom: 16 }}>{error}</div>
          <a href={`/login?next=${encodeURIComponent(next)}`} style={{ color: "#b0bec5" }}>
            Войти
          </a>
        </div>
      </div>
    );
  }

  const list = (state.answers[state.selected] || []).filter((x) => x.trim()).slice().reverse();
  const now = Date.now();
  const transcript = state.finals
    .map((f) => ({ ...f, alpha: now - f.at > HOLD_MS ? Math.max(0, 1 - (now - f.at - HOLD_MS) / FADE_MS) : 1 }))
    .filter((f) => f.alpha > 0.02)
    .slice(-4);
  if (state.interim.trim()) transcript.push({ text: state.interim, at: now, alpha: 1 });

  return (
    <div className="airv-root">
      <div className="airv-answers">
        {list.length === 0 ? null : list.map((text, i) => (
          <div key={i} className="airv-answer" style={{ fontSize: `${state.font}px` }}>{text}</div>
        ))}
      </div>

      {transcript.length > 0 && (
        <div className="airv-transcript">
          {transcript.map((t, i) => (
            <div key={i} style={{ opacity: t.alpha }}>{t.text}</div>
          ))}
        </div>
      )}

      <div className="airv-tabs">
        {ORIGINS.map(([o, label]) => (
          <button key={o} className={`airv-tab${state.selected === o ? " sel" : ""}`} onClick={() => selectTab(o)}>
            {label}{state.unseen[o] ? <span className="airv-star"> ✨</span> : null}
          </button>
        ))}
      </div>

      {error ? <div className="airv-flash">{error}</div> : null}

      <div className="airv-status">
        <span className={`airv-dot${state.connected ? " on" : " off"}`} title="соединение" />
        <span className={`airv-spark${state.spark ? " flash" : ""}`}>✨</span>
        {state.loopback ? <span className="airv-badge hear" title="входящий звук">◖</span> : null}
        {state.mic ? <span className="airv-badge mic" title="запись">● запись</span> : null}
        {state.buffer > 0 ? <span className="airv-badge" title="буфер скриншотов">▣ {state.buffer}</span> : null}
        {state.srcCtx > 0 ? <span className="airv-muted">+{state.srcCtx}</span> : null}
        <span className="airv-spacer" />
        <button className="airv-text" onClick={() => changeFont(-1)}>A−</button>
        <button className="airv-text" onClick={() => changeFont(1)}>A {state.font}</button>
        <button className="airv-text" onClick={closeViewer}>✕</button>
      </div>

      <style jsx>{`
        .airv-root {
          background: #000; color: #fff; height: 100dvh; display: flex; flex-direction: column;
          padding: calc(8px + env(safe-area-inset-top)) 12px calc(8px + env(safe-area-inset-bottom));
          gap: 8px; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
        }
        .airv-answers {
          flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px;
          padding: 2px 0 6px;
        }
        .airv-answer {
          font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
          line-height: 1.38; white-space: pre-wrap; word-break: break-word;
        }
        .airv-transcript {
          max-height: 84px; overflow: hidden; border-radius: 8px; background: rgba(0,0,0,.8);
          padding: 4px 6px; display: flex; flex-direction: column; justify-content: flex-end; gap: 1px;
          font-size: 12px; color: #b0bec5; line-height: 1.25;
        }
        .airv-tabs { display: flex; gap: 6px; }
        .airv-tab {
          flex: 1; padding: 9px 4px; border-radius: 8px; border: 1px solid #6b6b6b;
          background: transparent; color: #fff; font-size: 14px; font-family: inherit;
        }
        .airv-tab.sel { background: #4a4453; border-color: #4a4453; font-weight: 600; }
        .airv-star { font-size: 11px; }
        .airv-flash { color: #b0bec5; font-size: 14px; }
        .airv-status { display: flex; align-items: center; gap: 7px; min-height: 30px; font-size: 13px; color: #8b949e; }
        .airv-dot { width: 10px; height: 10px; border-radius: 50%; background: #555; }
        .airv-dot.on { background: #b0bec5; }
        .airv-dot.off { background: #e53935; }
        .airv-spark { opacity: 0; font-size: 16px; }
        .airv-spark.flash { animation: airv-spark 5.2s ease-out; }
        @keyframes airv-spark { 0% { opacity: 1; } 77% { opacity: 1; } 100% { opacity: 0; } }
        .airv-badge { display: inline-flex; align-items: center; gap: 3px; }
        .airv-badge.mic { color: #e53935; }
        .airv-badge.hear { color: #b0bec5; }
        .airv-muted { color: #8b949e; }
        .airv-spacer { flex: 1; }
        .airv-text {
          background: transparent; border: none; color: #fff; font-family: inherit; font-size: 13px;
          padding: 6px 8px; border-radius: 8px;
        }
      `}</style>
    </div>
  );
}

