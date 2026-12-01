export const themes = ['light', 'dark', 'auto'] as const;
export type Theme = (typeof themes)[number];

export const themeLabels: Record<Theme, string> = {
  light: 'Hell',
  dark: 'Dunkel',
  auto: 'Auto',
};

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (themes as readonly string[]).includes(value);
}

/** Löst „auto“ anhand der Systemeinstellung in ein konkretes Thema auf. */
export function resolveTheme(theme: Theme, systemPrefersDark: boolean): 'light' | 'dark' {
  if (theme === 'auto') return systemPrefersDark ? 'dark' : 'light';
  return theme;
}

/** Nächstes Thema für den Umschalter: Auto → Hell → Dunkel → Auto. */
export function nextTheme(theme: Theme): Theme {
  switch (theme) {
    case 'auto':
      return 'light';
    case 'light':
      return 'dark';
    case 'dark':
      return 'auto';
  }
}
