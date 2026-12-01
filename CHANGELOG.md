# Changelog

## [0.3.1](https://github.com/rde-master/rss-gucker/compare/v0.3.0...v0.3.1) (2026-12-01)

### Bug Fixes

* **server:** default the first admin's username to admin ([9f130e8](https://github.com/rde-master/rss-gucker/commit/9f130e8bfcf0ce5c737552e9637c016faeb30980))

## [0.3.0](https://github.com/rde-master/rss-gucker/compare/v0.2.0...v0.3.0) (2026-12-01)

### Features

* **server:** add entry state api for seen, read, unread and mark all read ([483d6e0](https://github.com/rde-master/rss-gucker/commit/483d6e0277b481cbcea61c1ea7fa3ec40ec57503))
* **shared:** add entry state, view and grouping schemas ([d01c0e7](https://github.com/rde-master/rss-gucker/commit/d01c0e723fd315689105156f6ec37778638939ad))
* **web:** add overview with list and tiles, seen tracking, popup and shortcuts ([a305bc3](https://github.com/rde-master/rss-gucker/commit/a305bc334490ac89cc31e200d60385d326d6d9cd))

### Bug Fixes

* **server:** return 404 for missing static files instead of the app page ([b02dfc9](https://github.com/rde-master/rss-gucker/commit/b02dfc9fa3f27c484dbc5bdcb38a2b9a390f3c13))

## [0.2.0](https://github.com/rde-master/rss-gucker/compare/v0.1.0...v0.2.0) (2026-12-01)

### Features

* **server:** add categories, feeds, discovery, scheduler and entry list ([34dced2](https://github.com/rde-master/rss-gucker/commit/34dced23ddc2e94ef6b0c67bf23acae012239913))
* **server:** add login, sessions, lockout and user management ([ef8ea64](https://github.com/rde-master/rss-gucker/commit/ef8ea6437a7118a8385c5d8d665ae02810ce2039))
* **server:** add ssrf-safe http client for all outgoing requests ([e82add2](https://github.com/rde-master/rss-gucker/commit/e82add262336315a2f14686d9d2bc06882597ec0))
* **server:** parse rss, atom, rdf and json feeds with html sanitizing ([fba3d09](https://github.com/rde-master/rss-gucker/commit/fba3d0912d94b63df6e365cacf7de9444dfa50f9))
* **shared:** add api schemas, limits and event types ([c34456a](https://github.com/rde-master/rss-gucker/commit/c34456a4a2a9d43b0284067fd83ea82b508413d5))
* **web:** add login, admin area for feeds, categories, settings and users ([8d49802](https://github.com/rde-master/rss-gucker/commit/8d498021790f6b43666c17ac5396d8755368977f))

## [0.1.0](https://github.com/rde-master/rss-gucker/compare/v0.0.0...v0.1.0) (2026-12-01)

### Features

* **server:** add fastify server with health endpoint and sqlite migrations ([8ab01ed](https://github.com/rde-master/rss-gucker/commit/8ab01ed9360b5589be4ecdaa9c5d86ed20b353ad))
* **shared:** add health schema and theme helpers ([7ec50ae](https://github.com/rde-master/rss-gucker/commit/7ec50ae8eddf1194f364dc144656ae339ea49cde))
* **web:** add app shell with navigation and theme switcher ([0ceb0ee](https://github.com/rde-master/rss-gucker/commit/0ceb0eea4f43560932fc3d746958142ec86e6b0b))
