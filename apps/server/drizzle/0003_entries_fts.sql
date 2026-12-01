-- Volltextsuche über Titel und Text der Einträge (FTS5, eigene Kopie des Textes).
-- rowid entspricht entries.id; Trigger halten den Index aktuell.
CREATE VIRTUAL TABLE `entries_fts` USING fts5(
	title,
	body,
	tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
INSERT INTO `entries_fts` (rowid, title, body)
	SELECT id, title, coalesce(content_text, summary_text, '') FROM entries;
--> statement-breakpoint
CREATE TRIGGER `entries_fts_insert` AFTER INSERT ON `entries` BEGIN
	INSERT INTO entries_fts (rowid, title, body)
		VALUES (new.id, new.title, coalesce(new.content_text, new.summary_text, ''));
END;
--> statement-breakpoint
CREATE TRIGGER `entries_fts_delete` AFTER DELETE ON `entries` BEGIN
	DELETE FROM entries_fts WHERE rowid = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER `entries_fts_update` AFTER UPDATE OF title, content_text, summary_text ON `entries` BEGIN
	DELETE FROM entries_fts WHERE rowid = old.id;
	INSERT INTO entries_fts (rowid, title, body)
		VALUES (new.id, new.title, coalesce(new.content_text, new.summary_text, ''));
END;
