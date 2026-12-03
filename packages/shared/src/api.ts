import { z } from 'zod';
import { isKnownReleaseNotesVersion } from './releaseNotes.js';
import { themes } from './theme.js';

// ---- Grenzwerte ---------------------------------------------------------------

export const PASSWORD_MIN_LENGTH = 12;
export const INTERVAL_MIN_MINUTES = 5;
export const INTERVAL_MAX_MINUTES = 1440;
export const DEFAULT_CATEGORY = { name: 'Allgemein', color: '#64748b' } as const;

// ---- Eingaben -----------------------------------------------------------------

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Der Benutzername muss mindestens 3 Zeichen lang sein')
  .max(32, 'Der Benutzername darf höchstens 32 Zeichen lang sein')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Erlaubt sind Buchstaben, Ziffern, Punkt, Binde- und Unterstrich');

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Das Passwort muss mindestens ${PASSWORD_MIN_LENGTH} Zeichen lang sein`)
  .max(256, 'Das Passwort darf höchstens 256 Zeichen lang sein');

export const roleSchema = z.enum(['admin', 'user']);
export type Role = z.infer<typeof roleSchema>;

export const loginRequestSchema = z.object({
  username: z.string().trim().min(1, 'Bitte Benutzernamen eingeben').max(64),
  password: z.string().min(1, 'Bitte Passwort eingeben').max(256),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1, 'Bitte das bisherige Passwort eingeben').max(256),
  newPassword: passwordSchema,
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export const createUserRequestSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  role: roleSchema.default('user'),
});
export type CreateUserRequest = z.input<typeof createUserRequestSchema>;

export const updateUserRequestSchema = z
  .object({ disabled: z.boolean(), role: roleSchema })
  .partial();
export type UpdateUserRequest = z.infer<typeof updateUserRequestSchema>;

export const resetPasswordRequestSchema = z.object({ password: passwordSchema });
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;

const intervalSchema = z
  .number()
  .int()
  .min(
    INTERVAL_MIN_MINUTES,
    `Das Intervall muss mindestens ${INTERVAL_MIN_MINUTES} Minuten betragen`,
  )
  .max(
    INTERVAL_MAX_MINUTES,
    `Das Intervall darf höchstens ${INTERVAL_MAX_MINUTES} Minuten betragen`,
  );

export const viewModes = ['list', 'tiles'] as const;
export type ViewMode = (typeof viewModes)[number];
export const groupings = ['date', 'category'] as const;
export type Grouping = (typeof groupings)[number];

export const RETENTION_MIN_DAYS = 1;
export const RETENTION_MAX_DAYS = 365;
const retentionSchema = z
  .number()
  .int()
  .min(RETENTION_MIN_DAYS, `Mindestens ${RETENTION_MIN_DAYS} Tag`)
  .max(RETENTION_MAX_DAYS, `Höchstens ${RETENTION_MAX_DAYS} Tage`);

export const updateSettingsRequestSchema = z
  .object({
    fetchIntervalMinutes: intervalSchema,
    entryRetentionDays: retentionSchema,
    imageRetentionDays: retentionSchema,
    theme: z.enum(themes),
    viewMode: z.enum(viewModes),
    grouping: z.enum(groupings),
  })
  .partial();
export type UpdateSettingsRequest = z.infer<typeof updateSettingsRequestSchema>;

export const releaseNotesSeenRequestSchema = z.object({
  version: z
    .string()
    .max(20)
    .refine(isKnownReleaseNotesVersion, 'Unbekannte Version der Versionshinweise'),
});

const colorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Die Farbe muss als #RRGGBB angegeben werden')
  .transform((c) => c.toLowerCase());

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, 'Bitte einen Namen eingeben').max(50, 'Höchstens 50 Zeichen'),
  color: colorSchema,
});
export type CategoryInput = z.input<typeof categoryInputSchema>;

export const categoryUpdateSchema = categoryInputSchema
  .extend({ position: z.number().int().min(0).max(10000) })
  .partial();
export type CategoryUpdate = z.input<typeof categoryUpdateSchema>;

const feedUrlSchema = z.string().trim().min(1, 'Bitte eine Adresse eingeben').max(2048);

export const discoverRequestSchema = z.object({ url: feedUrlSchema });
export type DiscoverRequest = z.infer<typeof discoverRequestSchema>;

export const createFeedRequestSchema = z.object({
  url: feedUrlSchema,
  categoryId: z.number().int().positive('Bitte eine Kategorie wählen'),
  title: z.string().trim().max(200).optional(),
  intervalMinutes: intervalSchema.nullable().optional(),
  notify: z.boolean().optional(),
});
export type CreateFeedRequest = z.infer<typeof createFeedRequestSchema>;

/** Filterregel je Feed: Treffer werden ausgeblendet und erscheinen nur unter „Gefiltert“. */
export const feedFilterFields = ['title', 'text'] as const;
export const feedFilterMatches = ['prefix', 'contains'] as const;
export const feedFilterRuleSchema = z.object({
  /** title: nur der Titel; text: Titel oder Anriss. */
  field: z.enum(feedFilterFields),
  /** prefix: beginnt mit; contains: enthält. Groß-/Kleinschreibung spielt keine Rolle. */
  match: z.enum(feedFilterMatches),
  value: z.string().trim().min(1, 'Bitte einen Suchtext eingeben').max(200),
});
export type FeedFilterRule = z.infer<typeof feedFilterRuleSchema>;
export const MAX_FEED_FILTERS = 50;
export const feedFiltersSchema = z
  .array(feedFilterRuleSchema)
  .max(MAX_FEED_FILTERS, `Höchstens ${MAX_FEED_FILTERS} Filterregeln je Feed`);

export const updateFeedRequestSchema = z
  .object({
    title: z.string().trim().max(200).nullable(),
    categoryId: z.number().int().positive(),
    intervalMinutes: intervalSchema.nullable(),
    notify: z.boolean(),
    paused: z.boolean(),
    filters: feedFiltersSchema,
  })
  .partial();
export type UpdateFeedRequest = z.infer<typeof updateFeedRequestSchema>;

// ---- Antworten ----------------------------------------------------------------

export interface UserSettings {
  fetchIntervalMinutes: number;
  theme: (typeof themes)[number];
  viewMode: ViewMode;
  grouping: Grouping;
  entryRetentionDays: number;
  imageRetentionDays: number;
  /** Neueste gesehene Version der Versionshinweise (null: vor Einführung angelegt). */
  releaseNotesSeen: string | null;
}

export interface Me {
  id: number;
  username: string;
  role: Role;
  settings: UserSettings;
}

export interface UserSummary {
  id: number;
  username: string;
  role: Role;
  disabled: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  feedCount: number;
}

export interface Category {
  id: number;
  name: string;
  color: string;
  position: number;
  feedCount: number;
}

export type FeedFormat = 'rss' | 'atom' | 'rdf' | 'json';

export interface Feed {
  id: number;
  url: string;
  siteUrl: string | null;
  /** Angezeigter Titel (eigener Titel oder Titel aus dem Feed). */
  title: string;
  feedTitle: string;
  customTitle: string | null;
  description: string | null;
  categoryId: number;
  intervalMinutes: number | null;
  effectiveIntervalMinutes: number;
  notify: boolean;
  paused: boolean;
  lastFetchedAt: string | null;
  lastSuccessAt: string | null;
  nextFetchAt: string | null;
  errorCount: number;
  lastError: string | null;
  entryCount: number;
  /** Filterregeln des Feeds und Anzahl der dadurch ausgeblendeten Einträge. */
  filters: FeedFilterRule[];
  filteredCount: number;
  /** Zwischengespeichertes Feed-Icon (eigene Adresse) oder null. */
  iconUrl: string | null;
  /** Abrufe und Fehler der letzten 7 Tage, letzter neuer Eintrag. */
  health: { runs7d: number; errors7d: number; lastNewEntryAt: string | null };
  createdAt: string;
}

export interface FeedCandidate {
  url: string;
  title: string;
  format: FeedFormat;
  itemCount: number;
}

export interface Entry {
  id: number;
  feedId: number;
  feedTitle: string;
  categoryId: number;
  title: string;
  link: string | null;
  author: string | null;
  publishedAt: string | null;
  fetchedAt: string;
  summaryText: string | null;
  /** Bild aus dem eigenen Zwischenspeicher (`/api/images/…`) oder null. */
  imageUrl: string | null;
  /** Bild wird noch im Hintergrund geladen (Volltext ausstehend). */
  imagePending: boolean;
  feedIconUrl: string | null;
  state: 'unread' | 'seen' | 'read';
  readLater: boolean;
  /** Durch eine Filterregel des Feeds ausgeblendet (nur unter „Gefiltert“ und in der Suche). */
  filtered: boolean;
  /** Relevanz aus dem KI-Ergebnis (0–100) oder null. */
  aiRelevance: number | null;
  /** Einträge mit genau gleichem Titel in anderen Feeds (je Feed der neueste). */
  duplicates: EntryDuplicate[];
}

/** Derselbe Beitrag in einem anderen Feed. */
export interface EntryDuplicate {
  id: number;
  feedId: number;
  feedTitle: string;
  categoryId: number;
  feedIconUrl: string | null;
  publishedAt: string;
}

/** Aktueller Bildstand einzelner Einträge (Nachladen in der eingefrorenen Liste). */
export interface EntryImage {
  id: number;
  imageUrl: string | null;
  imagePending: boolean;
}

export interface EntryDetail extends Entry {
  /** Bereinigtes HTML: Volltext, sonst der Anriss aus dem Feed. */
  html: string | null;
  /** done: Volltext; fallback: nur Anriss; pending: wird noch geladen; none: kein Link. */
  fulltextStatus: 'pending' | 'done' | 'fallback' | 'none';
  siteUrl: string | null;
  categoryName: string;
  categoryColor: string;
  seenAt: string | null;
  readAt: string | null;
  ai: AiResult | null;
}

// ---- KI-Ergebnisse und Tokens ---------------------------------------------------

export const aiResultInputSchema = z.object({
  summary: z.string().trim().min(1, 'Zusammenfassung fehlt').max(5000),
  tags: z
    .array(z.string().trim().max(50))
    .max(20)
    .default([])
    .transform((tags) => [...new Set(tags.filter(Boolean))]),
  relevance: z.number().int().min(0).max(100),
  model: z.string().trim().min(1, 'Modellname fehlt').max(100),
});
export type AiResultInput = z.input<typeof aiResultInputSchema>;

export interface AiResult {
  summary: string;
  tags: string[];
  relevance: number;
  model: string;
  updatedAt: string;
}

export type TokenKind = 'api' | 'widget';

export interface TokenInfo {
  kind: TokenKind;
  /** Anfang des Tokens zur Wiedererkennung. */
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface TokenOverview {
  api: TokenInfo | null;
  widget: TokenInfo | null;
}

/** Antwort beim Erzeugen: das Token im Klartext wird nur dieses eine Mal geliefert. */
export interface CreatedToken {
  token: string;
  info: TokenInfo;
}

export interface EntryPage {
  items: Entry[];
  nextCursor: string | null;
  /**
   * Höchste Eintrags-ID beim Laden der ersten Seite. „Alle als gelesen“ bezieht
   * sich nur auf Einträge bis zu dieser ID – später eingetroffene bleiben ungelesen.
   */
  snapshotId: number;
}

export interface EntryCounts {
  unread: number;
  byCategory: Record<number, number>;
  /** „Später lesen“: alle vorgemerkten Einträge und davon ungelesene. */
  readLater: { total: number; unread: number };
  /** Durch Filterregeln ausgeblendete Einträge. */
  filtered: number;
}

export const entryStates = ['unread', 'seen', 'read'] as const;
export type EntryState = (typeof entryStates)[number];

/** Ansichten mit Eintragslisten (für die Nutzungsstatistik). */
export const entryViews = ['overview', 'seen', 'read', 'later', 'filtered'] as const;
export type EntryView = (typeof entryViews)[number];

export const markSeenRequestSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(500),
});
export type MarkSeenRequest = z.infer<typeof markSeenRequestSchema>;

export const readLaterRequestSchema = z.object({ value: z.boolean() });
export type ReadLaterRequest = z.infer<typeof readLaterRequestSchema>;

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Bitte einen Suchbegriff eingeben').max(200),
  categoryId: z.coerce.number().int().positive().optional(),
  feedId: z.coerce.number().int().positive().optional(),
  state: z.enum(['unread', 'seen', 'read', 'later']).optional(),
  sort: z.enum(['relevance', 'date']).default('relevance'),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});
export type SearchQuery = z.input<typeof searchQuerySchema>;

/** Markierung der Fundstellen im Ausschnitt (Zeichen aus dem privaten Unicode-Bereich). */
export const SNIPPET_MARK_START = '\uE000';
export const SNIPPET_MARK_END = '\uE001';

export interface SearchHit extends Entry {
  /** Textausschnitt; Treffer zwischen SNIPPET_MARK_START und SNIPPET_MARK_END. */
  snippet: string;
}

export interface SearchResult {
  total: number;
  items: SearchHit[];
}

export const markAllReadRequestSchema = z.object({
  maxId: z.number().int().nonnegative(),
  categoryId: z.number().int().positive().optional(),
});
export type MarkAllReadRequest = z.infer<typeof markAllReadRequestSchema>;

export interface ApiErrorBody {
  error: string;
  code?: string;
  details?: { path: string; message: string }[];
}

// ---- Ereignisse (Statistik) ---------------------------------------------------

export const eventTypes = [
  'auth.login',
  'auth.login_failed',
  'auth.logout',
  'auth.password_changed',
  'user.created',
  'user.updated',
  'user.password_reset',
  'user.deleted',
  'settings.updated',
  'category.created',
  'category.updated',
  'category.deleted',
  'feed.discover',
  'feed.created',
  'feed.updated',
  'feed.deleted',
  'feed.fetch',
  'entry.seen',
  'entry.read',
  'entry.unread',
  'entry.mark_all_read',
  'entry.external_open',
  'entry.read_later',
  'entry.fulltext',
  'entry.deleted',
  'image.deleted',
  'search.performed',
  'view.opened',
  'token.created',
  'token.revoked',
  'api.call',
  'mcp.call',
  'ai.saved',
  'notification.sent',
  'notification.failed',
  'widget.call',
] as const;
export type EventType = (typeof eventTypes)[number];
