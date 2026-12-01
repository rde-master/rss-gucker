import type { WidgetSize } from './notify.js';

export interface ScriptOptions {
  /** Basisadresse der App, z. B. https://rss.example.com */
  baseUrl: string;
  widgetId: number;
  token: string;
  name: string;
  label: string;
  size: WidgetSize;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
}

/**
 * Erzeugt ein fertiges Scriptable-Skript (iOS). Das Skript lädt den Zähler mit dem
 * Widget-Token und zeigt ihn an; bei Fehlern erscheint eine kurze Meldung im Widget.
 */
export function generateScriptableScript(o: ScriptOptions): string {
  const base = o.baseUrl.replace(/\/+$/, '');
  const config = {
    url: `${base}/api/widget/${o.widgetId}`,
    appUrl: base,
    token: o.token,
    label: o.label,
    size: o.size,
    background: o.backgroundColor,
    text: o.textColor,
    accent: o.accentColor,
  };
  return `// RSS Gucker – Widget „${o.name.replace(/[\r\n]/g, ' ')}“
// Erzeugt von RSS Gucker. In Scriptable als neues Skript einfügen und
// auf dem Home-Bildschirm ein Scriptable-Widget mit diesem Skript anlegen.
// Das Token darf nur den Zähler lesen. Bei Verlust in RSS Gucker neu erzeugen.

const CONFIG = ${JSON.stringify(config, null, 2)};

const FONT_SIZES = { small: 44, medium: 52, large: 72 };

async function load() {
  const req = new Request(CONFIG.url);
  req.headers = { Authorization: "Bearer " + CONFIG.token, Accept: "application/json" };
  req.timeoutInterval = 15;
  const data = await req.loadJSON();
  const status = req.response ? req.response.statusCode : 0;
  if (status !== 200) throw new Error(data && data.error ? data.error : "Status " + status);
  return data;
}

function build(data, error) {
  const w = new ListWidget();
  w.backgroundColor = new Color(CONFIG.background);
  w.url = CONFIG.appUrl;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  w.setPadding(14, 14, 14, 14);

  const title = w.addText(CONFIG.label);
  title.textColor = new Color(CONFIG.text);
  title.textOpacity = 0.85;
  title.font = Font.semiboldSystemFont(CONFIG.size === "small" ? 13 : 15);
  title.lineLimit = 1;

  w.addSpacer();

  if (error) {
    const head = w.addText("Fehler");
    head.textColor = new Color(CONFIG.accent);
    head.font = Font.boldSystemFont(16);
    const msg = w.addText(String(error.message || error));
    msg.textColor = new Color(CONFIG.text);
    msg.font = Font.systemFont(11);
    msg.lineLimit = 3;
    return w;
  }

  const count = w.addText(String(data.count));
  count.textColor = new Color(CONFIG.accent);
  count.font = Font.boldRoundedSystemFont(FONT_SIZES[CONFIG.size] || 44);
  count.minimumScaleFactor = 0.5;
  count.lineLimit = 1;

  const unit = w.addText(data.count === 1 ? "ungelesener Eintrag" : "ungelesene Einträge");
  unit.textColor = new Color(CONFIG.text);
  unit.textOpacity = 0.7;
  unit.font = Font.systemFont(11);

  if (CONFIG.size !== "small") {
    w.addSpacer(6);
    const meta = w.addText(data.filterName + " · Stand " + new Date(data.updatedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }));
    meta.textColor = new Color(CONFIG.text);
    meta.textOpacity = 0.6;
    meta.font = Font.systemFont(10);
  }
  return w;
}

let widget;
try {
  widget = build(await load(), null);
} catch (e) {
  widget = build(null, e);
}

if (config.runsInWidget) {
  Script.setWidget(widget);
} else if (CONFIG.size === "large") {
  await widget.presentLarge();
} else if (CONFIG.size === "medium") {
  await widget.presentMedium();
} else {
  await widget.presentSmall();
}
Script.complete();
`;
}
