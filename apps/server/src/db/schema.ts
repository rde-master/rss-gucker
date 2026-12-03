import { sql } from 'drizzle-orm';
import type { FeedFilterRule } from '@rss-gucker/shared';
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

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
  /** Neueste Version, deren Hinweise („Was ist neu“) der Nutzer gesehen hat. */
  releaseNotesSeen: text('release_notes_seen'),
  /** Pushover: Nutzerschlüssel und App-Token (zum Senden nötig, daher nicht gehasht). */
  pushoverUserKey: text('pushover_user_key'),
  pushoverAppToken: text('pushover_app_token'),
  /** Stichwörter (eines je Zeile), gelten für alle Feeds des Nutzers. */
  notifyKeywords: text('notify_keywords').notNull().default(''),
  notifyAiEnabled: integer('notify_ai_enabled', { mode: 'boolean' }).notNull().default(false),
  notifyAiThreshold: integer('notify_ai_threshold').notNull().default(80),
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
    /** Zwischengespeichertes Feed-Icon. */
    iconImageId: integer('icon_image_id').references((): AnySQLiteColumn => images.id, {
      onDelete: 'set null',
    }),
    iconCheckedAt: integer('icon_checked_at', { mode: 'timestamp_ms' }),
    /** Filterregeln (JSON, siehe `feedFiltersSchema`); Treffer werden ausgeblendet. */
    filters: text('filters', { mode: 'json' }).$type<FeedFilterRule[]>().notNull().default([]),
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
    /** Bildadresse aus dem Feed bzw. og:image (Quelle, wird nie direkt ausgeliefert). */
    imageUrl: text('image_url'),
    /** Zwischengespeichertes, verkleinertes Bild. */
    imageId: integer('image_id').references((): AnySQLiteColumn => images.id, {
      onDelete: 'set null',
    }),
    /** Schneller Bilddurchlauf (vor dem Volltext) hat das Feed-Bild bereits versucht. */
    imageTried: integer('image_tried', { mode: 'boolean' }).notNull().default(false),
    /** Volltext (bereinigt) bzw. Anriss als Ersatz, dazu Markdown und reiner Text. */
    contentHtml: text('content_html'),
    contentMarkdown: text('content_markdown'),
    contentText: text('content_text'),
    /** pending: noch nicht verarbeitet; done: Volltext; fallback: nur Anriss; none: kein Link. */
    fulltextStatus: text('fulltext_status', { enum: ['pending', 'done', 'fallback', 'none'] })
      .notNull()
      .default('pending'),
    state: text('state', { enum: ['unread', 'seen', 'read'] })
      .notNull()
      .default('unread'),
    readLater: integer('read_later', { mode: 'boolean' }).notNull().default(false),
    readLaterAt: integer('read_later_at', { mode: 'timestamp_ms' }),
    /** Durch eine Filterregel des Feeds ausgeblendet (nur unter „Gefiltert“ sichtbar). */
    filtered: integer('filtered', { mode: 'boolean' }).notNull().default(false),
    /** Zeitpunkt der Benachrichtigung (höchstens eine je Eintrag). */
    notifiedAt: integer('notified_at', { mode: 'timestamp_ms' }),
    seenAt: integer('seen_at', { mode: 'timestamp_ms' }),
    readAt: integer('read_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('entries_feed_dedup_unique').on(t.feedId, t.dedupHash),
    index('entries_user_state_idx').on(t.userId, t.state, t.publishedAt),
    index('entries_feed_idx').on(t.feedId, t.publishedAt),
    index('entries_fulltext_idx').on(t.fulltextStatus),
    index('entries_retention_idx').on(t.userId, t.readLater, t.fetchedAt),
    index('entries_user_filtered_idx').on(t.userId, t.filtered),
    // Doppelte Beiträge (gleicher Titel in mehreren Feeds)
    index('entries_user_title_idx').on(t.userId, t.title),
  ],
);

/** Kennzeichen gelöschter Einträge, damit sie beim nächsten Abruf nicht wieder auftauchen. */
export const entryTombstones = sqliteTable(
  'entry_tombstones',
  {
    feedId: integer('feed_id')
      .notNull()
      .references(() => feeds.id, { onDelete: 'cascade' }),
    dedupHash: text('dedup_hash').notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.feedId, t.dedupHash] })],
);

