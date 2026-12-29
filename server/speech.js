// Voice notes to text. Works with any service that offers the common
// "audio/transcriptions" upload (multipart file + model, answering { text }).
import { AppError } from './engine.js';

export const speechReady = () => !!(process.env.SPEECH_URL && process.env.SPEECH_MODEL);
const EXT = { 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/amr': 'amr' };

export async function transcribe(data, mime) {
  if (!speechReady()) throw new AppError(503, 'Voice notes are not connected yet. Type the report, or use the microphone on your phone keyboard.');
  const ext = EXT[mime]; if (!ext) throw new AppError(400, 'This audio format is not supported');
  const form = new FormData(); form.append('file', new Blob([data], { type: mime }), `note.${ext}`); form.append('model', process.env.SPEECH_MODEL);
  let text;
  try {
    const res = await fetch(process.env.SPEECH_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000), headers: process.env.SPEECH_API_KEY ? { Authorization: `Bearer ${process.env.SPEECH_API_KEY}` } : {} });
    if (!res.ok) throw new Error(`status ${res.status}`);
    text = String((await res.json()).text || '').trim();
  } catch (e) { console.error('Speech to text failed:', e.message); throw new AppError(503, 'The voice note could not be read just now. Try again, or type it.'); }
  if (!text) throw new AppError(422, 'No words were heard in that recording. Try again closer to the microphone.');
  return text.slice(0, 8000);
}
