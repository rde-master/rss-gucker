import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { generateScriptableScript, type ScriptOptions } from './scriptable.js';

interface Text {
  text: string;
  [key: string]: unknown;
}

/** Führt das Skript mit nachgebildeten Scriptable-APIs aus. */
async function runScript(
  code: string,
  response: { status: number; json: unknown },
  runsInWidget = true,
) {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  const widgets: { texts: Text[]; presented?: string; url?: string; backgroundColor?: unknown }[] =
    [];
  let completed = false;

  class Request {
    headers: Record<string, string> = {};
    timeoutInterval = 60;
    response: { statusCode: number } | null = null;
    constructor(public url: string) {}
    async loadJSON() {
      requests.push({ url: this.url, headers: this.headers });
      this.response = { statusCode: response.status };
      return response.json;
    }
  }
  class Color {
    constructor(public hex: string) {}
  }
  class ListWidget {
    texts: Text[] = [];
    url?: string;
    backgroundColor?: unknown;
    refreshAfterDate?: Date;
    constructor() {
      widgets.push(this);
    }
    setPadding() {}
    addSpacer() {}
    addText(text: string) {
      const t: Text = { text };
      this.texts.push(t);
      return t;
    }
    async presentSmall() {
      (this as { presented?: string }).presented = 'small';
    }
    async presentMedium() {
      (this as { presented?: string }).presented = 'medium';
    }
    async presentLarge() {
      (this as { presented?: string }).presented = 'large';
    }
  }
  const Font = new Proxy({}, { get: () => (size: number) => ({ size }) });
  const Script = {
    setWidget: (w: unknown) => ((w as { presented?: string }).presented = 'widget'),
    complete: () => (completed = true),
  };

  await runInNewContext(`(async () => {\n${code}\n})()`, {
    Request,
    Color,
    ListWidget,
    Font,
    Script,
    config: { runsInWidget },
    Date,
    String,
    Error,
  });
  return { requests, widget: widgets[0]!, completed };
}

const options: ScriptOptions = {
  baseUrl: 'https://rss.example.com/',
  widgetId: 7,
  token: 'rssg_wid_geheim',
  name: 'Mein Widget',
  label: 'Technik',
  size: 'small',
  backgroundColor: '#111111',
  textColor: '#ffffff',
  accentColor: '#f97316',
};

describe('Scriptable script', () => {
  it('loads the count with the widget token and shows it', async () => {
    const script = generateScriptableScript(options);
    const { requests, widget, completed } = await runScript(script, {
      status: 200,
      json: {
        count: 42,
        label: 'Technik',
        filterName: 'Technik',
        updatedAt: new Date().toISOString(),
      },
    });
    expect(requests).toEqual([
      {
        url: 'https://rss.example.com/api/widget/7',
        headers: { Authorization: 'Bearer rssg_wid_geheim', Accept: 'application/json' },
      },
    ]);
    expect(widget.texts.map((t) => t.text)).toEqual(['Technik', '42', 'ungelesene Einträge']);
    expect(widget.url).toBe('https://rss.example.com');
    expect(widget.presented).toBe('widget');
    expect(completed).toBe(true);
  });

  it('uses the singular and shows details on larger widgets', async () => {
    const script = generateScriptableScript({ ...options, size: 'medium' });
    const { widget } = await runScript(
      script,
      {
        status: 200,
        json: {
          count: 1,
          label: 'Technik',
          filterName: 'Alle Feeds',
          updatedAt: '2026-12-01T09:30:00Z',
        },
      },
      false,
    );
    expect(widget.texts.map((t) => t.text).slice(0, 3)).toEqual([
      'Technik',
      '1',
      'ungelesener Eintrag',
    ]);
    expect(widget.texts[3]!.text).toMatch(/^Alle Feeds · Stand \d{2}:\d{2}$/);
    expect(widget.presented).toBe('medium');
  });

  it('shows the server error in the widget', async () => {
    const { widget } = await runScript(generateScriptableScript(options), {
      status: 401,
      json: { error: 'Widget-Token fehlt oder ist ungültig' },
    });
    expect(widget.texts.map((t) => t.text)).toEqual([
      'Technik',
      'Fehler',
      'Widget-Token fehlt oder ist ungültig',
    ]);
  });

  it('keeps names safe inside the generated code', async () => {
    const script = generateScriptableScript({
      ...options,
      name: 'X\n alert(1)',
      label: '"; throw 1; //',
    });
    const { widget } = await runScript(script, {
      status: 200,
      json: { count: 3, label: '', filterName: '', updatedAt: new Date().toISOString() },
    });
    expect(widget.texts[0]!.text).toBe('"; throw 1; //');
  });
});
