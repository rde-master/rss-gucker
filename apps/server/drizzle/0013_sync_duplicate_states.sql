-- Doppelte Beiträge (gleicher Titel in mindestens zwei Feeds) teilen sich den Lesestatus.
-- Alle Einträge einer solchen Gruppe auf den weitesten Stand bringen: gelesen vor gesehen.
UPDATE `entries` SET
  `state` = 'read',
  `read_at` = coalesce(`read_at`, (
    SELECT max(`d`.`read_at`) FROM `entries` `d`
    WHERE `d`.`user_id` = `entries`.`user_id` AND `d`.`title` = `entries`.`title` AND `d`.`state` = 'read'
  ))
WHERE `state` <> 'read'
  AND EXISTS (
    SELECT 1 FROM `entries` `d`
    WHERE `d`.`user_id` = `entries`.`user_id` AND `d`.`title` = `entries`.`title` AND `d`.`state` = 'read'
  )
  AND EXISTS (
    SELECT 1 FROM `entries` `d`
    WHERE `d`.`user_id` = `entries`.`user_id` AND `d`.`title` = `entries`.`title` AND `d`.`feed_id` <> `entries`.`feed_id`
  );
--> statement-breakpoint
UPDATE `entries` SET
  `state` = 'seen',
  `seen_at` = coalesce(`seen_at`, (
    SELECT max(`d`.`seen_at`) FROM `entries` `d`
    WHERE `d`.`user_id` = `entries`.`user_id` AND `d`.`title` = `entries`.`title` AND `d`.`state` = 'seen'
  ))
WHERE `state` = 'unread'
  AND EXISTS (
    SELECT 1 FROM `entries` `d`
    WHERE `d`.`user_id` = `entries`.`user_id` AND `d`.`title` = `entries`.`title` AND `d`.`state` = 'seen'
  )
  AND EXISTS (
    SELECT 1 FROM `entries` `d`
    WHERE `d`.`user_id` = `entries`.`user_id` AND `d`.`title` = `entries`.`title` AND `d`.`feed_id` <> `entries`.`feed_id`
  );
