'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UNITS, PHONICS_GROUPS, AWARENESS_GAMES, ALL_WORDS, wordById, type Unit } from '@/lib/curriculum';
import {
  touchItem, dueReviews, mergeProgress, fetchProgress, saveProgressToCloud,
  getStoredSyncCode, storeSyncCode, makeSyncCode, emptyProgress,
  SyncError, type ProgressData,
} from '@/lib/storage';
import { speak, speakTwice } from '@/lib/speech';

type View = 'home' | 'lesson' | 'phonics' | 'parent';
const STEPS = ['热身 Chant', '听词点图', '跟读', '动作指令', '听音游戏', '句型对话', '复习旧词', '得星啦'] as const;
const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);

export default function Page() {
  const [data, setData] = useState<ProgressData>(emptyProgress());
  const [view, setView] = useState<View>('home');
  const [unit, setUnit] = useState<Unit>(UNITS[0]);
  const [step, setStep] = useState(0);
  const [msg, setMsg] = useState('');
  const [syncMsg, setSyncMsg] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [syncCode, setSyncCode] = useState('');
  const [saveState, setSaveState] = useState<'loading' | 'saved' | 'saving' | 'error'>('loading');
  const [saveError, setSaveError] = useState('');
  const [isNewCode, setIsNewCode] = useState(false);
  const [startedAt] = useState(Date.now());
  const loadedRef = useRef(false);
  const lastSavedRef = useRef('');

  // Progress lives in Supabase; the browser only remembers the sync code.
  const loadFromCloud = useCallback(async (code: string, local?: ProgressData) => {
    setSaveState('loading'); setSaveError('');
    try {
      const remote = await fetchProgress(code);
      const merged = remote
        ? (local ? mergeProgress(remote, local) : remote)
        : (local ?? emptyProgress());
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
    loadFromCloud(code);
  }, [loadFromCloud]);

  // Debounced cloud save; failures stay visible, never pretend-saved.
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

  const update = useCallback((next: ProgressData) => setData(next), []);
  const bump = useCallback((id: string, patch: Parameters<typeof touchItem>[2]) =>
    setData(prev => touchItem(prev, id, patch)), []);

  const reviews = useMemo(() => dueReviews(data), [data]);
  const mastered = ALL_WORDS.filter(w => data.items[w.id]?.state === 'mastered');
  const learning = ALL_WORDS.filter(w => ['learning', 'familiar'].includes(data.items[w.id]?.state ?? ''));
  const nextUnit = UNITS.find(u => !data.lessonsDone[u.id]) ?? UNITS[0];
  const minutes = Math.floor((Date.now() - startedAt) / 60000);

  const startLesson = (u: Unit) => { setUnit(u); setStep(0); setView('lesson'); };

  return (
    <main>
      <header>
        <div className="mascot" aria-hidden>🐰</div>
        <div>
          <h1>英语启蒙乐园</h1>
          <p>每天 10–15 分钟 · 听说优先 · ⭐ {data.stars}</p>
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
            <h2>今日小课：{nextUnit.emoji} {nextUnit.titleZh}</h2>
            <p>{nextUnit.goalZh}</p>
            <p className="frame">句型：{nextUnit.frame}</p>
            <button className="big" onClick={() => startLesson(nextUnit)}>▶ 开始上课</button>
            {reviews.length > 0 && <p>🔁 今天有 {reviews.length} 个旧词到复习时间啦，上课最后一步会复习。</p>}
          </div>
          <h2>学习路径 Level 0</h2>
          <div className="grid">
            {UNITS.map((u, i) => {
              const done = u.words.filter(w => ['familiar', 'mastered'].includes(data.items[w.id]?.state ?? '')).length;
              return (
                <button key={u.id} className="unit" style={{ background: u.color }} onClick={() => startLesson(u)}>
                  <span className="unitEmoji">{u.emoji}</span>
                  <b>{i + 1}. {u.titleZh}</b><small>{u.titleEn}</small>
                  <small>{data.lessonsDone[u.id] ? '✅ 上过啦' : '还没上'} · 熟悉 {done}/{u.words.length}</small>
                </button>);
            })}
          </div>
          <div className="row">
            <button className="big alt" onClick={() => setView('phonics')}>🔤 Phonics 声音游戏</button>
            <button className="big alt" onClick={() => setView('parent')}>👨‍👩‍👧 家长角</button>
          </div>
        </section>
      )}

      {view === 'lesson' && (
        <Lesson unit={unit} step={step} setStep={setStep} data={data} bump={bump}
          reviews={reviews} msg={msg} setMsg={setMsg}
          onDone={() => {
            update({ ...data, stars: data.stars + 3,
              lessonsDone: { ...data.lessonsDone, [unit.id]: Date.now() }, updatedAt: Date.now() });
            setView('home');
          }}
          onExit={() => setView('home')} />
      )}

      {view === 'phonics' && <Phonics bump={bump} data={data} onExit={() => setView('home')} />}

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
          <p>星星 {data.stars} · 上过 {Object.keys(data.lessonsDone).length}/{UNITS.length} 单元 ·
            听音游戏 {data.gameStats.played} 次，一次找对 {data.gameStats.firstTryCorrect} 次 ·
            待复习 {reviews.length} 个词。</p>
          <h3>线下陪练话术（中英对照）</h3>
          <ul>
            <li>指着东西问：<b>What&apos;s this?</b>（这是什么？）孩子答 It&apos;s a cat.</li>
            <li>吃饭时：<b>Do you like rice?</b>（你喜欢米饭吗？）</li>
            <li>玩动作：<b>Touch your nose! Jump! Stop!</b>（摸鼻子！跳！停！）</li>
            <li>找颜色：<b>I see red. Can you see red?</b>（我看见红色，你能看见吗？）</li>
            <li>鼓励：<b>Great job! Try again!</b>（太棒了！再试一次！）</li>
          </ul>
          <h3>多设备同步（家庭同步码）</h3>
          <p>进度保存在云端数据库（Supabase），多台设备输入同一个家庭同步码即可，
            不用注册账号。同步码请家长保存好，不要公开发布。</p>
          <p>你的同步码：<b>{syncCode || '…'}</b>{' '}
            <button onClick={async () => {
              try { await navigator.clipboard.writeText(syncCode); setSyncMsg('✅ 同步码已复制'); }
              catch { setSyncMsg('复制失败，请手动记下同步码'); }
            }}>复制同步码</button></p>
          <p className="small">保存状态：{saveState === 'saved' ? '✅ 已保存到云端'
            : saveState === 'saving' ? '☁️ 正在保存…'
            : saveState === 'loading' ? '☁️ 正在读取…' : `⚠️ 未保存：${saveError}`}</p>
          <div className="row">
            <input value={codeInput} onChange={e => setCodeInput(e.target.value.toUpperCase())}
              placeholder="输入另一台设备的同步码" aria-label="同步码" />
            <button onClick={async () => {
              const code = codeInput.trim().toUpperCase();
              if (!code) { setSyncMsg('先输入同步码'); return; }
              setSyncMsg('☁️ 正在切换并合并进度…');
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
        </section>
      )}
      <footer>听说优先 · 理解先于开口 · 不考试、不刷题，玩中学 🌈</footer>
    </main>
  );
}

