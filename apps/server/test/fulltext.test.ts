import { describe, expect, it } from 'vitest';
import { extractArticle, isConsentWall } from '../src/content/fulltext.js';

/** Nachgebauter Einwilligungsdialog, wie ihn Verlage ohne Cookies statt des Artikels liefern. */
const consentDe = `<!doctype html><html lang="de"><head><title>Verlag</title>
  <meta property="og:image" content="https://example.org/logo.png"></head><body>
  <main><h1>Cookies zustimmen</h1>
  <p>Besuchen Sie die Seite wie gewohnt mit Werbung und Tracking, indem Sie der Nutzung aller
  Cookies zustimmen. Details zum Tracking finden Sie im Privacy Center.</p>
  <p>Um der Nutzung mit Cookies zustimmen zu können, müssen Cookies in Ihrem Browser aktiviert sein.
  Weitere Informationen finden Sie hier. Die Zustimmung in einem iFrame ist nicht möglich.</p>
  <p>Der Zustimmungs-Dialog konnte nicht korrekt geladen werden, die Zustimmung ist nur vorläufig.
  Ihre Zustimmung können Sie jederzeit widerrufen, siehe unsere Datenschutzerklärung.</p>
  <p>… oder Pur-Abo abschließen: Ab 3 Euro im Monat ohne Werbe- und Analyse-Cookies.</p></main>
  </body></html>`;

const consentEn = `<!doctype html><html lang="en"><head><title>Publisher</title></head><body>
  <main><h1>Accept cookies</h1>
  <p>Visit the site as usual with advertising and tracking, by consenting to the use of all
  cookies. Details on tracking can be found in the Privacy Center.</p>
  <p>To consent to the use of the site with cookies, cookies must be enabled in your browser.
  Consent is not possible inside an iFrame. Open page in its own window.</p>
  <p>The consent dialog could not be loaded correctly, consent is only provisional. You can revoke
  your consent at any time, see our Privacy Policy or via the link at the bottom of every page.</p>
  </main></body></html>`;

const longArticle = (topic: string) =>
  `<!doctype html><html><head><title>Artikel</title></head><body><article><h1>${topic}</h1>${Array.from(
    { length: 40 },
    (_, i) =>
      `<p>Absatz ${i}: Die Datenschutzbehörde prüft Cookie-Banner, Tracking und die Einwilligung zu Werbung. Wer nicht zustimmt, soll die Seite trotzdem nutzen können.</p>`,
  ).join('')}</article></body></html>`;

describe('full-text extraction and consent walls', () => {
  it('rejects a consent page reached by redirect, without taking its image', () => {
    const result = extractArticle(
      consentDe,
      'https://www.example.org/sonstiges/zustimmung/auswahl.html?from=https%3A%2F%2Fwww.example.org%2Fnews%2F1.html',
    );
    expect(result).toEqual({ textLength: 0 });
  });

  it('rejects consent dialogs by their text, in German and English', () => {
    expect(extractArticle(consentDe, 'https://example.org/news/1.html').html).toBeUndefined();
    expect(extractArticle(consentEn, 'https://example.org/news/1.html').html).toBeUndefined();
  });

  it('keeps real articles that are about cookies and consent', () => {
    const result = extractArticle(
      longArticle('Cookie-Banner vor Gericht'),
      'https://example.org/news/cookies-und-consent.html',
    );
    expect(result.html).toContain('Absatz 39');
  });

  it('recognises consent addresses but not lookalike words', () => {
    expect(isConsentWall('https://consent.example.com/?continue=x', '')).toBe(true);
    expect(isConsentWall('https://example.org/privacy-center/', '')).toBe(true);
    expect(isConsentWall('https://example.org/cookie-consent.html', '')).toBe(true);
    expect(isConsentWall('https://example.org/consent/', '')).toBe(true);
    expect(isConsentWall('https://cookiesandcream.example/rezept', '')).toBe(false);
    expect(isConsentWall('https://example.org/news/cookie-banner-vor-gericht.html', '')).toBe(
      false,
    );
    expect(isConsentWall('https://example.org/news/zustimmungswerte-sinken.html', '')).toBe(false);
    expect(isConsentWall('https://example.org/news/1.html', 'Kurzer Text über Cookies.')).toBe(
      false,
    );
  });
});
