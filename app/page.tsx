'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  UNITS, PHONICS_GROUPS, AWARENESS_GAMES, ALL_WORDS, wordById,
  fillFrame, frameFillers, subLessons, storyPages, type Unit, type Word,
} from '@/lib/curriculum';
import {
  touchItem, dueReviews, reviewItem, mergeProgress, fetchProgress, saveProgressToCloud,
  getStoredSyncCode, storeSyncCode, makeSyncCode, emptyProgress, markStudyToday, streakDays,
  SyncError, type ProgressData,
} from '@/lib/storage';
import { speak, speakQueue, cancelSpeech, preloadSpeech, sfx } from '@/lib/speech';
import { listenOnce, recognitionSupported, scoreRepeat, type RepeatVerdict } from '@/lib/recognition';
import {
  opengopEnabled, setOpengopEnabled, opengopDownloaded, downloadOpengop,
  deleteOpengopCache, assessWithOpengop, OPENGOP_TOTAL_MB,
} from '@/lib/opengop';

type View = 'home' | 'lesson' | 'phonics' | 'parent';
const STEPS = ['热身', '听词点图', '跟读', '动作指令', '玩游戏', '句型对话', '复习旧词', '得星啦'] as const;
const PRAISE = ['Great job!', 'Well done!', 'Super!', 'You did it!', 'Wonderful!', 'High five!'];
const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
/** A word usable as a picture-game option: English word face + a real emoji
 *  (not a Chinese action phrase sitting in the emoji field). */
const isPictureWord = (w: Word) =>
  /^[A-Za-z][A-Za-z '-]*$/.test(w.en) && !!w.emoji && !/[A-Za-z\u4e00-\u9fff]/.test(w.emoji);
/** Build game options that always contain the target exactly once, with no
 *  duplicate id / English word / emoji (e.g. hello vs bye-bye, both 👋, must
 *  never appear together — the child cannot tell them apart). Distractors
 *  prefer the current sub-lesson, then the same unit, then other units. */
function buildOptions(target: Word, pools: Word[][], count = 3): Word[] {
  const seen = new Set([target.id, target.en.toLowerCase(), target.emoji]);
  const options = [target];
  for (const pool of [...pools, ALL_WORDS]) {
    for (const w of shuffle(pool)) {
      if (options.length >= count) break;
      if (!isPictureWord(w)) continue;
      const keys = [w.id, w.en.toLowerCase(), w.emoji];
      if (keys.some(k => seen.has(k))) continue;
      keys.forEach(k => seen.add(k));
      options.push(w);
    }
    if (options.length >= count) break;
  }
  return shuffle(options);
}
/** Pick `count` picture words with distinct id/word/emoji, preferring earlier pools. */
function pickDistinctWords(pools: Word[][], count: number): Word[] {
  const seen = new Set<string>();
  const picked: Word[] = [];
  for (const pool of [...pools, ALL_WORDS]) {
    for (const w of shuffle(pool)) {
      if (picked.length >= count) break;
      if (!isPictureWord(w)) continue;
      const keys = [w.id, w.en.toLowerCase(), w.emoji];
      if (keys.some(k => seen.has(k))) continue;
      keys.forEach(k => seen.add(k));
      picked.push(w);
    }
    if (picked.length >= count) break;
  }
  return picked;
}
const lessonKey = (u: Unit, part: number) => `${u.id}#${part}`;
/** First not-yet-done sub-lesson of a unit (0 again once all done, for review). */
function nextPart(u: Unit, data: ProgressData): number {
  const parts = subLessons(u);
  const i = parts.findIndex((_, p) => !data.lessonsDone[lessonKey(u, p)] && !data.lessonsDone[u.id]);
  return i === -1 ? 0 : i;
}

const BADGES: { id: string; emoji: string; zh: string; test: (d: ProgressData) => boolean }[] = [
  { id: 'first-lesson', emoji: '🎒', zh: '第一节课', test: d => Object.keys(d.lessonsDone).length > 0 },
  { id: 'first-speak', emoji: '🗣️', zh: '第一次开口', test: d => Object.values(d.items).some(i => i.repeated > 0) },
  { id: 'listen-10', emoji: '👂', zh: '听对10次', test: d => Object.values(d.items).reduce((n, i) => n + i.listenCorrect, 0) >= 10 },
  { id: 'listen-30', emoji: '🦉', zh: '听对30次', test: d => Object.values(d.items).reduce((n, i) => n + i.listenCorrect, 0) >= 30 },
  { id: 'game-10', emoji: '🎮', zh: '玩10次游戏', test: d => d.gameStats.played >= 10 },
  { id: 'streak-3', emoji: '🔥', zh: '连学3天', test: d => streakDays(d) >= 3 },
  { id: 'sticker-1', emoji: '🏅', zh: '第一张贴纸', test: d => (d.stickers?.length ?? 0) >= 1 },
  { id: 'sticker-3', emoji: '🌈', zh: '集齐3张贴纸', test: d => (d.stickers?.length ?? 0) >= 3 },
  { id: 'star-20', emoji: '🌟', zh: '20颗星', test: d => d.stars >= 20 },
];
const earnedBadges = (d: ProgressData) =>
  Array.from(new Set([...(d.badges ?? []), ...BADGES.filter(b => b.test(d)).map(b => b.id)]));

/** CSS confetti + falling stars, re-triggered by changing `burst`. */
function Confetti({ burst }: { burst: number }) {
  const pieces = useMemo(() => burst === 0 ? [] : Array.from({ length: 36 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.35, dur: 1.4 + Math.random(),
    emoji: ['🎉', '⭐', '🌟', '🎈', '💖', '✨'][i % 6], size: 18 + Math.random() * 22,
  })), [burst]);
  if (!burst) return null;
  return <div className="confetti" key={burst} aria-hidden>{pieces.map((p, i) =>
    <span key={i} style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`,
      animationDuration: `${p.dur}s`, fontSize: p.size }}>{p.emoji}</span>)}</div>;
}

export default function Page() {
  const [data, setData] = useState<ProgressData>(emptyProgress());
  const [view, setView] = useState<View>('home');
  const [unit, setUnit] = useState<Unit>(UNITS[0]);
  const [part, setPart] = useState(0);
  const [syncMsg, setSyncMsg] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [syncCode, setSyncCode] = useState('');
  const [saveState, setSaveState] = useState<'loading' | 'saved' | 'saving' | 'error'>('loading');
  const [saveError, setSaveError] = useState('');
  const [isNewCode, setIsNewCode] = useState(false);
  const [burst, setBurst] = useState(0);
  const [startedAt] = useState(Date.now());
  const loadedRef = useRef(false);
  const lastSavedRef = useRef('');
  const dataRef = useRef(data);
  dataRef.current = data;

  const loadFromCloud = useCallback(async (code: string, local?: ProgressData) => {
    setSaveState('loading'); setSaveError('');
    try {
      const remote = await fetchProgress(code);
      const merged = remote ? (local ? mergeProgress(remote, local) : remote) : (local ?? emptyProgress());
      const saved = await saveProgressToCloud(code, merged);
      lastSavedRef.current = JSON.stringify(saved);
      setData(saved); loadedRef.current = true; setSaveState('saved');
      return true;
    } catch (e) {
      loadedRef.current = true; setSaveState('error');
      setSaveError(e instanceof SyncError ? e.message : '云端连接失败，进度还没保存');
      return false;
    }
  }, []);

  useEffect(() => {
    let code = getStoredSyncCode();
    if (!code) { code = makeSyncCode(); storeSyncCode(code); setIsNewCode(true); }
    setSyncCode(code);
    // Merge whatever the child did while the cloud load was in flight,
    // instead of overwriting it with the remote snapshot.
    loadFromCloud(code, dataRef.current);
  }, [loadFromCloud]);

  useEffect(() => {
    if (!loadedRef.current || !syncCode) return;
    const json = JSON.stringify(data);
    if (json === lastSavedRef.current) return;
    setSaveState('saving');
    const t = setTimeout(async () => {
      try {
        const saved = await saveProgressToCloud(syncCode, data);
        lastSavedRef.current = JSON.stringify(saved);
        if (JSON.stringify(saved) !== json) setData(saved);
        setSaveState('saved'); setSaveError('');
      } catch (e) {
        setSaveState('error');
        setSaveError(e instanceof SyncError ? e.message : '云端保存失败，请重试');
      }
    }, 800);
    return () => clearTimeout(t);
  }, [data, syncCode]);

  const mutate = useCallback((fn: (d: ProgressData) => ProgressData) =>
    setData(prev => { const n = fn(prev); return { ...n, badges: earnedBadges(n) }; }), []);
  const bump = useCallback((id: string, patch: Parameters<typeof touchItem>[2]) =>
    mutate(prev => touchItem(prev, id, patch)), [mutate]);

  // Only vocabulary words are reviewable; phonics/awareness items also
  // land in items{} but have no picture card for the review quiz.
  const reviews = useMemo(() => dueReviews(data).filter(r => wordById(r.id)), [data]);
  const mastered = ALL_WORDS.filter(w => data.items[w.id]?.state === 'mastered');
  const learning = ALL_WORDS.filter(w => ['learning', 'familiar'].includes(data.items[w.id]?.state ?? ''));
  const nextUnit = UNITS.find(u => subLessons(u).some((_, p) => !data.lessonsDone[lessonKey(u, p)] && !data.lessonsDone[u.id])) ?? UNITS[0];
  const todayPart = nextPart(nextUnit, data);
  const todayWords = subLessons(nextUnit)[todayPart];
  const streak = streakDays(data);
  const stickers = data.stickers ?? [];
  const badges = earnedBadges(data);
  const minutes = Math.floor((Date.now() - startedAt) / 60000);

  useEffect(() => { preloadSpeech(todayWords.map(w => w.en)); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nextUnit.id, todayPart]);

  const startLesson = (u: Unit) => {
    sfx.click(); setUnit(u); setPart(nextPart(u, data)); setView('lesson');
  };
  const completeLesson = (u: Unit, p: number, baseStars: number) => {
    const parts = subLessons(u).length;
    const key = lessonKey(u, p);
    mutate(prev => {
      const lessonsDone = { ...prev.lessonsDone, [key]: Date.now() };
      const unitDone = Array.from({ length: parts }, (_, i) => lessonsDone[lessonKey(u, i)]).every(Boolean)
        || !!prev.lessonsDone[u.id];
      if (unitDone) lessonsDone[u.id] = Date.now();
      return markStudyToday({
        ...prev, stars: prev.stars + baseStars, lessonsDone,
        lessonCompletions: { ...(prev.lessonCompletions ?? {}),
          [key]: (prev.lessonCompletions?.[key] ?? 0) + 1 },
        stickers: unitDone ? Array.from(new Set([...(prev.stickers ?? []), u.id])) : (prev.stickers ?? []),
        updatedAt: Date.now(),
      });
    });
    setBurst(b => b + 1); sfx.fanfare();
    setView('home');
  };

  return (
    <main>
      <Confetti burst={burst} />
      <header>
        <div className="mascot" aria-hidden>🐰</div>
        <div>
          <h1>英语启蒙乐园</h1>
          <p>每天 10–15 分钟 · 听说优先 · ⭐ {data.stars}{streak > 0 ? ` · 🔥 连学 ${streak} 天` : ''}</p>
        </div>
      </header>
      {saveState === 'loading' && <p className="msg">☁️ 正在从云端读取进度…</p>}
      {saveState === 'error' && (
        <p className="msg">⚠️ {saveError}。当前进度只在本次打开的页面里，关掉可能丢失。
          <button onClick={() => loadFromCloud(syncCode, data)}>重试连接云端</button></p>)}
      {isNewCode && saveState === 'saved' && (
        <p className="msg">🔑 已生成家庭同步码 <b>{syncCode}</b>，请家长保存好；
          在另一台设备输入同一个码，就能继续同一份进度。</p>)}

      {view === 'home' && (
        <section>
          <div className="card hero">
            <h2>今日小课：{nextUnit.emoji} {nextUnit.titleZh}
              {subLessons(nextUnit).length > 1 ? `（第 ${todayPart + 1}/${subLessons(nextUnit).length} 小节）` : ''}</h2>
            <p>{nextUnit.goalZh}</p>
            <p className="today-words">{todayWords.map(w =>
              <button key={w.id} className="chip" onClick={() => { sfx.pop(); speak(w.en); }}>
                {w.emoji} {w.en}</button>)}</p>
            <p className="frame">句型：{nextUnit.frame}</p>
            <button className="big" onClick={() => startLesson(nextUnit)}>▶ 开始上课</button>
            {reviews.length > 0 && <p>🔁 今天有 {reviews.length} 个旧词到复习时间啦，上课最后会玩复习小测。</p>}
          </div>

          <div className="card shelf">
            <h3>🎨 我的贴纸册（{stickers.length}/{UNITS.length}）</h3>
            <div className="stickers">{UNITS.map(u => {
              const got = stickers.includes(u.id) || !!data.lessonsDone[u.id];
              return <div key={u.id} className={got ? 'sticker got' : 'sticker'}>
                <span>{got ? u.emoji : '❔'}</span><small>{u.titleZh}</small></div>;
            })}</div>
            <h3>🏅 我的徽章（{badges.length}/{BADGES.length}）</h3>
            <div className="stickers">{BADGES.map(b => {
              const got = badges.includes(b.id);
              return <div key={b.id} className={got ? 'sticker got' : 'sticker'}>
                <span>{got ? b.emoji : '🔒'}</span><small>{b.zh}</small></div>;
            })}</div>
          </div>

          {[0, 1].map(level => (
          <div key={level}>
          <h2>学习路径 Level {level}{level === 1 ? '（进阶，可自由选）' : ''}</h2>
          <div className="grid">
            {UNITS.filter(u => (u.level ?? 0) === level).map((u, i) => {
              const parts = subLessons(u);
              const doneParts = parts.filter((_, p) => data.lessonsDone[lessonKey(u, p)] || data.lessonsDone[u.id]).length;
              const done = u.words.filter(w => ['familiar', 'mastered'].includes(data.items[w.id]?.state ?? '')).length;
              return (
                <button key={u.id} className="unit" style={{ background: u.color }} onClick={() => startLesson(u)}>
                  <span className="unitEmoji">{u.emoji}</span>
                  <b>{i + 1}. {u.titleZh}</b><small>{u.titleEn}</small>
                  <small>{doneParts >= parts.length ? '✅ 学完啦' : `小节 ${doneParts}/${parts.length}`} · 熟悉 {done}/{u.words.length}</small>
                </button>);
            })}
          </div>
          </div>
          ))}
          <div className="row">
            <button className="big alt" onClick={() => setView('phonics')}>🔤 Phonics 声音游戏</button>
            <button className="big alt" onClick={() => setView('parent')}>👨‍👩‍👧 家长角</button>
          </div>
        </section>
      )}

      {view === 'lesson' && (
        <Lesson key={`${unit.id}#${part}`} unit={unit} part={part} words={subLessons(unit)[part]}
          data={data} bump={bump} mutate={mutate} reviews={reviews}
          onDone={baseStars => completeLesson(unit, part, baseStars)}
          onExit={() => { cancelSpeech(); setView('home'); }} />
      )}

      {view === 'phonics' && <Phonics bump={bump} mutate={mutate} data={data} onExit={() => setView('home')} />}

      {view === 'parent' && (
        <section className="card">
          <button className="link" onClick={() => setView('home')}>← 回首页</button>
          <h2>家长角</h2>
          <p>🎯 今日目标：{nextUnit.titleZh} —— {nextUnit.goalZh}</p>
          <p>⏰ 本次已使用约 {minutes} 分钟。4 岁建议每天 10–15 分钟，到了就休息、去线下玩。</p>
          <h3>已掌握（{mastered.length}）</h3>
          <p>{mastered.map(w => `${w.emoji} ${w.en}`).join(' · ') || '还没有，慢慢来，先多听多玩。'}</p>
          <h3>学习中（{learning.length}）</h3>
          <p>{learning.map(w => `${w.emoji} ${w.en}`).join(' · ') || '暂无'}</p>
          <h3>每周报告</h3>
          <p>星星 {data.stars} · 🔥 连学 {streak} 天 · 贴纸 {stickers.length}/{UNITS.length} ·
            徽章 {badges.length}/{BADGES.length} ·
            游戏 {data.gameStats.played} 次，一次找对 {data.gameStats.firstTryCorrect} 次 ·
            待复习 {reviews.length} 个词。</p>
          <h3>线下陪练话术（中英对照）</h3>
          <ul>
            <li>指着东西问：<b>What&apos;s this?</b>（这是什么？）孩子答 It&apos;s a cat. / It&apos;s an elephant.</li>
            <li>吃饭时：<b>Do you like rice?</b>（你喜欢米饭吗？）</li>
            <li>玩动作：<b>Touch your nose! Jump! Stop!</b>（摸鼻子！跳！停！）</li>
            <li>找颜色：<b>I see red. Can you see red?</b>（我看见红色，你能看见吗？）</li>
            <li>鼓励：<b>Great job! Try again!</b>（太棒了！再试一次！）</li>
          </ul>
          <h3>多设备同步（家庭同步码）</h3>
          <p>进度保存在云端，多台设备输入同一个家庭同步码即可，
            不用注册账号。同步码请家长保存好，不要公开发布。</p>
          <p>你的同步码：<b>{syncCode || '…'}</b>{' '}
            <button onClick={async () => {
              try { await navigator.clipboard.writeText(syncCode); setSyncMsg('✅ 同步码已复制'); }
              catch { setSyncMsg('复制失败，请手动记下同步码'); }
            }}>复制同步码</button></p>
          <p className="small">保存状态：{saveState === 'saved' ? '✅ 已保存到云端'
            : saveState === 'saving' ? '☁️ 正在保存…'
            : saveState === 'loading' ? '☁️ 正在读取…' : `⚠️ 未保存：${saveError}`}</p>
          <div className="row sync-row">
            <input value={codeInput} onChange={e => setCodeInput(e.target.value.toUpperCase())}
              placeholder="输入另一台设备的同步码" aria-label="同步码"
              autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} />
            <button onClick={async () => {
              const code = codeInput.trim().toUpperCase();
              if (!code) { setSyncMsg('先输入同步码'); return; }
              setSyncMsg('☁️ 正在切换并合并进度…');
              // A mistyped code must not silently create a fresh profile
              // and switch to it; the other device's code already exists.
              try {
                const existing = await fetchProgress(code);
                if (!existing) {
                  setSyncMsg('⚠️ 没找到这个同步码的进度，请核对后再试（仍在使用原来的同步码）');
                  return;
                }
              } catch {
                setSyncMsg('⚠️ 连接云端失败，仍在使用原来的同步码，请检查网络后重试');
                return;
              }
              const ok = await loadFromCloud(code, data);
              if (ok) {
                storeSyncCode(code); setSyncCode(code); setIsNewCode(false);
                setSyncMsg('✅ 已切换到这个同步码，进度已合并并保存到云端');
              } else {
                setSyncMsg('⚠️ 切换失败，仍在使用原来的同步码，请检查网络后重试');
              }
            }}>使用这个同步码</button>
          </div>
          {syncMsg && <p>{syncMsg}</p>}
          <ListeningList currentUnitId={nextUnit.id} />
          <OpengopToggle />
        </section>
      )}
      <footer>听说优先 · 理解先于开口 · 不考试、不刷题，玩中学 🌈</footer>
    </main>
  );
}

