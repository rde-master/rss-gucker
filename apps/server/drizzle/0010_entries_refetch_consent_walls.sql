-- Einträge, bei denen statt des Artikels ein Cookie-Einwilligungsdialog als Volltext
-- gespeichert wurde (z. B. Golem), erneut verarbeiten. Die Erkennung im ContentWorker
-- verwirft solche Seiten nun; die Einträge fallen auf den Anriss aus dem Feed zurück.
UPDATE `entries` SET `fulltext_status` = 'pending'
WHERE `fulltext_status` = 'done'
  AND length(`content_text`) <= 4000
  AND (
    `content_text` LIKE '%Consent is not possible inside an iFrame%'
    OR `content_text` LIKE '%Zustimmung in einem iFrame ist nicht m%'
    OR `content_text` LIKE '%Cookies zustimmen%'
    OR `content_text` LIKE '%Accept cookies%'
  );