function Lesson({ unit, step, setStep, data, bump, reviews, msg, setMsg, onDone, onExit }: {
  unit: Unit; step: number; setStep: (n: number) => void; data: ProgressData;
  bump: (id: string, p: Parameters<typeof touchItem>[2]) => void;
  reviews: ReturnType<typeof dueReviews>; msg: string; setMsg: (s: string) => void;
  onDone: () => void; onExit: () => void;
}) {
  const [wordIdx, setWordIdx] = useState(0);
  const [game, setGame] = useState<{ target: typeof unit.words[0]; options: typeof unit.words; wrong: string[]; tries: number } | null>(null);
  const [recUrl, setRecUrl] = useState('');
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const word = unit.words[wordIdx % unit.words.length];

  const newGame = useCallback(() => {
    const target = unit.words[Math.floor(Math.random() * unit.words.length)];
    const options = shuffle([target, ...shuffle(unit.words.filter(w => w.id !== target.id)).slice(0, 2)]);
    setGame({ target, options, wrong: [], tries: 0 });
    setTimeout(() => speak(`Find the ${target.en}!`), 300);
  }, [unit]);
  useEffect(() => { if (step === 4) newGame(); }, [step, newGame]);

  const record = async () => {
    try {
      if (recRef.current?.state === 'recording') { recRef.current.stop(); return; }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream); chunks.current = [];
      rec.ondataavailable = e => chunks.current.push(e.data);
      rec.onstop = () => {
        setRecUrl(URL.createObjectURL(new Blob(chunks.current, { type: 'audio/webm' })));
        stream.getTracks().forEach(t => t.stop());
        bump(word.id, { repeated: 1 });
      };
      recRef.current = rec; rec.start(); setMsg('🎙️ 正在录音，再点一次停止（只在本机回放，不上传）');
    } catch { setMsg('没有麦克风权限也没关系，大声跟读就可以啦'); bump(word.id, { repeated: 1 }); }
  };

  return (
    <section className="card">
      <button className="link" onClick={onExit}>← 回首页</button>
      <h2>{unit.emoji} {unit.titleZh} · {unit.titleEn}</h2>
      <div className="steps">{STEPS.map((s, i) =>
        <span key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>{s}</span>)}</div>

      {step === 0 && (<div className="center">
        <p>先听热身 Chant，跟着拍手！</p>
        {unit.chant.map(l => <p key={l} className="chant">{l}</p>)}
        <button className="big" onClick={() => unit.chant.forEach((l, i) => setTimeout(() => speak(l, 0.85), i * 2200))}>🔊 听 Chant</button>
        <p className="small">小故事：{unit.storyZh}</p>
        <button className="big alt" onClick={() => unit.story.forEach((l, i) => setTimeout(() => speak(l), i * 2400))}>📖 听小故事</button>
      </div>)}

      {step === 1 && (<div className="center">
        <p>点图片听单词，再点一遍跟读</p>
        <button className="wordCard" onClick={() => { if (!speakTwice(word.en)) setMsg('这个浏览器没有英文语音，请家长读给孩子听'); bump(word.id, { heard: 1 }); }}>
          <span>{word.emoji}</span><b>{word.en}</b><small>{word.zh}{word.action ? ` · ${word.action}` : ''}</small>
        </button>
        <div className="row">
          <button onClick={() => setWordIdx(i => (i + unit.words.length - 1) % unit.words.length)}>⬅ 上一个</button>
          <span>{(wordIdx % unit.words.length) + 1}/{unit.words.length}</span>
          <button onClick={() => setWordIdx(i => i + 1)}>下一个 ➡</button>
        </div>
        <div className="grid small-grid">{unit.words.map(w =>
          <button key={w.id} onClick={() => { speak(w.en); bump(w.id, { heard: 1 }); }}>{w.emoji} {w.en}</button>)}</div>
      </div>)}

      {step === 2 && (<div className="center">
        <p>听一听，大声跟读：</p>
        <div className="wordCard static"><span>{word.emoji}</span><b>{word.en}</b><small>{word.zh}</small></div>
        <div className="row">
          <button className="big" onClick={() => speak(word.en)}>🔊 听</button>
          <button className="big alt" onClick={record}>🎙️ 录我的声音</button>
          <button onClick={() => setWordIdx(i => i + 1)}>换一个词</button>
        </div>
        {recUrl && <audio controls src={recUrl} />}
        <button onClick={() => bump(word.id, { repeated: 1 })}>✅ 我跟读啦</button>
      </div>)}

      {step === 3 && (<div className="center">
        <p>听指令，做动作！（TPR）</p>
        {unit.tpr.map(t => (
          <button key={t.en} className="tpr" onClick={() => speak(t.en)}>🔊 {t.en}<small>{t.zh}</small></button>))}
      </div>)}

      {step === 4 && game && (<div className="center">
        <p>听一听，找一找！</p>
        <button className="big" onClick={() => speak(`Find the ${game.target.en}!`)}>🔊 再听一次</button>
        <div className="grid">
          {game.options.map(o => (
            <button key={o.id} className="wordCard" disabled={game.wrong.includes(o.id)}
              onClick={() => {
                if (o.id === game.target.id) {
                  bump(o.id, { listenCorrect: 1 }); setMsg('🎉 找到啦！Great job!');
                  setTimeout(newGame, 1600);
                } else {
                  bump(game.target.id, { listenWrong: 1 });
                  setGame({ ...game, wrong: [...game.wrong, o.id], tries: game.tries + 1 });
                  setMsg('再听听，Try again!');
                }
              }}>
              <span>{o.emoji}</span><b>{o.en}</b>
            </button>))}
        </div>
      </div>)}

      {step === 5 && (<div className="center">
        <p>句型小对话，家长问、孩子答（也可以点 🔊 跟读）</p>
        <p className="frame big-frame">{unit.frame.replace('___', word.en)}</p>
        <button className="wordCard" onClick={() => { speak(unit.frame.replace('___', word.en)); bump(word.id, { heard: 1 }); }}>
          <span>{word.emoji}</span><b>{word.en}</b><small>{word.zh}</small>
        </button>
        <div className="row">
          <button onClick={() => setWordIdx(i => i + 1)}>换一个词造句</button>
          <button onClick={() => bump(word.id, { repeated: 1 })}>✅ 我说出来啦</button>
        </div>
      </div>)}

      {step === 6 && (<div className="center">
        <p>复习旧词（间隔重复：1 天 / 3 天 / 7 天）</p>
        {reviews.length === 0
          ? <p>今天没有到期的旧词，太棒啦！也可以点下面任意词再听一遍。</p>
          : reviews.map(r => { const w = wordById(r.id); return w ? (
            <button key={r.id} className="tpr" onClick={() => { speak(w.en); bump(w.id, { heard: 1 }); }}>
              {w.emoji} {w.en}<small>{w.zh} · {r.state}</small></button>) : null; })}
      </div>)}

      {step === 7 && (<div className="center">
        <p className="stars">⭐⭐⭐</p>
        <h3>今天学了：{unit.titleZh}</h3>
        <p>{unit.words.map(w => w.en).join(' · ')}</p>
        <p>句型：{unit.frame}</p>
        <p>🏠 回家这样练：{unit.parentTipZh}</p>
        <button className="big" onClick={onDone}>领星星，回首页</button>
      </div>)}

      {msg && <p className="msg">{msg}</p>}
      <div className="row nav">
        <button disabled={step === 0} onClick={() => { setStep(step - 1); setMsg(''); }}>⬅ 上一步</button>
        <button disabled={step === STEPS.length - 1} onClick={() => { setStep(step + 1); setMsg(''); }}>下一步 ➡</button>
      </div>
      <p className="small">本单元熟悉进度：{unit.words.filter(w => ['familiar', 'mastered'].includes(data.items[w.id]?.state ?? '')).length}/{unit.words.length}</p>
    </section>
  );
}