/** 熏听清单: the 21 real-human nursery songs, one per unit, in curriculum
 *  order. Data comes straight from UNITS + lib/songs.ts so the Bilibili
 *  episode page can never drift from the in-lesson song. Tapping a row
 *  opens that exact episode on Bilibili in a new tab. */
function ListeningList({ currentUnitId }: { currentUnitId: string }) {
  const rows = UNITS.filter(u => u.song);
  return (
    <details className="listening-box" open>
      <summary>🎧 熏听清单（{rows.length} 首真人儿歌，点开在 B 站播放）</summary>
      <div className="listening-how">
        <p><b>每天 3 首就够：</b>正在学的单元 1 首 + 学过的复习 1 首 + 孩子自选 1 首。</p>
        <p><b>放在生活里听：</b>早餐、洗澡、睡前循环播放，当背景音就好。</p>
        <p><b>只听不要求跟唱：</b>不用暂停、不用提问、不用考她记住了什么，
          听多了自然会哼、会蹦单词。</p>
        <p><b>一周轮换：</b>「正在学的」跟着课程进度走，「复习」按下面的顺序每周换一批学过的，
          「自选」让孩子自己点，喜欢的可以天天听。</p>
      </div>
      {[0, 1].map(level => (
        <div key={level}>
          <h4>Level {level}{level === 1 ? '（进阶）' : ''}</h4>
          <div className="listening-list">
            {rows.filter(u => (u.level ?? 0) === level).map(u => (
              <a key={u.id} className="listening-row"
                href={`https://www.bilibili.com/video/BV1AK4y1L77Y/?p=${u.song!.bilibiliPage}`}
                target="_blank" rel="noreferrer">
                <span className="listening-emoji" aria-hidden>{u.emoji}</span>
                <span className="listening-text">
                  <b>{u.titleZh} · {u.song!.titleZh}
                    {u.id === currentUnitId && <span className="listening-now">正在学</span>}</b>
                  <small>{u.song!.titleEn}</small>
                </span>
                <span className="listening-play" aria-hidden>▶</span>
              </a>
            ))}
          </div>
        </div>
      ))}
      <p className="small">点任意一首会在 B 站打开对应分集（真人演唱）。
        熏听不算屏幕时间，但播放时尽量只听声音、不盯着看画面。</p>
    </details>
  );
}

