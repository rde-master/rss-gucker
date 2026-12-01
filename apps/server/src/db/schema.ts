import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/** Systemweite Schlüssel-Wert-Daten, z. B. Zeitpunkt der Einrichtung. */
export const systemMeta = sqliteTable('system_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
});

export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ['admin', 'user'] })
      .notNull()
      .default('user'),
    disabled: integer('disabled', { mode: 'boolean' }).notNull().default(false),
    failedLogins: integer('failed_logins').notNull().default(0),
    lockedUntil: integer('locked_until', { mode: 'timestamp_ms' }),
    lastLoginAt: integer('last_login_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('users_username_unique').on(sql`lower(${t.username})`)],
);

export const sessions = sqliteTable(
  'sessions',
  {
    /** SHA-256 des Sitzungstokens; das Token selbst wird nie gespeichert. */
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const settings = sqliteTable('settings', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  fetchIntervalMinutes: integer('fetch_interval_minutes').notNull().default(30),
  entryRetentionDays: integer('entry_retention_days').notNull().default(30),
  imageRetentionDays: integer('image_retention_days').notNull().default(30),
  viewMode: text('view_mode', { enum: ['list', 'tiles'] })
    .notNull()
    .default('list'),
  grouping: text('grouping', { enum: ['date', 'category'] })
    .notNull()
    .default('date'),
  theme: text('theme', { enum: ['light', 'dark', 'auto'] })
    .notNull()
    .default('auto'),
});

export const categories = sqliteTable(
  'categories',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull(),
    position: integer('position').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('categories_user_name_unique').on(t.userId, sql`lower(${t.name})`)],
);

export const feeds = sqliteTable(
  'feeds',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    url: text('url').notNull(),
    siteUrl: text('site_url'),
    /** Vom Feed gelieferter Titel. */
    title: text('title').notNull(),
    /** Vom Nutzer gesetzter Titel; überschreibt `title` in der Anzeige. */
    customTitle: text('custom_title'),
    description: text('description'),
    /** Eigenes Abrufintervall; null = Intervall aus den Einstellungen. */
    intervalMinutes: integer('interval_minutes'),
    notify: integer('notify', { mode: 'boolean' }).notNull().default(false),
    paused: integer('paused', { mode: 'boolean' }).notNull().default(false),
    etag: text('etag'),
    lastModified: text('last_modified'),
    lastFetchedAt: integer('last_fetched_at', { mode: 'timestamp_ms' }),
    lastSuccessAt: integer('last_success_at', { mode: 'timestamp_ms' }),
    nextFetchAt: integer('next_fetch_at', { mode: 'timestamp_ms' }),
    errorCount: integer('error_count').notNull().default(0),
    lastError: text('last_error'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('feeds_user_url_unique').on(t.userId, t.url),
    index('feeds_next_fetch_idx').on(t.paused, t.nextFetchAt),
    index('feeds_category_idx').on(t.categoryId),
  ],
);

export const entries = sqliteTable(
  'entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    feedId: integer('feed_id')
      .notNull()
      .references(() => feeds.id, { onDelete: 'cascade' }),
    /** SHA-256 aus GUID bzw. ersatzweise aus Link und Titel (Dublettenerkennung). */
    dedupHash: text('dedup_hash').notNull(),
    guid: text('guid'),
    link: text('link'),
    title: text('title').notNull(),
    author: text('author'),
    publishedAt: integer('published_at', { mode: 'timestamp_ms' }),
    fetchedAt: integer('fetched_at', { mode: 'timestamp_ms' }).notNull(),
    /** Bereinigtes HTML des Anrisses bzw. Inhalts aus dem Feed. */
    summaryHtml: text('summary_html'),
    summaryText: text('summary_text'),
    imageUrl: text('image_url'),
    state: text('state', { enum: ['unread', 'seen', 'read'] })
      .notNull()
      .default('unread'),
    readLater: integer('read_later', { mode: 'boolean' }).notNull().default(false),
    seenAt: integer('seen_at', { mode: 'timestamp_ms' }),
    readAt: integer('read_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('entries_feed_dedup_unique').on(t.feedId, t.dedupHash),
    index('entries_user_state_idx').on(t.userId, t.state, t.publishedAt),
    index('entries_feed_idx').on(t.feedId, t.publishedAt),
  ],
);

export const events = sqliteTable(
  'events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    type: text('type').notNull(),
    feedId: integer('feed_id'),
    entryId: integer('entry_id'),
    value: real('value'),
    meta: text('meta', { mode: 'json' }).$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [
    index('events_user_time_idx').on(t.userId, t.createdAt),
    index('events_type_time_idx').on(t.type, t.createdAt),
  ],
);
