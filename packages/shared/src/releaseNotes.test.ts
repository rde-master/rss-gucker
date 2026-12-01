import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  latestReleaseNotesVersion,
  releaseNotes,
  unseenReleaseNotes,
} from './releaseNotes.js';

describe('release notes', () => {
  it('are sorted newest first with valid versions and dates', () => {
    for (const [i, note] of releaseNotes.entries()) {
      expect(note.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(note.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(note.items.length).toBeGreaterThan(0);
      const next = releaseNotes[i + 1];
      if (next) expect(compareVersions(note.version, next.version)).toBeGreaterThan(0);
    }
  });

  it('compares versions numerically', () => {
    expect(compareVersions('1.10.0', '1.9.3')).toBeGreaterThan(0);
    expect(compareVersions('0.7.0', '1.0.0')).toBeLessThan(0);
    expect(compareVersions('1.0.1', '1.0.1')).toBe(0);
  });

  it('returns only unseen notes, and just the newest without a stored state', () => {
    expect(unseenReleaseNotes(null).map((n) => n.version)).toEqual([latestReleaseNotesVersion]);
    expect(unseenReleaseNotes(latestReleaseNotesVersion)).toEqual([]);
    expect(unseenReleaseNotes('1.0.0').map((n) => n.version)).toEqual(
      releaseNotes.filter((n) => compareVersions(n.version, '1.0.0') > 0).map((n) => n.version),
    );
  });
});