/** Parent opt-in: OpenGOP precise pronunciation assessment (default off).
 *  Turning it on downloads ~76MB once (Wi-Fi suggested) into the browser
 *  cache; assessment then runs on-device. Off = existing recognition. */
function OpengopToggle() {
  const [on, setOn] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    setOn(opengopEnabled());
    void opengopDownloaded().then(setDownloaded);
  }, []);
  const toggle = async () => {
    setError('');
    if (on) {
      setOpengopEnabled(false); setOn(false);
      return;
    }
    setProgress(0);
    try {
      await downloadOpengop((ratio, l) => { setProgress(ratio); setLabel(l); });
      setDownloaded(true);
      setOpengopEnabled(true); setOn(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : '下载失败，请检查网络后重试');
      setOpengopEnabled(false); setOn(false);
    } finally {
      setProgress(null);
    }
  };
  return (
    <div className="opengop-box">
      <h3>🎯 精准发音评估（OpenGOP，可选）</h3>
      <p className="small">开启后跟读会用本地发音模型逐音评估（只给鼓励性反馈，不显示分数），
        录音不上传。首次开启需下载约 {OPENGOP_TOTAL_MB}MB，建议连 Wi-Fi；
        下载后缓存在本机，之后不用再下。关闭则用原来的语音识别评估。</p>
      <button className={`big ${on ? '' : 'alt'}`} disabled={progress !== null}
        aria-pressed={on} onClick={() => void toggle()}>
        {progress !== null
          ? `⬇️ 正在下载${label}… ${Math.round(progress * 100)}%`
          : on ? '✅ 精准评估已开启（点此关闭）'
          : downloaded ? '开启精准发音评估（已下载，不用流量）'
          : `开启精准发音评估（下载约 ${OPENGOP_TOTAL_MB}MB）`}
      </button>
      {progress !== null && (
        <div className="opengop-progress" role="progressbar"
          aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>)}
      {error && <p className="small">⚠️ {error}。跟读仍可用原来的识别评估，不影响上课。</p>}
      {downloaded && progress === null && (
        <button className="link" onClick={async () => {
          await deleteOpengopCache();
          setDownloaded(false); setOpengopEnabled(false); setOn(false);
        }}>删除已下载的评估模型（释放约 {OPENGOP_TOTAL_MB}MB）</button>)}
    </div>
  );
}

// ---------------------------------------------------------------- Lesson
type Bump = (id: string, p: Parameters<typeof touchItem>[2]) => void;
type Mutate = (fn: (d: ProgressData) => ProgressData) => void;
const GATE_HINT = [
  '听完儿歌或读完绘本并答对小问题，就能下一步啦',
  '把每个词都点一点听一听',
  '跟读 2 个词就可以啦',
  '跟着做 2 个动作',
  '玩游戏找对 2 次',
  '把句型说出来一次',
  '完成复习小测',
  '',
];

