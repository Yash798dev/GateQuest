/**
 * The only code that talks to the Gemini API. A public YouTube link can be given as input, so the model
 * examines the lecture itself instead of guessing from its title.
 */
const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const RETRIES = 3;
const TIMEOUT_MS = 5 * 60_000; // watching a long lecture takes minutes

export class GeminiError extends Error {
  constructor(message: string, public kind: 'QUOTA' | 'UNREACHABLE' | 'REJECTED' | 'SETUP') {
    super(message);
  }
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) =>
  Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

let fetcher: FetchLike = (url, init) => fetch(url, init);
let sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
export function setGeminiTransportForTests(next: FetchLike | null, nextSleep?: (ms: number) => Promise<void>) {
  fetcher = next ?? ((url, init) => fetch(url, init));
  sleep = nextSleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
}

export const geminiKey = () => process.env.GEMINI_API_KEY?.trim() || '';
export const judgeModel = () => process.env.GEMINI_JUDGE_MODEL?.trim() || 'gemini-3.8-flash';
export const taggerModel = () => process.env.GEMINI_TAG_MODEL?.trim() || 'gemini-3.5-flash-lite';

/** Asks for JSON matching `schema`. With `videoId`, the model is given that YouTube video. */
export async function generateJson<T>(model: string, prompt: string, schema: object, videoId?: string): Promise<T> {
  const key = geminiKey();
  if (!key) throw new GeminiError('GEMINI_API_KEY is not set on the server.', 'SETUP');
  const parts: object[] = videoId ? [{ file_data: { file_uri: `https://www.youtube.com/watch?v=${videoId}` } }] : [];
  parts.push({ text: prompt }); // the docs ask for the text after the video
  const body = JSON.stringify({
    contents: [{ parts }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: schema,
      temperature: 0,
      ...(videoId ? { mediaResolution: 'MEDIA_RESOLUTION_LOW' } : {})
    }
  });

  for (let attempt = 1; ; attempt++) {
    let status = 0;
    let detail = '';
    let timedOut = false;
    try {
      const response = await fetcher(`${API}/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (response.ok) {
        const data = await response.json();
        const text = (data?.candidates?.[0]?.content?.parts ?? [])
          .filter((p: any) => !p.thought && typeof p.text === 'string')
          .map((p: any) => p.text)
          .join('');
        try {
          return JSON.parse(text) as T;
        } catch {
          throw new GeminiError(`Gemini gave no usable answer (${data?.candidates?.[0]?.finishReason ?? 'empty'}).`, 'REJECTED');
        }
      }
      status = response.status;
      detail = String((await response.json().catch(() => null))?.error?.message ?? '').slice(0, 200);
    } catch (error) {
      if (error instanceof GeminiError) throw error;
      status = 0;
      const { name, cause, message } = error as Error & { cause?: { code?: string } };
      timedOut = name === 'TimeoutError' || cause?.code === 'UND_ERR_HEADERS_TIMEOUT';
      detail = timedOut ? `no answer from ${model} within ${TIMEOUT_MS / 60_000} minutes` : `network error: ${cause?.code ?? message}`;
    }
    if (status === 429 || status === 402) throw new GeminiError("Gemini's limit is reached for now.", 'QUOTA');
    // A bad key or model name affects every request, so it must not be blamed on the video being checked.
    if (status === 401 || status === 403 || status === 404 || /api key/i.test(detail)) {
      throw new GeminiError(`Gemini refused the key or model (${status}). ${detail}`, 'SETUP');
    }
    if (status && status < 500) throw new GeminiError(`Gemini refused the request (${status}). ${detail}`, 'REJECTED');
    // A request that already waited the full time is not repeated straight away.
    if (timedOut || attempt >= RETRIES) {
      throw new GeminiError(`Gemini could not be reached (${status ? `HTTP ${status} from ${model}: ` : ''}${detail || 'no detail'}).`, 'UNREACHABLE');
    }
    await sleep(2000 * 2 ** (attempt - 1));
  }
}