/** Zwischengespeicherte Bilder (Eintragsbilder und Feed-Icons) im Volume. */
export const images = sqliteTable(
  'images',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['entry', 'icon'] }).notNull(),
    /** SHA-256 der Quelladresse (Wiederverwendung innerhalb eines Nutzers). */
    sourceHash: text('source_hash').notNull(),
    sourceUrl: text('source_url').notNull(),
    fileName: text('file_name').notNull(),
    contentType: text('content_type').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    bytes: integer('bytes').notNull(),
    fetchedAt: integer('fetched_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    uniqueIndex('images_user_kind_source_unique').on(t.userId, t.kind, t.sourceHash),
    index('images_kind_time_idx').on(t.kind, t.fetchedAt),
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
    index('events_feed_type_time_idx').on(t.feedId, t.type, t.createdAt),
  ],
);

/** API- und Widget-Token (nur als SHA-256 gespeichert); je Nutzer und Art höchstens eines. */
export const tokens = sqliteTable(
  'tokens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['api', 'widget'] }).notNull(),
    tokenHash: text('token_hash').notNull(),
    /** Erste Zeichen zur Wiedererkennung in der Oberfläche (kein Geheimnis). */
    prefix: text('prefix').notNull(),
    createdAt: createdAt(),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('tokens_user_kind_unique').on(t.userId, t.kind),
    uniqueIndex('tokens_hash_unique').on(t.tokenHash),
  ],
);

/** KI-Ergebnis zu einem Eintrag (über API/MCP abgelegt); eines je Eintrag. */
export const aiResults = sqliteTable('ai_results', {
  entryId: integer('entry_id')
    .primaryKey()
    .references(() => entries.id, { onDelete: 'cascade' }),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  summary: text('summary').notNull(),
  tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
  relevance: integer('relevance').notNull(),
  model: text('model').notNull(),
  createdAt: createdAt(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

/** Gespeicherte Widget-Konfigurationen für Scriptable. */
export const widgets = sqliteTable(
  'widgets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    filterType: text('filter_type', { enum: ['all', 'category', 'feed'] })
      .notNull()
      .default('all'),
    filterId: integer('filter_id'),
    label: text('label').notNull(),
    size: text('size', { enum: ['small', 'medium', 'large'] })
      .notNull()
      .default('small'),
    backgroundColor: text('background_color').notNull(),
    textColor: text('text_color').notNull(),
    accentColor: text('accent_color').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('widgets_user_idx').on(t.userId)],
);

/** Gesendete Benachrichtigungen (Verlauf und Statistik). */
export const notifications = sqliteTable(
  'notifications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sentAt: integer('sent_at', { mode: 'timestamp_ms' }).notNull(),
    entryCount: integer('entry_count').notNull(),
    /** Anzahl Treffer je Auslöser: feed, keyword, ai, test. */
    reasons: text('reasons', { mode: 'json' }).$type<Record<string, number>>().notNull(),
    title: text('title').notNull(),
    ok: integer('ok', { mode: 'boolean' }).notNull(),
    error: text('error'),
  },
  (t) => [index('notifications_user_time_idx').on(t.userId, t.sentAt)],
);

/**
 * Verdichtete Tageswerte für die Statistik. Überdauern das Löschen von Einträgen.
 * userId 0 = systemweit (z. B. Fehlversuche mit unbekanntem Namen), feedId 0 = ohne Feed,
 * dim = zusätzliche Aufteilung (z. B. Stunde, Ansicht, Auslöser).
 */
export const statsDaily = sqliteTable(
  'stats_daily',
  {
    day: text('day').notNull(),
    userId: integer('user_id').notNull(),
    metric: text('metric').notNull(),
    feedId: integer('feed_id').notNull().default(0),
    dim: text('dim').notNull().default(''),
    value: real('value').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.day, t.metric, t.feedId, t.dim] }),
    index('stats_daily_day_idx').on(t.day),
  ],
);
