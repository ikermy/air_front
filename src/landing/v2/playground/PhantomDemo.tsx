'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Input, Popover, Segmented, Select, Slider, Switch } from 'antd';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  CircleStop,
  Ear,
  Image as ImageIcon,
  Keyboard,
  Mic,
  Monitor,
  MousePointer2,
  Pin,
  RotateCcw,
  Send,
  Settings2,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import styles from './PhantomDemo.module.css';

type Origin = 'mic' | 'lop' | 'src' | 'txt';
type Mode = 'overlay' | 'web' | 'both';
type ContextId = 'general' | 'react' | 'db' | 'algo';

const ORIGINS: Origin[] = ['mic', 'lop', 'src', 'txt'];
const CONTEXTS: ContextId[] = ['general', 'react', 'db', 'algo'];
const MODES: Mode[] = ['overlay', 'web', 'both'];
const MAX_BUFFER = 6;
const MIN_FONT = 12;
const MAX_FONT = 32;
const ANSWER_VARIANTS: Record<Origin, number> = { mic: 2, lop: 2, src: 1, txt: 1 };

const HOTKEYS: [string, string][] = [
  ['Ctrl+M', 'phantomDemo.hotkeysList.mic'],
  ['Ctrl+Alt+A', 'phantomDemo.hotkeysList.loopback'],
  ['Ctrl+Alt+S', 'phantomDemo.hotkeysList.screenshot'],
  ['Ctrl+Alt+Enter', 'phantomDemo.hotkeysList.sendScreens'],
  ['Ctrl+Alt+C', 'phantomDemo.hotkeysList.clearBuffer'],
  ['Ctrl+Alt+↑ / ↓', 'phantomDemo.hotkeysList.scroll'],
  ['Ctrl+Alt+← / →', 'phantomDemo.hotkeysList.nav'],
  ['Ctrl+Shift+, / .', 'phantomDemo.hotkeysList.tab'],
  ['Ctrl+Shift+1…4', 'phantomDemo.hotkeysList.context'],
  ['Ctrl+Alt+R', 'phantomDemo.hotkeysList.reset'],
  ['Ctrl+Alt+Q', 'phantomDemo.hotkeysList.selection'],
];

interface Answer {
  id: number;
  origin: Origin;
  text: string;
  done: boolean;
}

type AnswerMap = Record<Origin, Answer[]>;
type FlagMap = Record<Origin, boolean>;

function emptyAnswers(): AnswerMap {
  return { mic: [], lop: [], src: [], txt: [] };
}

