import { z } from 'zod';

const pushoverKey = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{30}$/, 'Pushover-Schlüssel bestehen aus 30 Buchstaben und Ziffern');

export const updateNotificationSettingsSchema = z
  .object({
    pushoverUserKey: pushoverKey.nullable(),
    pushoverAppToken: pushoverKey.nullable(),
    keywords: z.string().max(5000),
    aiEnabled: z.boolean(),
    aiThreshold: z.number().int().min(0).max(100),
  })
  .partial();
export type UpdateNotificationSettings = z.input<typeof updateNotificationSettingsSchema>;

export interface NotificationSettings {
  /** Nutzerschlüssel (kein Geheimnis im engeren Sinn, wird angezeigt). */
  pushoverUserKey: string | null;
  /** Das App-Token wird nie zurückgegeben, nur ob es gesetzt ist. */
  pushoverAppTokenSet: boolean;
  configured: boolean;
  keywords: string;
  aiEnabled: boolean;
  aiThreshold: number;
}

export type NotificationReason = 'feed' | 'keyword' | 'ai' | 'test';

export interface NotificationLogEntry {
  id: number;
  sentAt: string;
  entryCount: number;
  reasons: Partial<Record<NotificationReason, number>>;
  title: string;
  ok: boolean;
  error: string | null;
}

/** Stichwortliste aus dem Eingabetext (eines je Zeile, Groß-/Kleinschreibung egal). */
export function parseKeywords(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((k) => k.trim().toLowerCase())
        .filter((k) => k.length >= 2),
    ),
  ];
}

// ---- Widgets --------------------------------------------------------------------

export const widgetSizes = ['small', 'medium', 'large'] as const;
export type WidgetSize = (typeof widgetSizes)[number];

const hex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Farbe als #RRGGBB')
  .transform((c) => c.toLowerCase());

export const widgetInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Bitte einen Namen eingeben').max(50),
    filterType: z.enum(['all', 'category', 'feed']),
    filterId: z.number().int().positive().nullable(),
    label: z.string().trim().min(1, 'Bitte eine Beschriftung eingeben').max(30),
    size: z.enum(widgetSizes),
    backgroundColor: hex,
    textColor: hex,
    accentColor: hex,
  })
  .refine((w) => (w.filterType === 'all') === (w.filterId === null), {
    message: 'Für Kategorie oder Feed bitte eine Auswahl treffen',
    path: ['filterId'],
  });
export type WidgetInput = z.input<typeof widgetInputSchema>;

export interface Widget {
  id: number;
  name: string;
  filterType: 'all' | 'category' | 'feed';
  filterId: number | null;
  /** Name der Kategorie bzw. des Feeds (oder „Alle Feeds“). */
  filterName: string;
  label: string;
  size: WidgetSize;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  createdAt: string;
}

/** Antwort des Zähler-Endpunkts für Scriptable. */
export interface WidgetCount {
  count: number;
  label: string;
  filterName: string;
  updatedAt: string;
}
