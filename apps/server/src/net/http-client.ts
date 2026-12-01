import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { isIP } from 'node:net';
import { Agent, fetch, type Response } from 'undici';
import { BlockedAddressError, publicOnlyPolicy, type AddressPolicy } from './address-policy.js';

export interface HttpClientOptions {
  /** Prüft jede Ziel-IP; Standard: nur öffentliche Adressen. */
  policy?: AddressPolicy;
  timeoutMs: number;
  maxBytes: number;
  userAgent: string;
  maxRedirects?: number;
  /** Namensauflösung; austauschbar für Tests. Standard: DNS des Systems. */
  resolve?: Resolver;
}

export type Resolver = (hostname: string) => Promise<LookupAddress[]>;

const systemResolver: Resolver = (hostname) =>
  new Promise((resolve, reject) => {
    dnsLookup(hostname, { all: true }, (err, addresses) =>
      err ? reject(err) : resolve(addresses),
    );
  });

export interface GetOptions {
  headers?: Record<string, string>;
  /** Überschreibt die Größenbegrenzung für diesen Abruf. */
  maxBytes?: number;
  timeoutMs?: number;
}

export interface HttpResult {
  status: number;
  /** Endgültige Adresse nach Weiterleitungen. */
  url: string;
  headers: { get(name: string): string | null };
  body: Uint8Array;
}

export class HttpError extends Error {
  constructor(
    message: string,
    public readonly code:
      'invalid_url' | 'blocked' | 'timeout' | 'too_large' | 'too_many_redirects' | 'network',
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

function makeLookup(policy: AddressPolicy, resolve: Resolver) {
  return (hostname: string, options: { all?: boolean }, callback: LookupCallback): void => {
    resolve(hostname).then(
      (addresses) => {
        // Streng: Liefert der Name auch nur eine verbotene Adresse, wird abgelehnt.
        if (addresses.length === 0 || addresses.some((a) => !policy(a.address))) {
          return callback(new BlockedAddressError(hostname) as NodeJS.ErrnoException, []);
        }
        if (options.all) return callback(null, addresses);
        const first = addresses[0]!;
        return callback(null, first.address, first.family);
      },
      (err: NodeJS.ErrnoException) => callback(err, []),
    );
  };
}

function checkUrl(raw: string, policy: AddressPolicy): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(`Ungültige Adresse: ${raw}`, 'invalid_url');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new HttpError('Nur http- und https-Adressen sind erlaubt', 'invalid_url');
  }
  if (url.username || url.password) {
    throw new HttpError('Adressen mit Zugangsdaten sind nicht erlaubt', 'invalid_url');
  }
  // IP-Literale umgehen die DNS-Auflösung und werden deshalb hier geprüft.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !policy(host)) {
    throw new HttpError(new BlockedAddressError(host).message, 'blocked');
  }
  if (host === 'localhost' || host.endsWith('.localhost')) {
    throw new HttpError(new BlockedAddressError(host).message, 'blocked');
  }
  return url;
}

function findCause(error: unknown, depth = 0): unknown {
  if (depth > 5 || !(error instanceof Error)) return undefined;
  if (error instanceof BlockedAddressError || error instanceof HttpError) return error;
  return findCause((error as Error & { cause?: unknown }).cause, depth + 1);
}

async function readLimited(res: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new HttpError(`Antwort zu groß (über ${maxBytes} Bytes)`, 'too_large');
  }
  if (!res.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      await res.body.cancel().catch(() => undefined);
      throw new HttpError(`Antwort zu groß (über ${maxBytes} Bytes)`, 'too_large');
    }
    chunks.push(chunk);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Zentraler HTTP-Client für alle ausgehenden Abrufe (Feeds, Feed-Suche, später
 * Volltext und Bilder). Jede Verbindung – auch nach Weiterleitungen – wird gegen
 * die Adressrichtlinie geprüft; Zeitlimit und Größenbegrenzung gelten immer.
 */
export class HttpClient {
  private readonly agent: Agent;
  private readonly policy: AddressPolicy;
  private readonly options: HttpClientOptions;

