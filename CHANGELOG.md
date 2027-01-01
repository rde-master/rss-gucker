# Changelog

## [1.5.5](https://github.com/rde-master/rss-gucker/compare/v1.5.4...v1.5.5) (2027-01-01)

### Bug Fixes

* **security:** glob auf gepatchte Version aktualisiert ([#24](https://github.com/rde-master/rss-gucker/issues/24)) ([56b3d77](https://github.com/rde-master/rss-gucker/commit/56b3d7766341fedf1f049813f3c1435bad727d9a))

## [1.5.4](https://github.com/rde-master/rss-gucker/compare/v1.5.3...v1.5.4) (2026-12-23)

### Bug Fixes

* **security:** hono auf gepatchte Version aktualisiert ([#20](https://github.com/rde-master/rss-gucker/issues/20)) ([c828330](https://github.com/rde-master/rss-gucker/commit/c8283309b397bcafe051a409dcc0cacb5b59c923))

## [1.5.3](https://github.com/rde-master/rss-gucker/compare/v1.5.2...v1.5.3) (2026-12-18)

### Bug Fixes

* **security:** glob auf gepatchte Version aktualisiert ([#17](https://github.com/rde-master/rss-gucker/issues/17)) ([e5fe8d3](https://github.com/rde-master/rss-gucker/commit/e5fe8d3405cff2426a097a236ebf4db0507277e3))

## [1.5.2](https://github.com/rde-master/rss-gucker/compare/v1.5.1...v1.5.2) (2026-12-18)

### Bug Fixes

* **security:** minimatch auf gepatchte Version aktualisiert ([#18](https://github.com/rde-master/rss-gucker/issues/18)) ([70077f9](https://github.com/rde-master/rss-gucker/commit/70077f9312999acaf56701b5b9643c0944839644))

## [1.5.1](https://github.com/rde-master/rss-gucker/compare/v1.5.0...v1.5.1) (2026-12-15)

### Bug Fixes

* **security:** esbuild auf gepatchte Version aktualisiert ([#19](https://github.com/rde-master/rss-gucker/issues/19)) ([a7b0446](https://github.com/rde-master/rss-gucker/commit/a7b0446f2997ac38258b47ec8e077e90d2fc61d3))

## [1.5.0](https://github.com/rde-master/rss-gucker/compare/v1.4.0...v1.5.0) (2026-12-08)

### Features

* **server:** show duplicate posts once and share their read state ([e409e84](https://github.com/rde-master/rss-gucker/commit/e409e84ff588cc7352fa34e0ca9ae334ba98caa8))
* **web:** stripe the card border in the colors of all categories of a duplicate post ([1bce755](https://github.com/rde-master/rss-gucker/commit/1bce7556f26ae2e97dac92eb0bf146d57b8c45d1))

### Bug Fixes

* **deps:** update minimatch to 11.0.10 (GHSA-3924-r96c-gp9w) ([bf5217f](https://github.com/rde-master/rss-gucker/commit/bf5217f0c11d12a2156b213f5689573770f4b762))

## [1.4.0](https://github.com/rde-master/rss-gucker/compare/v1.3.0...v1.4.0) (2026-12-03)

### Features

* **server:** report entries with the same title in other feeds ([4bff5c0](https://github.com/rde-master/rss-gucker/commit/4bff5c097a42bca83ae72e627b33043e32041622))
* **web:** show a badge with a popup for posts that appear in several feeds ([6b6dc62](https://github.com/rde-master/rss-gucker/commit/6b6dc627259b92460eaf2a418e1157eee1cddbc3))

### Bug Fixes

* **web:** activate new app versions in open tabs without closing the browser ([7600ac5](https://github.com/rde-master/rss-gucker/commit/7600ac5dd150851e532f1f52ed013b1899b608c1))
* **web:** let new service workers take over immediately and reload quietly ([8395da3](https://github.com/rde-master/rss-gucker/commit/8395da354e63d90cafd53bdd36f1fb0809354407))

## [1.3.0](https://github.com/rde-master/rss-gucker/compare/v1.2.1...v1.3.0) (2026-12-02)

### Features

* **server:** add per-feed filter rules that hide matching entries ([66ecbe3](https://github.com/rde-master/rss-gucker/commit/66ecbe39df5bdf7e5828f20235bedcf6b06ee2c4))
* **web:** edit filter rules per feed and add a "Gefiltert" view ([dfdcf52](https://github.com/rde-master/rss-gucker/commit/dfdcf52ba9613ecc44bc1572b31e54a914616afd))

## [1.2.1](https://github.com/rde-master/rss-gucker/compare/v1.2.0...v1.2.1) (2026-12-02)

### Bug Fixes

* **server:** re-process entries that stored a consent dialog as full text ([d20817d](https://github.com/rde-master/rss-gucker/commit/d20817dc5dcbb75ca8c03bdeb21c9e70f2d3e20d))
* **server:** reject cookie consent pages as article full text ([a5d313c](https://github.com/rde-master/rss-gucker/commit/a5d313c62fee25386d6ba9e10f385349fc5c59ea))

## [1.2.0](https://github.com/rde-master/rss-gucker/compare/v1.1.0...v1.2.0) (2026-12-01)

### Features

* **server:** count read-later entries and their unread share ([6be4706](https://github.com/rde-master/rss-gucker/commit/6be47065cf07e9878f4b2fc22a5c769622b68805))
* **web:** add a read-later bookmark button to list and tile cards ([d42f9af](https://github.com/rde-master/rss-gucker/commit/d42f9af2501c9cd8197229e60250b318963ef3c4))
* **web:** show read-later and unread counts in the sidebar ([2206f09](https://github.com/rde-master/rss-gucker/commit/2206f094da5ee6691215f7aac864d95ea0b0f019))

## [1.1.0](https://github.com/rde-master/rss-gucker/compare/v1.0.1...v1.1.0) (2026-12-01)

### Features

* **server:** add german release notes and store the seen version per user ([f4c0c5a](https://github.com/rde-master/rss-gucker/commit/f4c0c5af43c8af709ba9cfdb0371757a70e9f993))
* **web:** add changelog page and what's new dialog after updates ([d146af3](https://github.com/rde-master/rss-gucker/commit/d146af30fca3ad0be42f01657219b3288c9787e1))

### Bug Fixes

* **web:** let the last overview entries scroll out and show a caught-up notice ([c1b262e](https://github.com/rde-master/rss-gucker/commit/c1b262e0ff806263a0378d1dd4085d4e708f3fb2))

## [1.0.1](https://github.com/rde-master/rss-gucker/compare/v1.0.0...v1.0.1) (2026-12-01)

### Bug Fixes

* **server:** store feed images before full text, newest entries first ([78b9505](https://github.com/rde-master/rss-gucker/commit/78b95054de60fa2bcb26a679372c687df0a39e82))
* **web:** show entry images that arrive after the list was loaded ([b01feac](https://github.com/rde-master/rss-gucker/commit/b01feac87fac03a947bf28f8a5e4aad11bd8cb7b))

## [1.0.0](https://github.com/rde-master/rss-gucker/compare/v0.7.0...v1.0.0) (2026-12-01)

### ⚠ BREAKING CHANGES

* RSS Gucker is now stable. From this version on, Semantic
  Versioning applies without the pre-1.0 rule: breaking changes raise the
  major version.

### Features

* release version 1.0 ([358cf7b](https://github.com/rde-master/rss-gucker/commit/358cf7bb82d39d56c0fc3f70bdd5f04f28733134))
* **server:** add online backup and emergency password reset commands ([c3da5ee](https://github.com/rde-master/rss-gucker/commit/c3da5ee8d64f728b3cbaac61e372d73c9c3f7e19))

### Bug Fixes

* **web:** meet wcag aa contrast and naming, handle errors, expired sessions and offline ([64b717d](https://github.com/rde-master/rss-gucker/commit/64b717dcb8f966c0531ab6e575a3e850a4b04d9c))

### Performance Improvements

* **server:** skip known feed items before sanitizing and index events by feed ([e6c87c6](https://github.com/rde-master/rss-gucker/commit/e6c87c6c0ad6a29a3cd8b02c5cbc779639017018))
* **web:** load secondary pages on demand and split vendor chunks ([8462d04](https://github.com/rde-master/rss-gucker/commit/8462d0482f787daa5ad11b5206dbf543e4c86a8e))

## [0.7.0](https://github.com/rde-master/rss-gucker/compare/v0.6.0...v0.7.0) (2026-12-01)

### Features

* **server:** record the feed on entry events for per-feed statistics ([a30dc8a](https://github.com/rde-master/rss-gucker/commit/a30dc8a3a2f18c319cc258f4d465340e3674bc45))
* **server:** roll up events into daily statistics and serve user and system stats ([a08d14e](https://github.com/rde-master/rss-gucker/commit/a08d14e9bbac5b36db5dc2f73c7318b777236159))
* **shared:** add statistics response types and feed health ([a5f0a92](https://github.com/rde-master/rss-gucker/commit/a5f0a92e4e2dfaadd7ae9e7aa185383bacdbd556))
* **web:** add statistics page with charts, rankings, heatmap and feed health ([6baed19](https://github.com/rde-master/rss-gucker/commit/6baed192e7453c73c4a6712d18dff52d8950c5cd))

## [0.6.0](https://github.com/rde-master/rss-gucker/compare/v0.5.0...v0.6.0) (2026-12-01)

### Features

* **server:** add widget configurations and counter endpoint for the widget token ([4439c50](https://github.com/rde-master/rss-gucker/commit/4439c5085352bae9b8d738ed78750562bdf0ca81))
* **server:** send pushover notifications for feeds, keywords and ai relevance ([1818198](https://github.com/rde-master/rss-gucker/commit/1818198e61becf6b0f3751c9db9013ba21cb2485))
* **server:** support post requests in the secure http client ([2c3df2d](https://github.com/rde-master/rss-gucker/commit/2c3df2d883b1366df5f7f3b357c34f2536f271c4))
* **server:** wire notifier into fetching, refresh and ai results ([401f057](https://github.com/rde-master/rss-gucker/commit/401f057f0143f27401f0bfc72471545843a20e35))
* **shared:** add notification and widget schemas and scriptable script generator ([2ad5e78](https://github.com/rde-master/rss-gucker/commit/2ad5e785358cff646a993219f5f15247ad821c60))
* **web:** add mobile navigation, swipe in popup, notification and widget pages ([7357bda](https://github.com/rde-master/rss-gucker/commit/7357bdaf66baf0c9a8e659df5b89940738180aec))
* **web:** make the app an installable pwa with manifest, icons and service worker ([6803869](https://github.com/rde-master/rss-gucker/commit/680386966d7930e91ce6913eaee6d3183206fa5a))

## [0.5.0](https://github.com/rde-master/rss-gucker/compare/v0.4.0...v0.5.0) (2026-12-01)

### Features

* **server:** add api tokens and ai results ([6c6e9b0](https://github.com/rde-master/rss-gucker/commit/6c6e9b0b5fb601a67e13721552d6c90350e7edd9))
* **server:** add mcp server with streamable http at /mcp ([8b046d0](https://github.com/rde-master/rss-gucker/commit/8b046d045de54c5a36716f6e3629cec26a61e417))
* **server:** add read-only rest api v1 with openapi document ([85d11ad](https://github.com/rde-master/rss-gucker/commit/85d11ad3b0c7f09142afbde733191818eb8e200a))
* **server:** register token, api and mcp routes ([508135d](https://github.com/rde-master/rss-gucker/commit/508135d0a4e1943982b4e7b7194d5beb3790339f))
* **shared:** add ai result and token types ([073efa3](https://github.com/rde-master/rss-gucker/commit/073efa33c1a3cd572f5e3f8d9294ce282c4e1adf))
* **web:** add api and mcp page with tokens and docs, show ai results ([d1d46e2](https://github.com/rde-master/rss-gucker/commit/d1d46e20ff2cf94839d91b1872002f38687e658e))

### Bug Fixes

* **server:** use guids as links only when they are absolute urls ([c65453b](https://github.com/rde-master/rss-gucker/commit/c65453bfef232e02c2fbaf1e01ed5ddfd85e76e9))

## [0.4.0](https://github.com/rde-master/rss-gucker/compare/v0.3.1...v0.4.0) (2026-12-01)

### Features

* **server:** add full text search with filters and highlighted snippets ([83004d4](https://github.com/rde-master/rss-gucker/commit/83004d4fd1af602a7d2385c83b241c3f910cc2cb))
* **server:** add read later endpoint and wire worker, cleanup and routes ([5cd8757](https://github.com/rde-master/rss-gucker/commit/5cd8757726b4c7302499ac17c9486b89edc60da1))
* **server:** add schema for full text, images, tombstones and fts5 search index ([b5db6fe](https://github.com/rde-master/rss-gucker/commit/b5db6fe5bbe49f479e08b164203e247414e92c19))
* **server:** delete entries and images after retention with tombstones ([1da4882](https://github.com/rde-master/rss-gucker/commit/1da48829d3299406258718bf069067669e9d979a))
* **server:** load full text and cache images and feed icons in the background ([39a73f9](https://github.com/rde-master/rss-gucker/commit/39a73f9efcf6df51c4e94a8f61c88b7684e37f71))
* **shared:** add read later, search, retention and image fields ([e8f7606](https://github.com/rde-master/rss-gucker/commit/e8f7606156bc49ac6a125bdacf33127b7a718b49))
* **web:** show cached images and full text, add search, read later and retention settings ([2deaf1c](https://github.com/rde-master/rss-gucker/commit/2deaf1c8059614aa25d1774c70e54fb7d44d1271))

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
