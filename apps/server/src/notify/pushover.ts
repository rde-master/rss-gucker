import type { HttpClient } from '../net/http-client.js';

export const PUSHOVER_API = 'https://api.pushover.net/1';

export interface PushoverMessage {
  title: string;
  message: string;
  url?: string;
  urlTitle?: string;
}

export class PushoverError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PushoverError';
  }
}

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** Versand über die Pushover-API (über den abgesicherten HTTP-Client). */
export class PushoverClient {
  constructor(
    private readonly http: HttpClient,
    private readonly baseUrl = PUSHOVER_API,
  ) {}

  async send(
    credentials: { appToken: string; userKey: string },
    msg: PushoverMessage,
  ): Promise<void> {
    const form = new URLSearchParams({
      token: credentials.appToken,
      user: credentials.userKey,
      title: clip(msg.title, 250),
      message: clip(msg.message, 1024),
    });
    if (msg.url) {
      form.set('url', clip(msg.url, 512));
      if (msg.urlTitle) form.set('url_title', clip(msg.urlTitle, 100));
    }
    let res;
    try {
      res = await this.http.post(`${this.baseUrl}/messages.json`, form, { timeoutMs: 15_000 });
    } catch (error) {
      throw new PushoverError(
        `Pushover nicht erreichbar: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    let body: { status?: number; errors?: string[] } = {};
    try {
      body = JSON.parse(new TextDecoder().decode(res.body)) as typeof body;
    } catch {
      /* keine JSON-Antwort */
    }
    if (res.status !== 200 || body.status !== 1) {
      const detail = body.errors?.join('; ') ?? `Status ${res.status}`;
      throw new PushoverError(`Pushover lehnt ab: ${detail}`);
    }
  }
}