function Phonics({ bump, data, onExit }: {
  bump: (id: string, p: Parameters<typeof touchItem>[2]) => void;
  data: ProgressData; onExit: () => void;
}) {
  return (
    <section className="card">
      <button className="link" onClick={onExit}>← 回首页</button>
      <h2>🔤 Phonics 声音游戏</h2>
      <p>先玩声音：押韵、首音、拍音节；再学字母的<b>声音</b>（不是字母名）。4 岁不用写字，描红是可选游戏。</p>
      {AWARENESS_GAMES.map(g => (
        <div key={g.id}><h3>{g.titleZh}</h3><p>{g.descZh}</p>
          <div className="row wrap">{g.pairs.flat().map((x, i) =>
            <button key={i} onClick={() => speak(x)}>{x}</button>)}</div></div>
      ))}
      {PHONICS_GROUPS.map(g => (
        <div key={g.id}>
          <h3>{g.titleZh}</h3>
          <div className="grid">
            {g.sounds.map(s => (
              <button key={s.id} className="wordCard" onClick={() => {
                speak(`${s.sound}. ${s.word}.`); bump(s.id, { heard: 1 });
              }}>
                <span>{s.emoji}</span><b>{s.letter} · {s.sound}</b>
                <small>{s.word} · {s.actionZh} · {data.items[s.id]?.state ?? 'new'}</small>
              </button>))}
          </div>
          <p>简单拼读（听音拼一拼）：{g.blends.map(b =>
            <button key={b} className="chip" onClick={() => speak(b.split('').join(' ') + '. ' + b)}>{b}</button>)}</p>
          <p className="small">可选描红：在纸上描一描 {g.sounds.map(s => s.letter).join(' ')}，不要求写对。</p>
        </div>
      ))}
    </section>
  );
}