function emptyFlags(): FlagMap {
  return { mic: false, lop: false, src: false, txt: false };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Inline-код в ответе: `await` подсвечивается как в реальном оверлее. */
function InlineCode({ text }: { text: string }) {
  const parts = text.split('`');
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <code key={index} className={styles.inlineCode}>
            {part}
          </code>
        ) : (
          <React.Fragment key={index}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

/**
 * Мини-разметка ответа: абзацы и ```-блоки кода.
 * Полноценный markdown здесь не нужен, а XMarkdown уже занят лентой
 * сценариев; оверлею важно показать код отдельным блоком.
 */
function RichText({ text }: { text: string }) {
  const blocks: { code: boolean; text: string }[] = [];
  let rest = text;

  while (rest.length > 0) {
    const start = rest.indexOf('```');
    if (start < 0) {
      blocks.push({ code: false, text: rest });
      break;
    }
    if (start > 0) {
      blocks.push({ code: false, text: rest.slice(0, start) });
    }
    const end = rest.indexOf('```', start + 3);
    const raw = end < 0 ? rest.slice(start + 3) : rest.slice(start + 3, end);
    const newline = raw.indexOf('\n');
    const code = newline >= 0 ? raw.slice(newline + 1) : raw;
    blocks.push({ code: true, text: code.replace(/\n$/, '') });
    if (end < 0) break;
    rest = rest.slice(end + 3);
  }

  return (
    <>
      {blocks.map((block, index) =>
        block.code ? (
          <pre key={index} className={styles.codeBlock}>
            <code>{block.text}</code>
          </pre>
        ) : (
          <span key={index} className={styles.plainText}>
            <InlineCode text={block.text} />
          </span>
        )
      )}
    </>
  );
}

interface Props {
  /** Секция во вьюпорте: вне её горячие клавиши и loopback выключаются. */
  active: boolean;
  reducedMotion: boolean;
}

interface Actions {
  micDown: () => void;
  micUp: () => void;
  toggleLoopback: () => void;
  screenshot: () => void;
  sendScreenshots: () => void;
  clearBuffer: () => void;
  resetContext: () => void;
  sendSelection: () => void;
  nav: (dir: number) => void;
  scrollAnswers: (dir: number) => void;
  cycleTab: (dir: number) => void;
  pickContext: (index: number) => void;
}

/**
 * Интерактивная демонстрация air_phantom.
 *
 * Повторяет реальный агент: вкладки каналов mic/lop/src/txt, живой
 * транскрипт, стриминг ответа, буфер скриншотов, контексты, горячие
 * клавиши, оверлей и второй экран на телефоне. Все ответы — заранее
 * заготовленные i18n-строки: лендинг не обращается к модели.
 */
export function PhantomDemo({ active, reducedMotion }: Props) {
  const t = useTranslations('playground');

  const [selected, setSelected] = useState<Origin>('mic');
  const [answers, setAnswers] = useState<AnswerMap>(emptyAnswers);
  const [streaming, setStreaming] = useState<FlagMap>(emptyFlags);
  const [unread, setUnread] = useState<FlagMap>(emptyFlags);
  const [focus, setFocus] = useState(0);
  const [mic, setMic] = useState(false);
  const [loopback, setLoopback] = useState(false);
  const [buffer, setBuffer] = useState(0);
  const [stt, setStt] = useState('');
  const [context, setContext] = useState<ContextId>('general');
  const [mode, setMode] = useState<Mode>('both');
  const [fontSize, setFontSize] = useState(18);
  const [opacity, setOpacity] = useState(95);
  const [clickThrough, setClickThrough] = useState(true);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [overlayHidden, setOverlayHidden] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [toast, setToast] = useState('');
  const [text, setText] = useState('');
  const [flash, setFlash] = useState(false);
  const [selectionFlash, setSelectionFlash] = useState(false);
  const [armed, setArmed] = useState(false);

  const tRef = useRef(t);
  tRef.current = t;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const stoppedRef = useRef(stopped);
  stoppedRef.current = stopped;

  const micHeld = useRef(false);
  const idRef = useRef(0);
  const variantsRef = useRef<Record<Origin, number>>({
    mic: 0,
    lop: 0,
    src: 0,
    txt: 0,
  });
  const streamTimers = useRef<ReturnType<typeof setInterval>[]>([]);
  const sttTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoStarted = useRef(false);
  const answersScrollRef = useRef<HTMLDivElement>(null);
  const phoneScrollRef = useRef<HTMLDivElement>(null);

  const askRef = useRef<(origin: Origin, values?: Record<string, string | number | Date>) => void>(
    () => {}
  );
  const actionsRef = useRef<Actions>({} as Actions);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const el = answersScrollRef.current;
    if (el) el.scrollTop = 0;
    const phone = phoneScrollRef.current;
    if (phone) phone.scrollTop = 0;
  }, [selected, answers[selected].length]);

  useEffect(
    () => () => {
      streamTimers.current.forEach(clearInterval);
      if (sttTimer.current) clearTimeout(sttTimer.current);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      if (selectionTimer.current) clearTimeout(selectionTimer.current);
      if (restartTimer.current) clearTimeout(restartTimer.current);
    },
    []
  );

  // Первый ответ показывается сам, когда секция появляется на экране:
  // иначе пустой оверлей выглядит как неработающий виджет.
  useEffect(() => {
    if (!active || autoStarted.current || stopped) return;
    const timer = setTimeout(() => {
      autoStarted.current = true;
      setLoopback(true);
    }, 900);
    return () => clearTimeout(timer);
  }, [active, stopped]);

  const showToast = (message: string) => setToast(message);

  const flashStt = (value: string, ms = 1600) => {
    if (sttTimer.current) clearTimeout(sttTimer.current);
    setStt(value);
    sttTimer.current = setTimeout(() => setStt(''), ms);
  };

  const stopStreams = () => {
    streamTimers.current.forEach(clearInterval);
    streamTimers.current = [];
    setStreaming(emptyFlags());
    setAnswers((prev) => {
      let changed = false;
      const next: AnswerMap = { ...prev };
      ORIGINS.forEach((origin) => {
        if (prev[origin].some((answer) => !answer.done)) {
          changed = true;
          next[origin] = prev[origin].map((answer) =>
            answer.done ? answer : { ...answer, done: true }
          );
        }
      });
      return changed ? next : prev;
    });
  };

  const pushAnswer = (origin: Origin, full: string) => {
    stopStreams();
    const id = ++idRef.current;
    const instant = reducedMotion;

    setAnswers((prev) => ({
      ...prev,
      [origin]: [
        ...prev[origin],
        { id, origin, text: instant ? full : '', done: instant },
      ].slice(-20),
    }));

    if (instant) return;

    setStreaming((prev) => ({ ...prev, [origin]: true }));

    let cursor = 0;
    const chunk = Math.max(2, Math.ceil(full.length / 90));
    const timer = setInterval(() => {
      cursor = Math.min(full.length, cursor + chunk);
      const done = cursor >= full.length;
      setAnswers((prev) => ({
        ...prev,
        [origin]: prev[origin].map((answer) =>
          answer.id === id
            ? { ...answer, text: full.slice(0, cursor), done }
            : answer
        ),
      }));
      if (done) {
        clearInterval(timer);
        streamTimers.current = streamTimers.current.filter((item) => item !== timer);
        setStreaming((prev) => ({ ...prev, [origin]: false }));
      }
    }, 22);
    streamTimers.current.push(timer);
  };

  const ask = (origin: Origin, values?: Record<string, string | number | Date>) => {
    if (stoppedRef.current) return;
    const total = ANSWER_VARIANTS[origin];
    const variant = (variantsRef.current[origin] % total) + 1;
    variantsRef.current[origin] += 1;
    const text = t(`phantomDemo.answers.${origin}.a${variant}`, values);

    const current = selectedRef.current;
    const shouldSelect = answersRef.current[current].length === 0;
    if (shouldSelect) {
      setSelected(origin);
      setUnread((prev) => ({ ...prev, [origin]: false }));
    } else if (current !== origin) {
      setUnread((prev) => ({ ...prev, [origin]: true }));
    }
    setFocus(0);
    pushAnswer(origin, text);
  };
  askRef.current = ask;

  const selectOrigin = (origin: Origin) => {
    setSelected(origin);
    setUnread((prev) => ({ ...prev, [origin]: false }));
    setFocus(0);
  };

  const startMic = () => {
    if (stoppedRef.current || micHeld.current) return;
    micHeld.current = true;
    setMic(true);
    flashStt(tRef.current('phantomDemo.stt.mic'), 10_000);
  };

  const stopMic = () => {
    if (!micHeld.current) return;
    micHeld.current = false;
    setMic(false);
    flashStt(tRef.current('phantomDemo.stt.mic'), 1400);
    askRef.current('mic');
  };

  const toggleLoopback = () => {
    if (stoppedRef.current) return;
    const next = !loopback;
    setLoopback(next);
    const tr = tRef.current;
    showToast(
      next
        ? tr('phantomDemo.toasts.loopbackOn')
        : tr('phantomDemo.toasts.loopbackOff')
    );
    if (!next) setStt('');
  };

  // Пока loopback включён и секция видна, «собеседник» задаёт вопрос
  // примерно раз в 10 секунд — так видно, что канал живой.
  useEffect(() => {
    if (!loopback || !active || stopped) return;
    let cancelled = false;
    let tickTimer: ReturnType<typeof setTimeout> | undefined;
    let answerTimer: ReturnType<typeof setTimeout> | undefined;
    let clearTimer: ReturnType<typeof setTimeout> | undefined;

    const tick = () => {
      if (cancelled) return;
      setStt(tRef.current('phantomDemo.stt.lop'));
      answerTimer = setTimeout(() => {
        if (!cancelled) askRef.current('lop');
      }, 1200);
      clearTimer = setTimeout(() => {
        if (!cancelled) setStt('');
      }, 3400);
      tickTimer = setTimeout(tick, 10_000);
    };

    tickTimer = setTimeout(tick, 900);
    return () => {
      cancelled = true;
      if (tickTimer) clearTimeout(tickTimer);
      if (answerTimer) clearTimeout(answerTimer);
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, [loopback, active, stopped]);

  const screenshot = () => {
    if (stoppedRef.current) return;
    if (buffer >= MAX_BUFFER) {
      showToast(t('phantomDemo.toasts.bufferFull'));
      return;
    }
    const next = buffer + 1;
    setBuffer(next);
    setFlash(true);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(false), 520);
    flashStt(t('phantomDemo.stt.src'), 1500);
    showToast(t('phantomDemo.toasts.screenshot', { count: next }));
  };

  const sendScreenshots = () => {
    if (stoppedRef.current) return;
    if (buffer <= 0) {
      showToast(t('phantomDemo.toasts.noScreens'));
      return;
    }
    const count = buffer;
    setBuffer(0);
    flashStt(t('phantomDemo.stt.src'), 1200);
    askRef.current('src', { count });
    showToast(t('phantomDemo.toasts.sendScreens', { count }));
  };

  const clearBuffer = () => {
    if (stoppedRef.current || buffer === 0) return;
    setBuffer(0);
    showToast(t('phantomDemo.toasts.bufferCleared'));
  };

  const sendText = () => {
    if (stoppedRef.current) return;
    const value = text.trim();
    if (!value) return;
    flashStt(value, 1600);
    askRef.current('txt');
    setText('');
  };

  const sendSelection = () => {
    if (stoppedRef.current) return;
    setSelectionFlash(true);
    if (selectionTimer.current) clearTimeout(selectionTimer.current);
    selectionTimer.current = setTimeout(() => setSelectionFlash(false), 1600);
    flashStt(t('phantomDemo.stt.selected'), 1700);
    askRef.current('txt');
    showToast(t('phantomDemo.toasts.selectionSent'));
  };

  const resetContext = () => {
    stopStreams();
    setAnswers(emptyAnswers());
    setUnread(emptyFlags());
    setStt('');
    setFocus(0);
    setMic(false);
    micHeld.current = false;
    variantsRef.current = { mic: 0, lop: 0, src: 0, txt: 0 };
    showToast(t('phantomDemo.toasts.reset'));
  };

  const nav = (dir: number) => {
    const count = answersRef.current[selectedRef.current].length;
    if (!count) return;
    setFocus((prev) => clamp(prev + dir, 0, count - 1));
  };

  const scrollAnswers = (dir: number) => {
    const behavior: ScrollBehavior = reducedMotion ? 'auto' : 'smooth';
    answersScrollRef.current?.scrollBy({ top: dir * 96, behavior });
    phoneScrollRef.current?.scrollBy({ top: dir * 96, behavior });
  };

  const cycleTab = (dir: number) => {
    const index = ORIGINS.indexOf(selectedRef.current);
    const next = ORIGINS[(index + dir + ORIGINS.length) % ORIGINS.length];
    selectOrigin(next);
  };

  const setContextById = (id: ContextId) => {
    setContext(id);
    showToast(
      t('phantomDemo.toasts.context', {
        name: t(`phantomDemo.contexts.${id}`),
      })
    );
  };

  const pickContext = (index: number) => {
    const id = CONTEXTS[index];
    if (id) setContextById(id);
  };

  const stopAgent = () => {
    setStopped(true);
    setMic(false);
    setLoopback(false);
    micHeld.current = false;
    stopStreams();
    showToast(t('phantomDemo.toasts.agentStopped'));
  };

  const restartAgent = () => {
    if (restartTimer.current) clearTimeout(restartTimer.current);
    showToast(t('phantomDemo.toasts.agentRestarted'));
    restartTimer.current = setTimeout(() => {
      stopStreams();
      setAnswers(emptyAnswers());
      setUnread(emptyFlags());
      setStt('');
      setBuffer(0);
      setStopped(false);
    }, 1800);
  };

  const startAgent = () => {
    stopStreams();
    setAnswers(emptyAnswers());
    setUnread(emptyFlags());
    setStt('');
    setBuffer(0);
    setMic(false);
    micHeld.current = false;
    setStopped(false);
  };

  const changeMode = (next: Mode) => {
    setMode(next);
    if (next !== 'web') setOverlayHidden(false);
  };

  const closeOverlay = () => {
    if (mode === 'overlay') {
      stopAgent();
      return;
    }
    setOverlayHidden(true);
    showToast(t('phantomDemo.toasts.overlayClosed'));
  };

  const adjustOpacity = (delta: number) => {
    setOpacity((prev) => clamp(prev + delta, 40, 100));
  };

  const adjustFont = (delta: number) => {
    setFontSize((prev) => clamp(prev + delta, MIN_FONT, MAX_FONT));
  };

  const arm = () => {
    if (armed) return;
    setArmed(true);
    showToast(t('phantomDemo.toasts.hotkeys'));
  };

  actionsRef.current = {
    micDown: startMic,
    micUp: stopMic,
    toggleLoopback,
    screenshot,
    sendScreenshots,
    clearBuffer,
    resetContext,
    sendSelection,
    nav,
    scrollAnswers,
    cycleTab,
    pickContext,
  };

  // Горячие клавиши повторяют реальный агент. Слушаем window только
  // после первого клика по демо и пока секция видна — иначе Ctrl+M
  // перехватывался бы на всей странице.
  useEffect(() => {
    if (!armed || !active || stopped) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const ctrl = event.ctrlKey || event.metaKey;
      const alt = event.altKey;
      const shift = event.shiftKey;
      const actions = actionsRef.current;

      if (ctrl && !alt && !shift && key === 'm') {
        event.preventDefault();
        actions.micDown();
        return;
      }
      if (ctrl && alt && !shift) {
        const handled = true;
        switch (key) {
          case 'a':
            actions.toggleLoopback();
            break;
          case 's':
            actions.screenshot();
            break;
          case 'c':
            actions.clearBuffer();
            break;
          case 'r':
            actions.resetContext();
            break;
          case 'q':
            actions.sendSelection();
            break;
          case 'enter':
            actions.sendScreenshots();
            break;
          case 'arrowleft':
            actions.nav(1);
            break;
          case 'arrowright':
            actions.nav(-1);
            break;
          case 'arrowup':
            actions.scrollAnswers(-1);
            break;
          case 'arrowdown':
            actions.scrollAnswers(1);
            break;
          default:
            return;
        }
        if (handled) event.preventDefault();
        return;
      }
      if (ctrl && shift && !alt) {
        if (key === ',' || key === '.') {
          event.preventDefault();
          actions.cycleTab(key === '.' ? 1 : -1);
          return;
        }
        if (/^[1-4]$/.test(key)) {
          event.preventDefault();
          actions.pickContext(Number(key) - 1);
        }
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key === 'm' || key === 'control' || key === 'meta') {
        actionsRef.current.micUp();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [armed, active, stopped]);

  const contextName = t(`phantomDemo.contexts.${context}`);
  const showOverlay = mode !== 'web' && !stopped && !overlayHidden;
  const showPhone = mode !== 'overlay' && !stopped;

  const renderTabs = (compact: boolean) => (
    <div
      className={`${styles.tabs} ${compact ? styles.tabsCompact : ''}`}
      role="tablist"
      aria-label={t('phantomDemo.tabsAria')}
    >
      {ORIGINS.map((origin) => (
        <button
          key={origin}
          type="button"
          role="tab"
          aria-selected={selected === origin}
          className={styles.tab}
          data-sel={selected === origin}
          data-active={streaming[origin]}
          title={t(`phantomDemo.channels.${origin}`)}
          onClick={() => selectOrigin(origin)}
        >
          <span>{t(`phantomDemo.tabs.${origin}`)}</span>
          {unread[origin] ? (
            <Sparkles size={10} className={styles.star} aria-hidden />
          ) : null}
        </button>
      ))}
    </div>
  );

  const renderAnswerList = (origin: Origin, compact: boolean) => {
    const list = answers[origin];
    if (list.length === 0) {
      return <p className={styles.waiting}>{t('phantomDemo.overlay.waiting')}</p>;
    }
    return [...list].reverse().map((answer, index) => (
      <div
        key={answer.id}
        className={styles.answer}
        data-focus={index === focus}
        data-compact={compact}
      >
        {answer.text ? (
          <RichText text={answer.text} />
        ) : (
          <span className={styles.dots}>…</span>
        )}
        {!answer.done && !reducedMotion ? (
          <span className={styles.caret} aria-hidden />
        ) : null}
      </div>
    ));
  };

  const settings = (
    <div className={styles.settings}>
      <span className={styles.settingLabel}>{t('phantomDemo.settings.mode')}</span>
      <Segmented<Mode>
        block
        size="small"
        value={mode}
        onChange={changeMode}
        options={MODES.map((item) => ({
          value: item,
          label: t(`phantomDemo.modes.${item}`),
        }))}
      />

      <div className={styles.settingRow}>
        <span>{t('phantomDemo.settings.font')}</span>
        <b>{fontSize}px</b>
      </div>
      <Slider
        min={MIN_FONT}
        max={MAX_FONT}
        value={fontSize}
        onChange={(value) => setFontSize(value as number)}
        tooltip={{ open: false }}
      />

      <div className={styles.settingRow}>
        <span>{t('phantomDemo.settings.opacity')}</span>
        <b>{opacity}%</b>
      </div>
      <Slider
        min={40}
        max={100}
        value={opacity}
        onChange={(value) => setOpacity(value as number)}
        tooltip={{ open: false }}
      />

      <div className={styles.settingRow}>
        <span>{t('phantomDemo.settings.clickThrough')}</span>
        <Switch
          size="small"
          checked={clickThrough}
          onChange={setClickThrough}
        />
      </div>
      <div className={styles.settingRow}>
        <span>{t('phantomDemo.settings.alwaysOnTop')}</span>
        <Switch
          size="small"
          checked={alwaysOnTop}
          onChange={setAlwaysOnTop}
        />
      </div>

      <span className={styles.settingLabel}>
        {t('phantomDemo.settings.agent')}
      </span>
      <div className={styles.agentRow}>
        <Button
          size="small"
          icon={<RotateCcw size={13} />}
          onClick={restartAgent}
        >
          {t('phantomDemo.settings.restart')}
        </Button>
        <Button
          size="small"
          danger
          icon={<CircleStop size={13} />}
          onClick={stopAgent}
          disabled={stopped}
        >
          {t('phantomDemo.settings.stop')}
        </Button>
      </div>
    </div>
  );

  const hotkeys = (
    <div className={styles.hotkeys}>
      <p className={styles.hotkeysHead}>
        {armed ? t('phantomDemo.hotkeysArmed') : t('phantomDemo.hotkeysHint')}
      </p>
      <dl className={styles.hotkeysGrid}>
        {HOTKEYS.map(([keys, label]) => (
          <div key={keys} className={styles.hotkeyRow}>
            <dt>
              <kbd>{keys}</kbd>
            </dt>
            <dd>{t(label)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );

  return (
    <div
      className={styles.root}
      data-reduced={reducedMotion}
      onPointerDownCapture={arm}
    >
      <div className={styles.board} data-phone={showPhone}>
        <div className={styles.stage} data-flash={flash}>
          <div className={styles.meeting}>
            <div className={styles.meetBar}>
              <span className={styles.meetDot} aria-hidden />
              <span className={styles.meetTitle}>
                {t('phantomDemo.meeting.title')}
              </span>
              <span className={styles.meetTimer}>00:14:32</span>
              <span className={styles.meetActions} aria-hidden>
                <Mic size={13} />
                <Camera size={13} />
                <Monitor size={13} />
              </span>
            </div>

            <div className={styles.tiles}>
              <div className={styles.tile}>
                <span className={styles.avatar}>В</span>
                <span className={styles.tileName}>
                  {t('phantomDemo.meeting.you')}
                </span>
              </div>
              <div className={styles.tile} data-speaking={loopback}>
                <span className={styles.avatar}>А</span>
                <span className={styles.tileName}>
                  {t('phantomDemo.meeting.other')}
                </span>
                <span className={styles.wave} aria-hidden>
                  {[0, 1, 2, 3, 4, 5].map((bar) => (
                    <i key={bar} />
                  ))}
                </span>
              </div>
            </div>

            <div className={styles.share}>
              <span className={styles.shareHead}>
                <Monitor size={12} aria-hidden />
                {t('phantomDemo.meeting.shared')}
              </span>
              <pre className={styles.code}>
                <span>function twoSum(nums, target) {'{'}</span>
                <span data-selected={selectionFlash}>
                  {'  '}for (let i = 0; i &lt; nums.length; i++) {'{'}
                </span>
                <span data-selected={selectionFlash}>
                  {'    '}for (let j = i + 1; j &lt; nums.length; j++) {'{'}
                </span>
                <span data-selected={selectionFlash}>
                  {'      '}if (nums[i] + nums[j] === target) return [i, j];
                </span>
                <span>{'    }'}</span>
                <span>{'  }'}</span>
                <span>{'}'}</span>
              </pre>
            </div>
          </div>

          {showOverlay ? (
            <div
              className={styles.overlay}
              style={{ opacity: opacity / 100 }}
              data-ct={clickThrough}
              data-top={alwaysOnTop}
            >
              <div className={styles.ovBar}>
                <span className={styles.ovBrand}>
                  <i className={styles.dot} aria-hidden />
                  {t('tabs.phantom.name')}
                  {alwaysOnTop ? <Pin size={10} aria-hidden /> : null}
                </span>
                <span className={styles.ovMode}>
                  {t(`phantomDemo.modes.${mode}`)}
                </span>
                <span className={styles.ovIndicators}>
                  <Mic
                    size={13}
                    className={mic ? styles.onMic : undefined}
                    aria-hidden
                  />
                  <Ear
                    size={13}
                    className={loopback ? styles.onLoop : undefined}
                    aria-hidden
                  />
                  <span className={styles.indicatorCount}>
                    <ImageIcon size={13} aria-hidden />
                    <b>{buffer}</b>
                  </span>
                  <span className={styles.ctx}>
                    {t('phantomDemo.status.ctx')}: {contextName}
                  </span>
                </span>
                <span className={styles.ovButtons}>
                  <button
                    type="button"
                    className={styles.ovBtn}
                    data-on={clickThrough}
                    title={t('phantomDemo.overlay.clickThrough')}
                    aria-label={t('phantomDemo.overlay.clickThrough')}
                    onClick={() => setClickThrough((prev) => !prev)}
                  >
                    <MousePointer2 size={13} />
                  </button>
                  <button
                    type="button"
                    className={styles.ovBtn}
                    title={t('phantomDemo.overlay.opacityHint')}
                    onClick={(event) =>
                      event.ctrlKey || event.metaKey
                        ? adjustFont(-1)
                        : adjustOpacity(-10)
                    }
                  >
                    −
                  </button>
                  <button
                    type="button"
                    className={styles.ovBtn}
                    title={t('phantomDemo.overlay.opacityHint')}
                    onClick={(event) =>
                      event.ctrlKey || event.metaKey
                        ? adjustFont(1)
                        : adjustOpacity(10)
                    }
                  >
                    +
                  </button>
                  <button
                    type="button"
                    className={`${styles.ovBtn} ${styles.closeBtn}`}
                    title={t('phantomDemo.overlay.closeHint')}
                    aria-label={t('phantomDemo.overlay.closeHint')}
                    onClick={closeOverlay}
                  >
                    <X size={13} />
                  </button>
                </span>
              </div>

              {renderTabs(false)}

              <div
                className={styles.ovBody}
                style={{ fontSize: `${fontSize}px` }}
                role="log"
                aria-live="polite"
                ref={answersScrollRef}
              >
                {renderAnswerList(selected, false)}
              </div>

              {stt ? (
                <div className={styles.ovStt}>
                  <span>{t('phantomDemo.overlay.speech')}</span>
                  <p>{stt}</p>
                </div>
              ) : null}

              <div className={styles.ovFoot}>
                <span data-on={mic}>
                  <Mic size={12} aria-hidden />
                  {t(
                    mic
                      ? 'phantomDemo.status.listening'
                      : 'phantomDemo.status.idle'
                  )}
                </span>
                {loopback ? (
                  <span data-on>
                    <Ear size={12} aria-hidden />
                    {t('phantomDemo.status.hearing')}
                  </span>
                ) : null}
                <span>
                  <ImageIcon size={12} aria-hidden />
                  {buffer}
                </span>
                <span className={styles.footRight}>
                  {fontSize}px · {opacity}%
                </span>
              </div>
            </div>
          ) : null}

          {!stopped && overlayHidden && mode !== 'web' ? (
            <button
              type="button"
              className={styles.showOverlay}
              onClick={() => setOverlayHidden(false)}
            >
              <Monitor size={14} aria-hidden />
              <span>
                <b>{t('phantomDemo.overlay.closed')}</b>
                {t('phantomDemo.overlay.closedHint')}
              </span>
              <span className={styles.showAction}>
                {t('phantomDemo.overlay.show')}
              </span>
            </button>
          ) : null}

          {stopped ? (
            <div className={styles.stopped}>
              <CircleStop size={30} aria-hidden />
              <h4>{t('phantomDemo.stopped.title')}</h4>
              <p>{t('phantomDemo.stopped.text')}</p>
              <Button type="primary" size="small" onClick={startAgent}>
                {t('phantomDemo.stopped.start')}
              </Button>
            </div>
          ) : null}

          {flash ? <span className={styles.flash} aria-hidden /> : null}
        </div>

        {showPhone ? (
          <aside
            className={styles.phone}
            aria-label={t('phantomDemo.phone.status')}
          >
            <div className={styles.phoneTop}>
              <span className={styles.phoneBrand}>
                <i className={styles.dot} aria-hidden />
                {t('phantomDemo.phone.title')}
                <em>{t('phantomDemo.phone.subtitle')}</em>
              </span>
              <span className={styles.pair}>
                {t('phantomDemo.phone.paired')}
              </span>
            </div>

            {renderTabs(true)}

            {stt ? <div className={styles.phoneStt}>{stt}</div> : null}

            <div
              className={styles.phoneBody}
              ref={phoneScrollRef}
              style={{ fontSize: `${Math.max(12, fontSize - 2)}px` }}
              role="log"
              aria-live="polite"
            >
              {renderAnswerList(selected, true)}
            </div>

            <div className={styles.phoneFoot}>
              <span data-on={mic}>
                <Mic size={11} aria-hidden />
              </span>
              <span data-on={loopback}>
                <Ear size={11} aria-hidden />
              </span>
              <span>
                <ImageIcon size={11} aria-hidden />
                {buffer}
              </span>
              <span className={styles.phoneFont}>A {fontSize}</span>
            </div>

            <p className={styles.phoneCaption}>
              {t('phantomDemo.phone.status')}
            </p>
          </aside>
        ) : null}
      </div>

      <div className={styles.statusLine} role="status" aria-live="polite">
        <Keyboard size={13} aria-hidden />
        <span>
          {toast || (armed ? t('phantomDemo.hotkeysArmed') : t('phantomDemo.hotkeysHint'))}
        </span>
      </div>

      <div className={styles.controls}>
        <div className={styles.controlRow}>
          <button
            type="button"
            className={`${styles.ctl} ${styles.micCtl}`}
            data-on={mic}
            disabled={stopped}
            title={t('phantomDemo.controls.micHold')}
            aria-label={t('phantomDemo.controls.micHold')}
            aria-pressed={mic}
            onPointerDown={(event) => {
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                // Safari может не дать захват указателя — не критично.
              }
              startMic();
            }}
            onPointerUp={stopMic}
            onPointerCancel={stopMic}
          >
            <Mic size={14} aria-hidden />
            {t('phantomDemo.controls.mic')}
            <span className={styles.ctlHint}>{t('phantomDemo.controls.micHold')}</span>
          </button>

          <button
            type="button"
            className={styles.ctl}
            data-on={loopback}
            disabled={stopped}
            aria-pressed={loopback}
            onClick={toggleLoopback}
          >
            <Ear size={14} aria-hidden />
            {t('phantomDemo.controls.loopback')}
          </button>

          <button
            type="button"
            className={styles.ctl}
            disabled={stopped}
            onClick={screenshot}
          >
            <Camera size={14} aria-hidden />
            {t('phantomDemo.controls.screenshot')}
            <span className={styles.count}>{buffer}</span>
          </button>

          <button
            type="button"
            className={styles.ctl}
            disabled={stopped || buffer === 0}
            onClick={sendScreenshots}
          >
            <ImageIcon size={14} aria-hidden />
            {t('phantomDemo.controls.sendScreens')}
          </button>

          <button
            type="button"
            className={styles.ctl}
            disabled={stopped || buffer === 0}
            onClick={clearBuffer}
          >
            <X size={13} aria-hidden />
            {t('phantomDemo.controls.clearBuffer')}
          </button>
        </div>

        <div className={styles.controlRow}>
          <Input
            className={styles.textInput}
            size="small"
            value={text}
            disabled={stopped}
            placeholder={t('phantomDemo.controls.textPlaceholder')}
            onChange={(event) => setText(event.target.value)}
            onPressEnter={sendText}
            allowClear
          />
          <button
            type="button"
            className={styles.ctl}
            disabled={stopped}
            onClick={sendText}
          >
            <Send size={14} aria-hidden />
            {t('phantomDemo.controls.send')}
          </button>
          <button
            type="button"
            className={styles.ctl}
            disabled={stopped}
            onClick={sendSelection}
          >
            <Type size={14} aria-hidden />
            {t('phantomDemo.controls.sendSelection')}
          </button>
          <button
            type="button"
            className={styles.ctl}
            disabled={stopped}
            onClick={resetContext}
          >
            <RotateCcw size={14} aria-hidden />
            {t('phantomDemo.controls.reset')}
          </button>
        </div>

        <div className={styles.controlRow}>
          <span className={styles.modeLabel}>
            {t('phantomDemo.settings.mode')}
          </span>
          <Segmented<Mode>
            size="small"
            value={mode}
            onChange={changeMode}
            options={MODES.map((item) => ({
              value: item,
              label: t(`phantomDemo.modes.${item}`),
            }))}
          />

          <Select<ContextId>
            size="small"
            value={context}
            className={styles.contextSelect}
            onChange={setContextById}
            options={CONTEXTS.map((item) => ({
              value: item,
              label: t(`phantomDemo.contexts.${item}`),
            }))}
          />

          <Popover
            content={settings}
            trigger="click"
            placement="topRight"
            title={t('phantomDemo.settings.title')}
          >
            <button type="button" className={styles.ctl}>
              <Settings2 size={14} aria-hidden />
              {t('phantomDemo.controls.settings')}
            </button>
          </Popover>

          <Popover
            content={hotkeys}
            trigger="click"
            placement="topRight"
            title={t('phantomDemo.controls.hotkeys')}
          >
            <button type="button" className={styles.ctl}>
              <Keyboard size={14} aria-hidden />
              {t('phantomDemo.controls.hotkeys')}
            </button>
          </Popover>

          <button
            type="button"
            className={styles.navBtn}
            title={t('phantomDemo.hotkeysList.nav')}
            aria-label={t('phantomDemo.hotkeysList.nav')}
            onClick={() => nav(1)}
          >
            <ChevronLeft size={14} aria-hidden />
          </button>
          <button
            type="button"
            className={styles.navBtn}
            title={t('phantomDemo.hotkeysList.nav')}
            aria-label={t('phantomDemo.hotkeysList.nav')}
            onClick={() => nav(-1)}
          >
            <ChevronRight size={14} aria-hidden />
          </button>
        </div>
      </div>

      <p className={styles.demoHint}>{t('phantomDemo.hint')}</p>
    </div>
  );
}

export default PhantomDemo;