function Lesson({ unit, part, words, data, bump, mutate, reviews, onDone, onExit }: {
  unit: Unit; part: number; words: Word[]; data: ProgressData;
  bump: Bump; mutate: Mutate; reviews: ReturnType<typeof dueReviews>;
  onDone: (baseStars: number) => void; onExit: () => void;
}) {
  const [step, setStep] = useState(0);
  const [doneSteps, setDoneSteps] = useState<boolean[]>(Array(8).fill(false));
  const [msg, setMsg] = useState('');
  const [bubble, setBubble] = useState('Hi! Let\'s play!');
  const [burst, setBurst] = useState(0);
  const [wordIdx, setWordIdx] = useState(0);
  const [frameIdx, setFrameIdx] = useState(0);
  const [qaIdx, setQaIdx] = useState(0);
  const [qaShown, setQaShown] = useState(false);
  const [heardSet, setHeardSet] = useState<Set<string>>(new Set());
  const [tappedId, setTappedId] = useState('');
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [repeatedSet, setRepeatedSet] = useState<Set<string>>(new Set());
  const [tprSet, setTprSet] = useState<Set<string>>(new Set());
  const [gameWins, setGameWins] = useState(0);
  const [gameStars, setGameStars] = useState(0);
  const [recUrl, setRecUrl] = useState('');
  const [recording, setRecording] = useState(false);
  // Follow-along button state machine: idle -> listening -> checking -> idle.
  // Every transition is visible so a tap never looks like "no reaction".
  const [listenPhase, setListenPhase] = useState<'idle' | 'listening' | 'checking'>('idle');
  const [liveHeard, setLiveHeard] = useState('');
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  // Honest follow-along assessment: recognition verdict (or parent rating),
  // never unconditional praise. Stars only for a genuinely correct repeat.
  const [feedback, setFeedback] = useState<{
    target: string; verdict: RepeatVerdict | 'unheard' | 'unavailable';
    heard?: string; wrongWords?: string[]; byParent?: boolean; reason?: string;
  } | null>(null);
  const [showParentRate, setShowParentRate] = useState(false);
  const [speakStars, setSpeakStars] = useState(0);
  const attemptsRef = useRef<Record<string, number>>({});
  const stopListenRef = useRef<(() => void) | null>(null);
  const recBlobRef = useRef<Blob | null>(null);
  const recDoneRef = useRef<(() => void) | null>(null);
  const playbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const word = words[wordIdx % words.length];
  // Sentence-frame practice uses only semantically valid fillers for the
  // frame (e.g. a name for "I'm ___"), not arbitrary vocabulary words.
  const fillers = frameFillers(unit);
  const filler = fillers[frameIdx % fillers.length];
  const parts = subLessons(unit).length;
  const completions = data.lessonCompletions?.[lessonKey(unit, part)] ?? 0;
  const baseStars = completions === 0 ? 3 : completions === 1 ? 2 : 1; // repeat = diminishing
  const stickerNew = part === parts - 1 && !(data.stickers ?? []).includes(unit.id) && !data.lessonsDone[unit.id];

  const markDone = useCallback((s: number) =>
    setDoneSteps(prev => prev[s] ? prev : prev.map((v, i) => i === s ? true : v)), []);
  // Preload all audio this lesson can speak, so taps play instantly
  // from cache instead of waiting on the network.
  useEffect(() => {
    preloadSpeech([
      ...words.map(w => w.en),
      ...(unit.song ? unit.song.lines.map(l => l.text) : unit.chant),
      ...storyPages(unit).map(pg => pg.en),
      ...fillers.map(f => fillFrame(unit.frame, f.en)),
      ...unit.tpr.map(t => t.en),
      ...(unit.qa ?? []).flatMap(x => [x.q, x.a]),
      ...words.map(w => `Find the ${w.en}!`),
      ...unit.words.map(w => w.en),
      ...(unit.storyQ ? [unit.storyQ.en, ...unit.storyQ.options.map(o => o.en)] : []),
      ...PRAISE,
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit.id, part]);

  const celebrate = useCallback((big = false) => {
    const praise = pick(PRAISE);
    setBubble(praise); setBurst(b => b + 1);
    if (big) sfx.fanfare(); else sfx.correct();
    setTimeout(() => speak(praise, { rate: 0.85 }), 350);
  }, []);
  const encourage = useCallback(() => {
    sfx.wrong(); setBubble('Try again! 💪'); setMsg('再听听，Try again!');
  }, []);

  useEffect(() => {
    if (heardSet.size >= words.length) markDone(1);
    if (repeatedSet.size >= Math.min(2, words.length)) markDone(2);
    if (tprSet.size >= Math.min(2, unit.tpr.length)) markDone(3);
    if (gameWins >= 2) markDone(4);
  }, [heardSet, repeatedSet, tprSet, gameWins, words.length, unit.tpr.length, markDone]);

  useEffect(() => {
    if (step === 7) { setBurst(b => b + 1); sfx.star(); setBubble('You did it! 🎉');
      setTimeout(() => speak('Great job! You did it!', { rate: 0.85 }), 300); }
    if (step !== 0) cancelSpeech();
  }, [step]);

  const hearWord = (w: Word) => {
    // Instant visual feedback first; sound follows from cache.
    setTappedId(w.id);
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => setTappedId(''), 700);
    sfx.pop();
    if (!speak(w.en)) setMsg('这个浏览器没有英文语音，请家长读给孩子听');
    bump(w.id, { heard: 1 });
    setHeardSet(prev => new Set(prev).add(w.id));
  };
  /** Apply an assessed verdict. Correct = specific praise + star (max 2/lesson);
   *  close = counts as practiced, gentle correction + demo, no star;
   *  miss/unheard = demo + retry, counts only after 2 tries so no dead end. */
  const applyVerdict = (
    target: string, verdict: RepeatVerdict | 'unheard' | 'unavailable',
    opts: { wordId?: string; heard?: string; wrongWords?: string[]; byParent?: boolean;
      reason?: string; onPass?: () => void } = {},
  ) => {
    const key = `${opts.wordId ?? ''}:${target.toLowerCase()}`;
    attemptsRef.current[key] = (attemptsRef.current[key] ?? 0) + 1;
    const tries = attemptsRef.current[key];
    setFeedback({ target, verdict, heard: opts.heard, wrongWords: opts.wrongWords,
      byParent: opts.byParent, reason: opts.reason });
    const pass = (countRepeat: boolean) => {
      if (countRepeat && opts.wordId) {
        bump(opts.wordId, { repeated: 1 });
        setRepeatedSet(prev => new Set(prev).add(opts.wordId!));
      }
      opts.onPass?.();
    };
    if (verdict === 'correct') {
      setBubble(`Yes! ${target}! 🎉`); setBurst(b => b + 1); sfx.correct();
      setMsg(opts.heard && !opts.byParent
        ? `🎉 我听到了：「${opts.heard}」，${target} 说对啦！`
        : `🎉 ${target} 说对啦！`);
      if (speakStars < 2) {
        setSpeakStars(s => s + 1);
        mutate(prev => ({ ...prev, stars: prev.stars + 1, updatedAt: Date.now() }));
      }
      setTimeout(() => speak(`Yes! ${target}! Great job!`, { rate: 0.85 }), 300);
      pass(true);
    } else if (verdict === 'close') {
      setBubble('So close! 👏'); sfx.pop();
      const wrong = opts.wrongWords?.filter(w => w !== target.toLowerCase());
      setMsg(`👏 很接近啦！${opts.heard ? `我听到了：「${opts.heard}」。` : ''}` +
        (wrong?.length ? `注意 ${wrong.join('、')} 的发音，` : '') +
        `再听一遍示范：${target}`);
      setTimeout(() => speak(target, { rate: 0.72 }), 400);
      pass(true);
    } else {
      setBubble('Try again! 💪'); sfx.wrong();
      // Same word failing twice (miss, unheard, or recognizer error)
      // counts as practiced so the lesson never dead-ends.
      const giveUp = tries >= 2;
      setMsg(verdict === 'unavailable'
        ? `👨‍👩‍👧 ${opts.reason ?? '这次没法自动识别'}。请家长听孩子跟读后评一评` +
          `${giveUp ? '（已经练过啦，可以继续下一步）' : ''}`
        : verdict === 'unheard'
        ? `👂 没听清（识别结果是空的），再大声一点、离手机近一点试试。先听示范：${target}${giveUp ? '（练过啦，下次再来）' : ''}`
        : `💪 ${opts.heard ? `我听到了：「${opts.heard}」，和 ${target} 还不太像。` : ''}` +
          `听示范，跟着慢慢说：${target}${giveUp ? '（练过啦，下次再来）' : ''}`);
      if (verdict !== 'unavailable') setTimeout(() => speak(target, { rate: 0.72 }), 400);
      if (giveUp) pass(true);
    }
  };
  const parentRate = (target: string, rating: RepeatVerdict,
    opts: { wordId?: string; onPass?: () => void } = {}) => {
    setShowParentRate(false);
    applyVerdict(target, rating, { ...opts, byParent: true });
  };
  /** Record for playback (best-effort, local only). Used ONLY when speech
   *  recognition is unsupported — never in parallel with recognition,
   *  which steals the mic on Android. */
  const startPlaybackRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const rec = new MediaRecorder(stream); chunks.current = [];
      rec.ondataavailable = e => chunks.current.push(e.data);
      rec.onstop = () => {
        if (chunks.current.length) {
          recBlobRef.current = new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' });
          setRecUrl(URL.createObjectURL(recBlobRef.current));
        }
        stream.getTracks().forEach(t => t.stop());
        if (streamRef.current === stream) streamRef.current = null;
        recDoneRef.current?.();
        recDoneRef.current = null;
      };
      recRef.current = rec; rec.start();
    } catch { /* no mic for playback; recognition/parent rating still works */ }
  };
  const stopPlaybackRecording = () => {
    try { if (recRef.current?.state === 'recording') recRef.current.stop(); } catch { /* noop */ }
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
  };
  /** Main follow-along: listen, recognize, compare, honest feedback.
   *  State machine idle -> listening -> checking -> idle; every tap gets
   *  immediate visible feedback and the result is guaranteed within ~7s
   *  (listenOnce force-settles; a page-level watchdog is the last resort). */
  const assessRepeat = async (target: string,
    opts: { wordId?: string; onPass?: () => void } = {}) => {
    if (listenPhase === 'listening') {
      // Tap-to-stop: show "checking" instantly, don't wait for onend.
      setListenPhase('checking');
      setMsg('⏳ 说完啦，正在判断…');
      if (stopListenRef.current) stopListenRef.current();
      else if (playbackTimerRef.current) {
        // Unsupported-browser playback recording: stop it now.
        clearTimeout(playbackTimerRef.current); playbackTimerRef.current = null;
        stopPlaybackRecording(); setRecording(false);
        setListenPhase('idle'); setShowParentRate(true);
      }
      return;
    }
    if (listenPhase === 'checking') return; // result is on its way (<1s)
    setFeedback(null); setShowParentRate(false); setRecUrl(''); setLiveHeard('');
    recBlobRef.current = null;
    // Immediate feedback before any async work.
    setListenPhase('listening'); setRecording(true);
    sfx.pop();
    // OpenGOP precise assessment (parent opt-in, models already downloaded):
    // record -> on-device phoneme scoring. Any failure falls back to
    // parent rating below, never blocks the lesson.
    if (opengopEnabled() && await opengopDownloaded()) {
      cancelSpeech();
      setMsg(`🎙️ 正在录，大声说：${target}（说完点「说完啦」）`);
      await startPlaybackRecording();
      if (!recRef.current) {
        setRecording(false); setListenPhase('idle');
        applyVerdict(target, 'unavailable', { ...opts, reason: '没有麦克风权限，没法录音评估' });
        setShowParentRate(true);
        return;
      }
      await new Promise<void>(resolve => {
        let settled = false;
        const finish = () => { if (!settled) { settled = true; resolve(); } };
        recDoneRef.current = finish;
        stopListenRef.current = () => { stopPlaybackRecording(); setTimeout(finish, 800); };
        playbackTimerRef.current = setTimeout(() => {
          playbackTimerRef.current = null;
          stopPlaybackRecording();
          setTimeout(finish, 800);
        }, 7000);
      });
      if (playbackTimerRef.current) {
        clearTimeout(playbackTimerRef.current); playbackTimerRef.current = null;
      }
      stopListenRef.current = null;
      setRecording(false); setListenPhase('checking');
      setMsg('⏳ 说完啦，正在判断发音…');
      const blob = recBlobRef.current;
      const result = blob ? await assessWithOpengop(blob, target) : null;
      setListenPhase('idle');
      if (result) {
        applyVerdict(target, result.verdict,
          { ...opts, wrongWords: result.weakWords.filter(w => w.toLowerCase() !== target.toLowerCase()) });
      } else {
        applyVerdict(target, 'unavailable',
          { ...opts, reason: '精准评估这次没成功（模型或录音问题）' });
        setShowParentRate(true);
      }
      return;
    }
    if (!recognitionSupported()) {
      // iOS Safari / in-app browsers: record for playback, parent rates.
      // Sequential only — recording and recognition never run together.
      setFeedback({ target, verdict: 'unavailable',
        reason: '这个浏览器不支持自动识别发音（iPhone Safari/微信内置浏览器常见）' });
      setMsg('🎙️ 正在录，大声说完点「说完啦」，再请家长评一评 👨‍👩‍👧');
      await startPlaybackRecording();
      playbackTimerRef.current = setTimeout(() => {
        playbackTimerRef.current = null;
        stopPlaybackRecording(); setRecording(false);
        setListenPhase('idle'); setShowParentRate(true);
      }, 5000);
      return;
    }
    cancelSpeech();
    setMsg(`👂 正在听…大声说：${target}（说完点「说完啦」）`);
    // Recognition ONLY while assessing. Running MediaRecorder in parallel
    // steals the mic on Android and recognition hears nothing — that was
    // a main reason repeats never passed. Playback recording is only
    // used in the unsupported-browser path above.
    const startedAt = Date.now();
    const listen = (timeoutMs: number) => listenOnce({
      timeoutMs,
      registerStop: fn => { stopListenRef.current = fn; },
      onInterim: text => setLiveHeard(text),
    });
    try {
      let result = await listen(7000);
      if (!result.ok && result.error === 'audio-capture') {
        // One clean retry, but never beyond the ~7s total budget.
        const left = 7000 - (Date.now() - startedAt);
        if (left > 1500) result = await listen(left);
      }
      setListenPhase('checking');
      if (result.ok) {
        const scored = scoreRepeat(target, result.transcripts);
        if (!scored.heard.trim()) {
          applyVerdict(target, 'unheard', opts);
        } else {
          applyVerdict(target, scored.verdict,
            { ...opts, heard: scored.heard, wrongWords: scored.wrongWords });
        }
      } else if (result.error === 'no-speech' || result.error === 'aborted') {
        applyVerdict(target, 'unheard', opts);
      } else {
        const reason =
          result.error === 'not-allowed' ? '没有麦克风权限，没法识别（请在浏览器设置里允许麦克风）'
          : result.error === 'network' ? '识别服务连不上网络（Chrome 识别需要联网）'
          : result.error === 'audio-capture' ? '麦克风被占用或没采到声音'
          : result.error === 'unsupported' ? '这个浏览器不支持自动识别发音'
          : '识别出了点问题';
        applyVerdict(target, 'unavailable', { ...opts, reason });
        setShowParentRate(true);
      }
    } catch {
      applyVerdict(target, 'unavailable', { ...opts, reason: '识别出了点问题' });
      setShowParentRate(true);
    } finally {
      // Button can never stay stuck in listening/checking.
      setRecording(false); setListenPhase('idle'); stopListenRef.current = null;
    }
  };
  const onGameWin = (firstTry: boolean) => {
    mutate(prev => markStudyToday({
      ...prev,
      stars: prev.stars + (firstTry && gameStars < 2 ? 1 : 0),
      gameStats: { played: prev.gameStats.played + 1,
        firstTryCorrect: prev.gameStats.firstTryCorrect + (firstTry ? 1 : 0) },
      updatedAt: Date.now(),
    }));
    if (firstTry && gameStars < 2) setGameStars(g => g + 1);
    setGameWins(w => w + 1);
    celebrate();
  };

  const parentRateButtons = (target: string,
    opts: { wordId?: string; onPass?: () => void } = {}) => (
    <div className="parent-rate">
      <p className="small">👨‍👩‍👧 家长评一评：孩子说得怎么样？</p>
      <div className="row">
        <button className="big" onClick={() => parentRate(target, 'correct', opts)}>🌟 说对了</button>
        <button className="big alt" onClick={() => parentRate(target, 'close', opts)}>👏 差不多</button>
        <button onClick={() => parentRate(target, 'miss', opts)}>💪 再练练</button>
      </div>
    </div>
  );

  const listenLabel = (idle: string) =>
    listenPhase === 'listening' ? '👂 正在听…说完点我'
    : listenPhase === 'checking' ? '⏳ 正在判断…'
    : idle;
  const listenStatus = listenPhase !== 'idle' && (
    <p className={`listen-status ${listenPhase}`} role="status" aria-live="polite">
      <span className="listen-dots" aria-hidden><i /><i /><i /></span>
      {listenPhase === 'listening'
        ? <>正在听，大声说{liveHeard ? <>，我听到了：「{liveHeard}」</> : '…'}说完点上面的按钮</>
        : '说完啦，正在判断…'}
    </p>);

  return (
    <section className="card lesson">
      <Confetti burst={burst} />
      <button className="link" onClick={onExit}>← 回首页</button>
      <div className="lesson-head">
        <div className="mascot-wrap">
          <div className={`mascot big-mascot ${burst ? 'bounce' : ''}`} key={burst} aria-hidden>🐰</div>
          <div className="bubble">{bubble}</div>
        </div>
        <div>
          <h2>{unit.emoji} {unit.titleZh} · {unit.titleEn}</h2>
          <p className="small">第 {part + 1}/{parts} 小节 · 本节 {words.length} 个词：{words.map(w => w.en).join(' · ')}</p>
        </div>
      </div>
      <div className="steps">{STEPS.map((s, i) =>
        <span key={s} className={i === step ? 'on' : doneSteps[i] ? 'done' : ''}>
          {doneSteps[i] && i !== step ? '✓ ' : ''}{s}</span>)}</div>

      {step === 0 && <WarmUp unit={unit} onDone={() => markDone(0)} celebrate={celebrate} encourage={encourage} />}

      {step === 1 && (<div className="center">
        <p>点大图听单词，听完每个词哦 👂</p>
        <div className="grid word-grid">
          {words.map(w => (
            <button key={w.id} className={`wordCard ${heardSet.has(w.id) ? 'heard' : ''} ${tappedId === w.id ? 'tapped' : ''}`}
              onClick={() => hearWord(w)}>
              {tappedId === w.id && <span className="tap-star" aria-hidden>⭐</span>}
              {heardSet.has(w.id) && <span className="check">✓</span>}
              <span>{w.emoji}</span><b>{w.en}</b>
              <small>{w.zh}{w.action ? ` · ${w.action}` : ''}</small>
            </button>))}
        </div>
        <p className="small">已听 {heardSet.size}/{words.length}</p>
      </div>)}

      {step === 2 && (<div className="center">
        <p>听一听，大声跟读 🗣️（跟读 2 个词过关）</p>
        <button className={`wordCard ${tappedId === word.id ? 'tapped' : ''}`} onClick={() => hearWord(word)}>
          {tappedId === word.id && <span className="tap-star" aria-hidden>⭐</span>}
          <span>{word.emoji}</span><b>{word.en}</b><small>{word.zh} · 点我听</small>
        </button>
        <div className="row">
          <button className="big" onClick={() => speak(word.en)}>🔊 听</button>
          <button className={`big alt listen-btn ${listenPhase}`} aria-pressed={listenPhase === 'listening'}
            onClick={() => void assessRepeat(word.en, { wordId: word.id })}>
            {listenLabel('🎙️ 说给我听')}</button>
        </div>
        <div className="row">
          <button onClick={() => { setFeedback(null); setShowParentRate(false); setRecUrl(''); setWordIdx(i => (i + words.length - 1) % words.length); }}>⬅ 上一个</button>
          <span>{(wordIdx % words.length) + 1}/{words.length}{repeatedSet.has(word.id) ? ' ✓' : ''}</span>
          <button onClick={() => { setFeedback(null); setShowParentRate(false); setRecUrl(''); setWordIdx(i => i + 1); }}>下一个 ➡</button>
        </div>
        {listenStatus}
        {recUrl && <audio controls src={recUrl} />}
        {feedback && feedback.target === word.en && (
          <p className={`feedback ${feedback.verdict}`}>
            {feedback.heard && !feedback.byParent && <>👂 我听到了：「{feedback.heard}」<br /></>}
            {feedback.verdict === 'correct' ? `🌟 ${word.en} 说对啦${feedback.byParent ? '（家长评的）' : ''}！`
              : feedback.verdict === 'close' ? `👏 很接近！${feedback.wrongWords?.length ? `注意 ${feedback.wrongWords.join('、')}，` : ''}再听示范跟读一次`
              : feedback.verdict === 'unavailable' ? `👨‍👩‍👧 ${feedback.reason ?? '这次没法自动识别'}，请家长评一评`
              : feedback.verdict === 'unheard' ? '👂 没听清（识别结果是空的），大声一点、离手机近一点再试'
              : `💪 还不太像，听示范慢慢说：${word.en}`}
          </p>)}
        {showParentRate
          ? parentRateButtons(word.en, { wordId: word.id })
          : <button className="big alt parent-rate-entry" onClick={() => setShowParentRate(true)}>
              👨‍👩‍👧 识别不准？家长来评</button>}
      </div>)}

      {step === 3 && (<div className="center">
        <p>听指令，做动作！（TPR，做 2 个过关）🏃</p>
        {unit.tpr.map(t => (
          <button key={t.en} className={`tpr ${tprSet.has(t.en) ? 'heard' : ''}`}
            onClick={() => { sfx.pop(); speak(t.en); setTprSet(prev => new Set(prev).add(t.en)); }}>
            🔊 {t.en}{tprSet.has(t.en) ? ' ✓' : ''}<small>{t.zh}</small></button>))}
      </div>)}

      {step === 4 && (
        <Games unit={unit} words={words} part={part} wins={gameWins} bump={bump}
          onWin={onGameWin} encourage={encourage} />)}

      {step === 5 && (<div className="center">
        <p>句型小对话，家长问、孩子答 💬</p>
        {unit.qa && unit.qa.length > 0 && (() => {
          const qa = unit.qa[qaIdx % unit.qa.length];
          return (<div className="qa-card">
            <p className="small">🗣️ 问答轮换：先听问题，想一想再看答案</p>
            <button className="big alt" onClick={() => { sfx.pop(); speak(qa.q, { rate: 0.8 }); }}>🔊 {qa.q}</button>
            {qaShown
              ? <button className="big" onClick={() => { sfx.pop(); speak(qa.a, { rate: 0.8 }); }}>💬 {qa.a}</button>
              : <button className="big" onClick={() => { setQaShown(true); speak(qa.a, { rate: 0.8 }); }}>👀 看答案，听一听</button>}
            <button className="link" onClick={() => { setQaIdx(i => i + 1); setQaShown(false); }}>换一个问题 🔄</button>
          </div>);
        })()}
        <p className="frame big-frame">{fillFrame(unit.frame, filler.en)}</p>
        <button className="wordCard" onClick={() => { sfx.pop(); speak(fillFrame(unit.frame, filler.en)); if (filler.wordId) bump(filler.wordId, { heard: 1 }); }}>
          <span>{filler.emoji}</span><b>{filler.en}</b><small>{filler.zh} · 点我听整句</small>
        </button>
        <div className="row wrap">{fillers.map((f, i) =>
          <button key={f.en} className="chip" onClick={() => { setFeedback(null); setShowParentRate(false); setRecUrl(''); setFrameIdx(i); speak(fillFrame(unit.frame, f.en)); }}>
            {f.emoji} {f.en}</button>)}</div>
        <button className={`big alt listen-btn ${listenPhase}`} aria-pressed={listenPhase === 'listening'}
          onClick={() => void assessRepeat(fillFrame(unit.frame, filler.en),
          { wordId: filler.wordId, onPass: () => markDone(5) })}>
          {listenLabel('🎙️ 说整句给我听')}</button>
        {listenStatus}
        {feedback && feedback.target === fillFrame(unit.frame, filler.en) && (
          <p className={`feedback ${feedback.verdict}`}>
            {feedback.heard && !feedback.byParent && <>👂 我听到了：「{feedback.heard}」<br /></>}
            {feedback.verdict === 'correct' ? '🌟 整句说对啦！'
              : feedback.verdict === 'close' ? `👏 很接近！${feedback.wrongWords?.length ? `注意 ${feedback.wrongWords.join('、')}，` : ''}再听示范`
              : feedback.verdict === 'unavailable' ? `👨‍👩‍👧 ${feedback.reason ?? '这次没法自动识别'}，请家长评一评`
              : feedback.verdict === 'unheard' ? '👂 没听清（识别结果是空的），大声一点、离手机近一点再试'
              : '💪 还不太像，听示范慢慢说整句'}
          </p>)}
        {showParentRate
          ? parentRateButtons(fillFrame(unit.frame, filler.en),
              { wordId: filler.wordId, onPass: () => markDone(5) })
          : <button className="big alt parent-rate-entry" onClick={() => setShowParentRate(true)}>
              👨‍👩‍👧 识别不准？家长来评</button>}
      </div>)}

      {step === 6 && (
        <ReviewQuiz reviews={reviews} mutate={mutate} celebrate={celebrate}
          encourage={encourage} onDone={() => markDone(6)} />)}

      {step === 7 && (<div className="center">
        <p className="stars">{'⭐'.repeat(baseStars + gameStars + speakStars)}</p>
        <h3>今天学了：{unit.titleZh}（第 {part + 1} 小节）</h3>
        <p>{words.map(w => `${w.emoji} ${w.en}`).join(' · ')}</p>
        <p>句型：{fillFrame(unit.frame, fillers[0].en)}</p>
        {stickerNew && <p className="sticker-win">🎨 新贴纸到手：{unit.emoji} {unit.titleZh}！去贴纸册看看</p>}
        {completions > 0 && <p className="small">这一小节上过啦，星星变少一点，学新课星星更多哦</p>}
        <p>🏠 回家这样练：{unit.parentTipZh}</p>
        <button className="big" onClick={() => onDone(baseStars)}>领 {baseStars} 颗星，回首页</button>
      </div>)}

      {msg && <p className="msg">{msg}</p>}
      <div className="row nav">
        <button disabled={step === 0} onClick={() => { sfx.click(); setStep(step - 1); setMsg(''); }}>⬅ 上一步</button>
        <button disabled={step === STEPS.length - 1 || !doneSteps[step]}
          onClick={() => { sfx.click(); setStep(step + 1); setMsg(''); }}>
          {doneSteps[step] || step === STEPS.length - 1 ? '下一步 ➡' : '先完成这一步哦'}</button>
      </div>
      {!doneSteps[step] && step < 7 && <p className="small center gate-hint">💡 {GATE_HINT[step]}</p>}
    </section>
  );
}

