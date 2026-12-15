# Changelog

## [1.2.0](https://github.com/isent-dev/isent-node/compare/v1.1.0...v1.2.0) (2026-12-15)


### Features

* Supply an inline image with a content ID on a single send, then reference it with `cid:` in the HTML. Attachments without a content ID stay regular downloads. ([#12](https://github.com/isent-dev/isent-node/issues/12)) ([1152193](https://github.com/isent-dev/isent-node/commit/11521933ce93040eed5d7fb34ccef908df1ed6b2))

## [1.1.0](https://github.com/isent-dev/isent-node/compare/v1.0.2...v1.1.0) (2026-12-15)


### Features

* List or retrieve received mail and download attachments with a live full-access key. Simulate delivery, bounce, complaint or inbound events with a test-mode key without a domain restriction. No message is stored or delivered by the simulator. ([#10](https://github.com/isent-dev/isent-node/issues/10)) ([1bd5292](https://github.com/isent-dev/isent-node/commit/1bd52926ebf74a4b5909a174952f1f805c66c462))

## [1.0.2](https://github.com/isent-dev/isent-node/compare/v1.0.1...v1.0.2) (2026-12-15)


### Bug Fixes

* **events:** Expose partial automation acceptance ([92edf40](https://github.com/isent-dev/isent-node/commit/92edf4062760a4543ebde45b16d3ea113a26cf64))

## [1.0.1](https://github.com/isent-dev/isent-node/compare/v1.0.0...v1.0.1) (2026-12-10)


### Bug Fixes

* **release:** Publish the Node SDK as @isent/isent ([#5](https://github.com/isent-dev/isent-node/issues/5)) ([79356e4](https://github.com/isent-dev/isent-node/commit/79356e4e63fc6d48f3336346886fb7e62939eedd))

## 1.0.0 (2026-12-10)


### Features

* first release of isent-node ([317ee03](https://github.com/isent-dev/isent-node/commit/317ee03a505ecd6890fda77eb0eb10f16d0a0d13))


### Bug Fixes

* avoid polynomial regex when trimming trailing slashes on baseUrl ([#3](https://github.com/isent-dev/isent-node/issues/3)) ([221a71c](https://github.com/isent-dev/isent-node/commit/221a71c6d87eada7bf04bd584785198bee2d581b))
* **ci:** disable Biome formatting on jsr.json for Release Please ([#4](https://github.com/isent-dev/isent-node/issues/4)) ([8adc719](https://github.com/isent-dev/isent-node/commit/8adc71927e9de6efee5f1551ac0b24660c768f47))

## Changelog
