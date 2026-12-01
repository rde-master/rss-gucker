import { and, eq } from 'drizzle-orm';
import type { CreatedToken, TokenInfo, TokenKind, TokenOverview } from '@rss-gucker/shared';
import type { Db } from '../db/client.js';
import { tokens, users } from '../db/schema.js';
import { randomToken, sha256 } from '../lib/crypto.js';

const PREFIX: Record<TokenKind, string> = { api: 'rssg_api_', widget: 'rssg_wid_' };
/** lastUsedAt höchstens einmal pro Minute schreiben. */
const TOUCH_MS = 60_000;

function toInfo(row: typeof tokens.$inferSelect): TokenInfo {
  return {
    kind: row.kind,
    prefix: row.prefix,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}

export function tokenOverview(db: Db, userId: number): TokenOverview {
  const rows = db.select().from(tokens).where(eq(tokens.userId, userId)).all();
  const find = (kind: TokenKind) => rows.find((r) => r.kind === kind);
  const api = find('api');
  const widget = find('widget');
  return { api: api ? toInfo(api) : null, widget: widget ? toInfo(widget) : null };
}

/** Erzeugt ein neues Token und ersetzt ein vorhandenes derselben Art. */
export function createToken(db: Db, userId: number, kind: TokenKind): CreatedToken {
  const token = `${PREFIX[kind]}${randomToken()}`;
  const row = db.transaction((tx) => {
    tx.delete(tokens)
      .where(and(eq(tokens.userId, userId), eq(tokens.kind, kind)))
      .run();
    return tx
      .insert(tokens)
      .values({
        userId,
        kind,
        tokenHash: sha256(token),
        prefix: token.slice(0, PREFIX[kind].length + 4),
      })
      .returning()
      .get();
  });
  return { token, info: toInfo(row) };
}

export function revokeToken(db: Db, userId: number, kind: TokenKind): boolean {
  return (
    db
      .delete(tokens)
      .where(and(eq(tokens.userId, userId), eq(tokens.kind, kind)))
      .run().changes > 0
  );
}

/** Prüft ein Token; liefert den Nutzer (nicht gesperrt) oder null. */
export function resolveToken(
  db: Db,
  token: string,
  kind: TokenKind,
  now = new Date(),
): { userId: number } | null {
  if (!token.startsWith(PREFIX[kind])) return null;
  const row = db
    .select({
      id: tokens.id,
      userId: tokens.userId,
      lastUsedAt: tokens.lastUsedAt,
      disabled: users.disabled,
    })
    .from(tokens)
    .innerJoin(users, eq(users.id, tokens.userId))
    .where(and(eq(tokens.tokenHash, sha256(token)), eq(tokens.kind, kind)))
    .get();
  if (!row || row.disabled) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > TOUCH_MS) {
    db.update(tokens).set({ lastUsedAt: now }).where(eq(tokens.id, row.id)).run();
  }
  return { userId: row.userId };
}

/** Liest „Authorization: Bearer …“. */
export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return match?.[1] ?? null;
}