/** Step 0: real human nursery-song video (Bilibili) + lyrics, and a tap-through picture book. */
function WarmUp({ unit, onDone, celebrate, encourage }: {
  unit: Unit; onDone: () => void; celebrate: () => void; encourage: () => void;
}) {
  const [tab, setTab] = useState<'chant' | 'story'>('chant');
  const [activeLine, setActiveLine] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [page, setPage] = useState(0);
  const [wrongOpts, setWrongOpts] = useState<string[]>([]);
  const [answered, setAnswered] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const doneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pages = storyPages(unit);
  const q = unit.storyQ;
  const options = useMemo(() => {
    if (!q) return [];
    const seen = new Set<string>();
    const deduped = q.options.filter(o => {
      if (seen.has(o.en.toLowerCase()) || seen.has(o.emoji)) return false;
      seen.add(o.en.toLowerCase()); seen.add(o.emoji);
      return true;
    });
    // Guarantee the correct answer is present and tappable.
    if (!deduped.some(o => o.en === q.answerEn))
      deduped.push(q.options.find(o => o.en === q.answerEn) ?? { en: q.answerEn, emoji: '⭐' });
    return shuffle(deduped);
  }, [q]);

  const stopChant = useCallback(() => {
    stopRef.current?.(); stopRef.current = null;
    if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
    doneTimerRef.current = null;
    setPlaying(false); setActiveLine(-1);
  }, []);
  useEffect(() => stopChant, [stopChant]);

  const song = unit.song;
  const songLines = song ? song.lines.map(l => l.text) : unit.chant;
  const [videoReady, setVideoReady] = useState(false);
  const [videoSlow, setVideoSlow] = useState(false);
  const [videoKey, setVideoKey] = useState(0);
  const [listened, setListened] = useState(false);
  // Bilibili sometimes restricts embedded playback / loads slowly.
  // If the player hasn't loaded in 8s, show the fallback hint; the
  // "open in Bilibili" + reload buttons below the player are always
  // there, and lyrics read-aloud + 我听完啦 never block on the video.
  useEffect(() => {
    if (tab !== 'chant' || videoReady) return;
    const t = setTimeout(() => setVideoSlow(true), 8000);
    return () => clearTimeout(t);
  }, [tab, videoReady, videoKey]);
  const reloadVideo = () => {
    sfx.pop();
    setVideoReady(false); setVideoSlow(false);
    setVideoKey(k => k + 1);
  };
  /** Fallback / follow-along: clear human reading, line by line.
   *  No pitch shifting — that sounded strange. */
  const readLyrics = () => {
    stopChant(); setPlaying(true);
    stopRef.current = speakQueue(songLines, {
      rate: 0.85,
      onLine: (i) => { setActiveLine(i); },
      onDone: () => {
        doneTimerRef.current = setTimeout(() => {
          doneTimerRef.current = null;
          stopRef.current = null;
          setPlaying(false); setActiveLine(-1); setListened(true);
        }, 600);
      },
    });
  };
  const finishSong = () => { stopChant(); setListened(true); onDone(); celebrate(); };
  const readPage = (i: number) => { sfx.pop(); speak(pages[i].en, { rate: 0.8 }); };

  return (
    <div className="center">
      <div className="row tabs">
        <button className={tab === 'chant' ? 'tab on' : 'tab'}
          onClick={() => { setVideoReady(false); setVideoSlow(false); setTab('chant'); }}>🎵 儿歌</button>
        <button className={tab === 'story' ? 'tab on' : 'tab'} onClick={() => { stopChant(); setTab('story'); }}>📖 绘本故事</button>
      </div>
      {tab === 'chant' && (<>
        {song && <p className="song-title">🎶 {song.titleEn}<br /><small>{song.titleZh}</small></p>}
        {song && <p className="song-cta">▶️ 点下面视频，看真人唱儿歌，跟着一起唱！🎤</p>}
        {song && (<>
          <div className="song-video">
            <iframe
              key={videoKey}
              src={`https://player.bilibili.com/player.html?bvid=BV1AK4y1L77Y&cid=${song.bilibiliCid}&page=${song.bilibiliPage}&autoplay=0&danmaku=0`}
              title={`${song.titleEn} 真人儿歌视频`}
              loading="lazy"
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="no-referrer-when-downgrade"
              onLoad={() => { setVideoReady(true); setVideoSlow(false); }}
              onError={() => setVideoSlow(true)}
            />
          </div>
          <div className="row song-video-actions">
            <a className="big alt song-video-link"
              href={`https://www.bilibili.com/video/BV1AK4y1L77Y/?p=${song.bilibiliPage}`}
              target="_blank" rel="noopener noreferrer">📺 在B站打开</a>
            <button type="button" className="big alt" onClick={reloadVideo}>🔄 重新加载视频</button>
          </div>
        </>)}
        {videoSlow && !videoReady && (
          <p className="msg">📺 视频没加载出来，可能是B站限制——点「在B站打开」看真人唱。</p>
        )}
        <div className="row song-actions">
          <button className="big song-done" onClick={finishSong}>{listened ? '✅ 我听完啦' : '🎧 我听完啦'}</button>
        </div>
        <details className="lyrics-box">
          <summary>📝 歌词跟读（念的，不是唱的；唱的在上面视频里）</summary>
          {songLines.map((l, i) =>
            <button key={`${i}-${l}`} type="button"
              className={`chant chant-line ${i === activeLine ? 'chant-on' : ''}`}
              onClick={() => { sfx.pop(); setActiveLine(i); speak(l, { rate: 0.85 }); }}
              aria-label={`听这一行：${l}`}>{l} 🔊</button>)}
          {playing
            ? <button className="link" onClick={stopChant}>⏹ 停跟读</button>
            : <button className="link" onClick={readLyrics}>🔊 逐行跟读歌词</button>}
        </details>
      </>)}
      {tab === 'story' && (<>
        {page < pages.length ? (<>
          <button className="story-scene" onClick={() => readPage(page)} aria-label="点读这一页">
            <span className="story-emoji">{pages[page].emoji}</span>
            <span className="story-text">{pages[page].en}</span>
            <small>👆 点一点，听我读</small>
          </button>
          <div className="dots">{pages.map((_, i) =>
            <span key={i} className={i === page ? 'dot on' : 'dot'} />)}
            {q && <span className="dot" />}</div>
          <div className="row">
            <button disabled={page === 0} onClick={() => { setPage(page - 1); }}>⬅ 上一页</button>
            <button className="big" onClick={() => {
              const n = page + 1; setPage(n);
              if (n < pages.length) setTimeout(() => readPage(n), 250);
              else if (q) setTimeout(() => speak(q.en, { rate: 0.8 }), 250);
              else onDone();
            }}>{page === pages.length - 1 ? '小问题 ❓' : '下一页 ➡'}</button>
          </div>
          <p className="small">{unit.storyZh}</p>
        </>) : q && (<>
          <p className="frame big-frame">{q.en}</p>
          <p>{q.zh}</p>
          <button className="big alt" onClick={() => speak(q.en, { rate: 0.8 })}>🔊 再听一次</button>
          <div className="grid game-grid">
            {options.map(o => (
              <button key={o.en} className={`wordCard ${answered && o.en === q.answerEn ? 'correct' : ''}`}
                disabled={wrongOpts.includes(o.en) || answered}
                onClick={() => {
                  if (o.en === q.answerEn) { setAnswered(true); speak(o.en); onDone(); celebrate(); }
                  else { setWrongOpts(w => [...w, o.en]); encourage(); }
                }}>
                <span>{o.emoji}</span>{answered && o.en === q.answerEn && <b>{o.en}</b>}
              </button>))}
          </div>
          {answered && <p className="msg">🎉 答对啦！</p>}
          {!answered && options.length > 0 && options.every(o => wrongOpts.includes(o.en)) && (<>
            <p className="msg">没关系，再试一次！🌈</p>
            <button className="big" onClick={() => setWrongOpts([])}>↺ 再玩一次</button>
          </>)}
          <button className="link" onClick={() => { setPage(0); setAnswered(false); setWrongOpts([]); }}>↺ 再读一遍绘本</button>
        </>)}
      </>)}
    </div>
  );
}

