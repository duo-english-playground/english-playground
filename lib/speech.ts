// Pronunciation via Web Speech API (en-US, slow). Graceful fallback:
// if no English voice / no speechSynthesis, returns false so UI can prompt
// the parent to read aloud.
export function speak(text: string, rate = 0.72): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = rate; u.pitch = 1.1;
    const voices = window.speechSynthesis.getVoices();
    const en = voices.find(v => v.lang?.toLowerCase().startsWith('en-us'))
      ?? voices.find(v => v.lang?.toLowerCase().startsWith('en'));
    if (en) u.voice = en;
    window.speechSynthesis.speak(u);
    return true;
  } catch { return false; }
}
export const speakTwice = (text: string): boolean => { const ok = speak(text); setTimeout(() => speak(text), 1400); return ok; };
