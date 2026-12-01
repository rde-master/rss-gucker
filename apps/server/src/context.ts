import type { AppConfig } from './config.js';
import type { Db, DatabaseHandle } from './db/client.js';
import type { FeedService } from './feeds/service.js';
import type { ImageStore } from './images/store.js';
import type { HttpClient } from './net/http-client.js';

/** Gemeinsame Abhängigkeiten aller Routen und Dienste. */
export interface AppContext {
  config: AppConfig;
  database: DatabaseHandle;
  db: Db;
  http: HttpClient;
  feeds: FeedService;
  images: ImageStore;
}