// ---------------------------------------------------------------- Games
// 8 rotating game types: consecutive rounds never repeat a type, and the
// starting offset shifts per sub-lesson so units feel different.
const GAME_TYPES = ['listen', 'hide', 'shadow', 'feed', 'puzzle', 'count', 'action', 'memory'] as const;
const GAME_NAMES: Record<string, string> = {
  listen: '👂 听音选图', hide: '🌿 草丛捉迷藏', shadow: '🌑 影子配对', feed: '🐰 喂小兔',
  puzzle: '🧩 句型拼图', count: '🔢 数一数', action: '🤸 听指令做动作', memory: '🃏 记忆配对',
};
const GAME_CHEERS = ['没关系，再看看线索！🌈', '差一点点，你可以的！💪', '慢慢来，仔细听一听！👂', '好尝试！再找一找！⭐'];
const NUM_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

function Games({ unit, words, part, wins, bump, onWin, encourage }: {
  unit: Unit; words: Word[]; part: number; wins: number; bump: Bump;
  onWin: (firstTry: boolean) => void; encourage: () => void;
}) {
  const [round, setRound] = useState(0);
  const type = GAME_TYPES[(part + round) % GAME_TYPES.length];
  return (
    <div className="center">
      <p><b>{GAME_NAMES[type]}</b> · 已找对 {wins} 次（找对 2 次过关）</p>
      <GameRound key={`${type}-${round}`} type={type} round={round} unit={unit} words={words} bump={bump}
        onWin={firstTry => onWin(firstTry)} encourage={encourage}
        onNext={() => setRound(r => r + 1)}
        onRetry={() => setRound(r => r + GAME_TYPES.length)} />
    </div>
  );
}