  constructor(options: HttpClientOptions) {
    this.options = options;
    this.policy = options.policy ?? publicOnlyPolicy;
    this.agent = new Agent({
      connect: {
        lookup: makeLookup(this.policy, options.resolve ?? systemResolver),
        timeout: options.timeoutMs,
      },
      headersTimeout: options.timeoutMs,
      bodyTimeout: options.timeoutMs,
      maxRedirections: 0,
    } as ConstructorParameters<typeof Agent>[0]);
  }

  /**
   * POST mit Formular- oder JSON-Inhalt (z. B. Pushover). Gleiche Adressprüfung,
   * Zeit- und Größenbegrenzung wie GET; Weiterleitungen werden nicht verfolgt.
   */
  async post(
    rawUrl: string,
    body: URLSearchParams | Record<string, unknown>,
    opts: GetOptions = {},
  ): Promise<HttpResult> {
    const maxBytes = opts.maxBytes ?? this.options.maxBytes;
    const signal = AbortSignal.timeout(opts.timeoutMs ?? this.options.timeoutMs);
    const url = checkUrl(rawUrl, this.policy);
    const isForm = body instanceof URLSearchParams;
    try {
      const res = await fetch(url, {
        method: 'POST',
        redirect: 'manual',
        dispatcher: this.agent,
        signal,
        headers: {
          'user-agent': this.options.userAgent,
          accept: 'application/json',
          'content-type': isForm ? 'application/x-www-form-urlencoded' : 'application/json',
          ...opts.headers,
        },
        body: isForm ? body.toString() : JSON.stringify(body),
      });
      const data = await readLimited(res, maxBytes);
      return { status: res.status, url: url.toString(), headers: res.headers, body: data };
    } catch (error) {
      throw this.translate(error, signal);
    }
  }

  async get(rawUrl: string, opts: GetOptions = {}): Promise<HttpResult> {
    const maxBytes = opts.maxBytes ?? this.options.maxBytes;
    const timeoutMs = opts.timeoutMs ?? this.options.timeoutMs;
    const maxRedirects = this.options.maxRedirects ?? 5;
    const signal = AbortSignal.timeout(timeoutMs);
    let url = checkUrl(rawUrl, this.policy);

    for (let hop = 0; ; hop++) {
      let res: Response;
      try {
        res = await fetch(url, {
          method: 'GET',
          redirect: 'manual',
          dispatcher: this.agent,
          signal,
          headers: {
            'user-agent': this.options.userAgent,
            accept: '*/*',
            ...opts.headers,
          },
        });
      } catch (error) {
        throw this.translate(error, signal);
      }

      if (res.status >= 300 && res.status < 400 && res.headers.has('location')) {
        await res.body?.cancel().catch(() => undefined);
        if (hop >= maxRedirects) {
          throw new HttpError('Zu viele Weiterleitungen', 'too_many_redirects');
        }
        url = checkUrl(new URL(res.headers.get('location')!, url).toString(), this.policy);
        continue;
      }

      try {
        const body = await readLimited(res, maxBytes);
        return { status: res.status, url: url.toString(), headers: res.headers, body };
      } catch (error) {
        throw this.translate(error, signal);
      }
    }
  }

  private translate(error: unknown, signal: AbortSignal): HttpError {
    const cause = findCause(error);
    if (cause instanceof HttpError) return cause;
    if (cause instanceof BlockedAddressError) return new HttpError(cause.message, 'blocked');
    if (signal.aborted) return new HttpError('Zeitüberschreitung beim Abruf', 'timeout');
    const inner = (error as { cause?: { code?: string; message?: string } }).cause;
    if (inner?.code === 'UND_ERR_HEADERS_TIMEOUT' || inner?.code === 'UND_ERR_BODY_TIMEOUT') {
      return new HttpError('Zeitüberschreitung beim Abruf', 'timeout');
    }
    if (inner?.code === 'ENOTFOUND') return new HttpError('Adresse nicht gefunden', 'network');
    if (inner?.code === 'ECONNREFUSED') return new HttpError('Verbindung abgelehnt', 'network');
    const message = inner?.message ?? (error instanceof Error ? error.message : String(error));
    return new HttpError(`Netzwerkfehler: ${message}`, 'network');
  }

  async close(): Promise<void> {
    await this.agent.close();
  }
}