function GameRound({ type, round, unit, words, bump, onWin, encourage, onNext, onRetry }: {
  type: string; round: number; unit: Unit; words: Word[]; bump: Bump;
  onWin: (firstTry: boolean) => void; encourage: () => void; onNext: () => void;
  onRetry: () => void;
}) {
  // Setup is created ONCE per round (useState initializer, remounted by key).
  // It must NOT be a useMemo on [unit, words]: `words` is a fresh slice on
  // every parent render, so each miss (which updates progress data) used to
  // re-randomize target+options while `wrong` stayed — the new target could
  // land on an already-disabled card and the round became unwinnable.
  const [setup] = useState(() => {
    // Target comes from this sub-lesson; options are deduped by id/word/emoji
    // and always include the target, so every round is winnable.
    const target = pick(words.filter(isPictureWord).length ? words.filter(isPictureWord) : words);
    // Difficulty ramps with rounds played: 3 options early, 4 later.
    const options = buildOptions(target, [words, unit.words], round >= 3 ? 4 : 3);
    const numIdx = NUM_WORDS.indexOf(target.en);
    const count = unit.id === 'numbers' && numIdx >= 1
      ? numIdx // count exactly the target number, so the answer matches the word
      : 2 + Math.floor(Math.random() * 4); // 2-5
    const countChoices = shuffle(Array.from(new Set(
      [count, count + 1, count > 1 ? count - 1 : count + 2])));
    const memoryWords = pickDistinctWords([words, unit.words], round >= 3 ? 3 : 2);
    // Sentence puzzle reuses the unit frame + a legal filler (no new vocab).
    const fillers = frameFillers(unit);
    const filler = fillers.find(f => f.wordId === target.id) ?? pick(fillers);
    const sentence = fillFrame(unit.frame, filler.en);
    const tokens = sentence.replace(/[.?!]+$/, '').split(/\s+/).filter(Boolean);
    const chips = shuffle(tokens.map((t, i) => ({ key: `${i}-${t}`, t })));
    // Action check-in reuses the unit's own TPR instructions (2 in a row).
    const actions = shuffle(unit.tpr).slice(0, Math.min(2, unit.tpr.length));
    return { target, options, count, countChoices, sentence, tokens, chips, actions,
      cards: shuffle(memoryWords.flatMap(w => [{ key: `${w.id}a`, w }, { key: `${w.id}b`, w }])) };
  });
  const { target, options, count, countChoices, cards, sentence, tokens, chips, actions } = setup;
  const [wrong, setWrong] = useState<string[]>([]);
  const [won, setWon] = useState(false);
  const [counted, setCounted] = useState<Set<number>>(new Set());
  const [flipped, setFlipped] = useState<string[]>([]);
  const [cheer, setCheer] = useState('');
  const [shakeId, setShakeId] = useState('');
  const [built, setBuilt] = useState<string[]>([]); // puzzle chip keys, in tap order
  const [actionIdx, setActionIdx] = useState(0);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const itemEn = unit.id === 'numbers' ? 'apples'
    : target.en === 'fish' ? 'fish'
    : /(s|x|ch|sh)$/.test(target.en) ? `${target.en}es`
    : /[^aeiou]y$/.test(target.en) ? `${target.en.slice(0, -1)}ies`
    : `${target.en}s`;
  const itemEmoji = unit.id === 'numbers' ? '🍎' : target.emoji;
  const prompt = type === 'feed' ? (unit.id === 'food' ? `Give Bunny the ${target.en}!` : `Find the ${target.en}!`)
    : type === 'count' ? 'Count with me!'
    : type === 'shadow' ? `Find the shadow of the ${target.en}!`
    : type === 'puzzle' ? sentence
    : type === 'action' ? (actions[actionIdx]?.en ?? target.en)
    : `Find the ${target.en}!`;

  // Never-stuck fallback: every option tapped and still not won -> offer a
  // fresh round of the same game. (With a stable setup the target is always
  // among the options, so this is only a safety net.)
  const exhausted = !won && (
    ((type === 'listen' || type === 'hide' || type === 'feed' || type === 'shadow') &&
      options.length > 0 && options.every(o => wrong.includes(o.id))) ||
    (type === 'count' && counted.size >= count &&
      countChoices.every(n => wrong.includes(`n${n}`))));
  const onlyTargetLeft = !won && (type === 'listen' || type === 'hide' || type === 'feed' || type === 'shadow') &&
    options.filter(o => !wrong.includes(o.id)).length === 1 &&
    !wrong.includes(target.id);

  useEffect(() => { const t = setTimeout(() => speak(prompt, { rate: 0.8 }), 350); return () => clearTimeout(t); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [actionIdx]);
  const win = () => {
    if (won) return;
    setWon(true);
    bump(target.id, { listenCorrect: 1 });
    setCheer('');
    setTimeout(() => speak(type === 'puzzle' ? sentence : target.en, { rate: 0.8 }), 500);
    onWin(wrong.length === 0);
  };
  const miss = (id: string) => {
    if (won || wrong.includes(id)) return;
    setWrong(w => [...w, id]);
    setCheer(pick(GAME_CHEERS));
    setShakeId(id);
    setTimeout(() => setShakeId(''), 550);
    bump(target.id, { listenWrong: 1 });
    encourage();
  };
  const optionCard = (o: Word, extra = '') => (
    <button key={o.id} className={`wordCard ${extra} ${won && o.id === target.id ? 'correct' : ''} ${onlyTargetLeft && o.id === target.id ? 'hint-pulse' : ''} ${shakeId === o.id ? 'shake' : ''}`}
      disabled={wrong.includes(o.id) || won}
      onClick={() => o.id === target.id ? win() : miss(o.id)}>
      <span>{o.emoji}</span>
      {won && o.id === target.id && <b>{o.en}</b>}
    </button>);

  return (
    <div>
      <button className="big alt" onClick={() => speak(prompt, { rate: 0.8 })}>🔊 再听一次</button>

      {(type === 'listen') && <div className={`grid game-grid ${options.length === 4 ? 'four' : ''}`}>{options.map(o => optionCard(o))}</div>}

      {type === 'hide' && (() => {
        // Clue-based hide-and-seek (never pure guessing): every friend peeks
        // over the grass, the target's grass wiggles with footprints in
        // front, and each miss reveals more of everyone.
        const peek = won ? 1 : [0.42, 0.62, 0.85][Math.min(wrong.length, 2)];
        return (<>
        <p>听一听，<b>{target.en}</b> 躲在哪丛摇晃的草后面？看脚印找找看！🐾</p>
        {target.action && <p className="small">💡 线索：它会{target.action}哦</p>}
        <div className={`grid game-grid ${options.length === 4 ? 'four' : ''}`}>{options.map(o => {
          const revealed = won && o.id === target.id || wrong.includes(o.id);
          const isTarget = o.id === target.id;
          return (
            <button key={o.id} aria-label={revealed ? o.en : '草丛'}
              className={`wordCard grass ${won && isTarget ? 'correct pop-in' : ''} ${(onlyTargetLeft || wrong.length >= 2) && isTarget && !won ? 'hint-pulse' : ''} ${shakeId === o.id ? 'shake' : ''}`}
              disabled={wrong.includes(o.id) || won}
              onClick={() => isTarget ? win() : miss(o.id)}>
              <span className="peek-wrap">
                <span className="peek-face" style={{ transform: `translateY(${(1 - (revealed ? 1 : peek)) * 58}%)` }}>{o.emoji}</span>
                {!revealed && <span className="peek-grass">🌿🌿🌿</span>}
              </span>
              {isTarget && !revealed && <small className="footprints">🐾🐾</small>}
              {revealed && <b>{o.en}</b>}
            </button>);
        })}</div>
        {!won && wrong.length === 1 && <p className="msg">💡 草丛摇得更厉害啦，耳朵露出来了，再看看！</p>}
        {!won && wrong.length >= 2 && <p className="msg">💡 它快藏不住啦，点发光的那丛草！</p>}
        </>);
      })()}

      {type === 'shadow' && (<>
        <p>这是谁的影子？点一点配对！🌑</p>
        <div className="shadow-target">{target.emoji}<small>{target.en}</small></div>
        <div className={`grid game-grid ${options.length === 4 ? 'four' : ''}`}>{options.map(o => optionCard(o, 'shadow-card'))}</div>
        {!won && wrong.length >= 2 && <p className="msg">💡 看形状：和上面长得一样的影子就是它！</p>}
      </>)}

      {type === 'puzzle' && (() => {
        const nextToken = tokens[built.length];
        return (<>
        <p>听一听，按顺序点词，拼出这句话！🧩</p>
        <div className="puzzle-built" aria-live="polite">
          {tokens.map((t, i) => <span key={i} className={i < built.length ? 'puzzle-slot filled' : 'puzzle-slot'}>
            {i < built.length ? t : '· · ·'}</span>)}
        </div>
        <div className="row puzzle-chips">
          {chips.map(c => {
            const used = built.includes(c.key);
            const hinted = !won && wrong.length >= 2 && !used && c.t === nextToken;
            return (
              <button key={c.key} disabled={used || won}
                className={`chip puzzle-chip ${used ? 'used' : ''} ${hinted ? 'hint-pulse' : ''} ${shakeId === c.key ? 'shake' : ''}`}
                onClick={() => {
                  sfx.pop(); speak(c.t, { rate: 0.8 });
                  if (c.t === nextToken) {
                    const next = [...built, c.key];
                    setBuilt(next);
                    if (next.length >= tokens.length) win();
                  } else {
                    // Wrong chips stay tappable (never a dead end); two
                    // misses light up the next correct word.
                    setWrong(w => [...w, `pz${w.length}`]);
                    setCheer(pick(GAME_CHEERS));
                    setShakeId(c.key);
                    setTimeout(() => setShakeId(''), 550);
                    encourage();
                  }
                }}>{c.t}</button>);
          })}
        </div>
        {won && <p className="msg">🎉 {sentence}</p>}
        {!won && wrong.length >= 2 && <p className="msg">💡 发光的词就是下一个，点它！</p>}
        </>);
      })()}

      {type === 'action' && actions[actionIdx] && (<>
        <p>听指令，做动作！做完点打卡 ✅（{actionIdx + 1}/{actions.length}）</p>
        <div className="action-scene">{unit.emoji}<small>{actions[actionIdx].zh}</small></div>
        <div className="dots">{actions.map((_, i) =>
          <span key={i} className={i < actionIdx || won ? 'dot on' : 'dot'} />)}</div>
        {!won && <button className="big" onClick={() => {
          sfx.correct();
          if (actionIdx + 1 >= actions.length) win();
          else setActionIdx(actionIdx + 1);
        }}>✅ 我做完啦</button>}
        {won && <p className="msg">🎉 动作都做对啦，太棒了！</p>}
      </>)}

      {type === 'feed' && (<>
        <div className={`feed-bunny ${won ? 'fed' : ''}`}>{won ? '🐰😋' : '🐰'}<small>{won ? (unit.id === 'food' ? 'Yummy! Thank you!' : 'Thank you!') : (unit.id === 'food' ? 'I am hungry!' : 'Help me find it!')}</small></div>
        <div className={`grid game-grid ${options.length === 4 ? 'four' : ''}`}>{options.map(o => optionCard(o))}</div>
      </>)}

      {type === 'count' && (<>
        <p>点一点，数一数有几个 {itemEmoji}</p>
        <div className="count-row">
          {Array.from({ length: count }, (_, i) => (
            <button key={i} className={`count-item ${counted.has(i) ? 'counted pop-in' : ''}`}
              onClick={() => {
                if (counted.has(i) || won) return;
                const n = counted.size + 1;
                setCounted(prev => new Set(prev).add(i));
                sfx.pop(); speak(NUM_WORDS[n], { rate: 0.85 });
              }}>
              {itemEmoji}{counted.has(i) && <small>{[...counted].indexOf(i) + 1}</small>}
            </button>))}
        </div>
        {counted.size >= count && !won && (<>
          <p>一共有几个？</p>
          <div className="row">
            {countChoices.map(n => (
              <button key={n} className="big count-choice" disabled={wrong.includes(`n${n}`)}
                onClick={() => n === count ? win() : miss(`n${n}`)}>{n}</button>))}
          </div>
        </>)}
        {won && <p className="msg">🎉 {count} — {NUM_WORDS[count]} {itemEn}!</p>}
      </>)}

      {type === 'memory' && (<>
        <p>翻一翻，找出一样的两个！🃏</p>
        <div className={`grid memory-grid ${cards.length > 4 ? 'memory-grid-3' : ''}`}>
          {cards.map(c => {
            const open = flipped.includes(c.key) || matched.has(c.w.id);
            return (
              <button key={c.key} className={`wordCard memory-card ${open ? 'open' : ''} ${matched.has(c.w.id) ? 'correct' : ''}`}
                disabled={open || won || flipped.length >= 2}
                onClick={() => {
                  sfx.pop(); speak(c.w.en, { rate: 0.8 });
                  const next = [...flipped, c.key];
                  setFlipped(next);
                  if (next.length === 2) {
                    const [a, b] = next.map(k => cards.find(x => x.key === k)!);
                    if (a.w.id === b.w.id) {
                      const m = new Set(matched).add(a.w.id);
                      setMatched(m); setFlipped([]);
                      bump(a.w.id, { listenCorrect: 1 });
                      if (m.size >= new Set(cards.map(x => x.w.id)).size) { setWon(true); onWin(wrong.length === 0); }
                    } else {
                      setWrong(w => [...w, `m${wrong.length}`]);
                      bump(a.w.id, { listenWrong: 1 });
                      setTimeout(() => setFlipped([]), 900);
                    }
                  }
                }}>
                <span>{open ? c.w.emoji : '⭐'}</span>
                {open && <b>{c.w.en}</b>}
              </button>);
          })}
        </div>
      </>)}

      {cheer && !won && <p className="msg">{cheer}</p>}
      {onlyTargetLeft && <p className="msg">💡 就剩一个啦，点它试试！</p>}
      {exhausted && (<>
        <p className="msg">没关系，我们再玩一次！🌈</p>
        <button className="big" onClick={onRetry}>↺ 再玩一次</button>
      </>)}
      {!won && !exhausted &&
        <button className="link" onClick={onRetry}>↺ 换一局再玩</button>}
      {won && <button className="big" onClick={onNext}>再玩一个 ▶</button>}
    </div>
  );
}

/** Spaced-review mini quiz: correct pushes review out, wrong = tomorrow. */
function ReviewQuiz({ reviews, mutate, celebrate, encourage, onDone }: {
  reviews: ReturnType<typeof dueReviews>; mutate: Mutate;
  celebrate: () => void; encourage: () => void; onDone: () => void;
}) {
  const [queue] = useState(() => reviews.map(r => r.id).filter(id => wordById(id)));
  const [idx, setIdx] = useState(0);
  const [wrong, setWrong] = useState<string[]>([]);
  const [answered, setAnswered] = useState(false);
  const target = idx < queue.length ? wordById(queue[idx]) : undefined;
  const options = useMemo(() => {
    if (!target) return [];
    const homeUnit = UNITS.find(u => u.words.some(w => w.id === target.id));
    return buildOptions(target, [homeUnit?.words ?? [], ALL_WORDS]);
  }, [target]);
  useEffect(() => { if (queue.length === 0) onDone(); }, [queue.length, onDone]);
  useEffect(() => {
    if (target) { const t = setTimeout(() => speak(`Find the ${target.en}!`, { rate: 0.8 }), 300);
      return () => clearTimeout(t); }
  }, [target]);

  if (queue.length === 0)
    return <div className="center"><p>🎉 今天没有到期的旧词，太棒啦！</p></div>;
  if (!target)
    return <div className="center"><p>🎉 复习小测完成，{queue.length} 个词都练过啦！</p></div>;
  return (
    <div className="center">
      <p>复习小测 🔁 第 {idx + 1}/{queue.length} 个，听一听找一找</p>
      <button className="big alt" onClick={() => speak(`Find the ${target.en}!`, { rate: 0.8 })}>🔊 再听一次</button>
      <div className="grid game-grid">
        {options.map(o => (
          <button key={o.id} className={`wordCard ${answered && o.id === target.id ? 'correct' : ''}`}
            disabled={wrong.includes(o.id) || answered}
            onClick={() => {
              const correct = o.id === target.id;
              if (wrong.length === 0) // score once: first attempt decides the review interval
                mutate(prev => reviewItem(prev, target.id, correct));
              if (correct) {
                setAnswered(true); celebrate();
                setTimeout(() => {
                  setAnswered(false); setWrong([]);
                  if (idx + 1 >= queue.length) onDone();
                  setIdx(idx + 1);
                }, 1400);
              } else {
                setWrong(w => [...w, o.id]); encourage();
              }
            }}>
            <span>{o.emoji}</span>
            {answered && o.id === target.id && <b>{o.en}</b>}
          </button>))}
      </div>
      {!answered && options.length > 0 && options.every(o => wrong.includes(o.id)) && (<>
        <p className="msg">没关系，再试一次！🌈</p>
        <button className="big" onClick={() => setWrong([])}>↺ 再玩一次</button>
      </>)}
      <p className="small">答对的词过几天再复习，答错的明天再见一面</p>
    </div>
  );
}

// ---------------------------------------------------------------- Phonics
function Phonics({ bump, mutate, data, onExit }: {
  bump: Bump; mutate: Mutate; data: ProgressData; onExit: () => void;
}) {
  const [groupIdx, setGroupIdx] = useState(0);
  const [burst, setBurst] = useState(0);
  const [bubble, setBubble] = useState('Listen! 👂');
  const group = PHONICS_GROUPS[groupIdx];
  const celebrate = useCallback(() => {
    setBubble(pick(PRAISE)); setBurst(b => b + 1); sfx.correct();
  }, []);
  useEffect(() => {
    preloadSpeech([
      ...group.sounds.map(x => `${x.sound}. ${x.word}.`),
      ...group.blends.map(b => b.split('').join(' ') + '. ' + b),
    ]);
  }, [group]);
  return (
    <section className="card">
      <Confetti burst={burst} />
      <button className="link" onClick={onExit}>← 回首页</button>
      <div className="lesson-head">
        <div className="mascot-wrap">
          <div className={`mascot big-mascot ${burst ? 'bounce' : ''}`} key={burst} aria-hidden>🐰</div>
          <div className="bubble">{bubble}</div>
        </div>
        <div>
          <h2>🔤 Phonics 声音游戏</h2>
          <p className="small">先玩声音，再学字母的<b>声音</b>（不是字母名）。一次只玩一组，4 岁不用写字。</p>
        </div>
      </div>

      <AwarenessQuiz bump={bump} mutate={mutate} celebrate={celebrate}
        encourage={() => { sfx.wrong(); setBubble('Try again! 💪'); }} />

      <div className="row tabs">
        {PHONICS_GROUPS.map((g, i) =>
          <button key={g.id} className={i === groupIdx ? 'tab on' : 'tab'}
            onClick={() => { sfx.click(); setGroupIdx(i); }}>{g.titleZh}</button>)}
      </div>
      <div className="grid">
        {group.sounds.map(s => (
          <button key={s.id} className="wordCard" onClick={() => {
            sfx.pop(); speak(`${s.sound}. ${s.word}.`, { rate: 0.75 }); bump(s.id, { heard: 1 });
          }}>
            <span>{s.emoji}</span><b>{s.letter} · {s.sound}</b>
            <small>{s.word} · {s.actionZh}</small>
          </button>))}
      </div>
      <p>简单拼读（听音拼一拼）：{group.blends.map(b =>
        <button key={b} className="chip" onClick={() => speak(b.split('').join(' ') + '. ' + b, { rate: 0.75 })}>{b}</button>)}</p>
      <p className="small">可选描红：在纸上描一描 {group.sounds.map(s => s.letter).join(' ')}，不要求写对。
        已听声音：{group.sounds.filter(s => data.items[s.id]?.heard).length}/{group.sounds.length}</p>
    </section>
  );
}

/** Phonological-awareness games as tap-the-answer quizzes with feedback. */
function AwarenessQuiz({ bump, mutate, celebrate, encourage }: {
  bump: Bump; mutate: Mutate; celebrate: () => void; encourage: () => void;
}) {
  const [gameIdx, setGameIdx] = useState(0);
  const [round, setRound] = useState(0);
  const game = AWARENESS_GAMES[gameIdx];
  const q = useMemo(() => {
    const pair = game.pairs[round % game.pairs.length];
    const others = shuffle(game.pairs.filter(p => p !== pair));
    // Options are deduped and always contain the answer exactly once.
    const opts = (answer: string, distractors: string[]) =>
      shuffle([answer, ...Array.from(new Set(distractors)).filter(d => d !== answer).slice(0, 2)]);
    if (game.id === 'aware.syllable') {
      const answer = pair[1];
      return { promptEn: pair[0], promptZh: `拍手数一数：${pair[0]} 有几个音节？`,
        options: opts(answer, others.map(p => p[1])),
        answer };
    }
    if (game.id === 'aware.rhyme') {
      return { promptEn: pair[0], promptZh: `哪个词和 ${pair[0]} 押韵（结尾听起来像）？`,
        options: opts(pair[1], others.map(p => p[0])), answer: pair[1] };
    }
    const sound = ({ s: 'sss', c: 'c', f: 'fff', a: 'a' } as Record<string, string>)[pair[0][0]] ?? pair[0][0];
    return { promptEn: sound, promptZh: `哪个词是 ${sound} 开头的？点选项听一听`,
      options: opts(pair[0], [pair[1], ...others.map(p => p[1])]), answer: pair[0] };
  }, [game, round]);
  const [wrong, setWrong] = useState<string[]>([]);
  const [won, setWon] = useState(false);
  useEffect(() => { setWrong([]); setWon(false); }, [gameIdx, round]);

  return (
    <div className="center awareness">
      <div className="row tabs">
        {AWARENESS_GAMES.map((g, i) =>
          <button key={g.id} className={i === gameIdx ? 'tab on' : 'tab'}
            onClick={() => { sfx.click(); setGameIdx(i); setRound(0); }}>{g.titleZh}</button>)}
      </div>
      <p>{q.promptZh}</p>
      <button className="big alt" onClick={() => speak(q.promptEn, { rate: 0.75 })}>🔊 {q.promptEn}</button>
      <div className="row">
        {q.options.map(o => (
          <button key={o} className={`big count-choice ${won && o === q.answer ? 'correct-btn' : ''}`}
            disabled={wrong.includes(o) || won}
            onClick={() => {
              speak(o, { rate: 0.75 });
              if (o === q.answer) {
                setWon(true); celebrate();
                bump(game.id, { listenCorrect: 1 });
                mutate(prev => markStudyToday({ ...prev,
                  gameStats: { played: prev.gameStats.played + 1,
                    firstTryCorrect: prev.gameStats.firstTryCorrect + (wrong.length === 0 ? 1 : 0) },
                  updatedAt: Date.now() }));
              } else {
                setWrong(w => [...w, o]); bump(game.id, { listenWrong: 1 }); encourage();
              }
            }}>{o}</button>))}
      </div>
      {!won && q.options.length > 0 && q.options.every(o => wrong.includes(o)) && (<>
        <p className="msg">没关系，再试一次！🌈</p>
        <button className="big" onClick={() => setWrong([])}>↺ 再玩一次</button>
      </>)}
      {won && <button className="big" onClick={() => setRound(r => r + 1)}>下一题 ▶</button>}
    </div>
  );
}
