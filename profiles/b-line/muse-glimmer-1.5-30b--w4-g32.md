# b-line · Muse-Glimmer-1.5-30B · W4-g32

[b-line](https://github.com/nxtlvlyt/b-line) is a fork of
[Xenithium](https://github.com/Niluthon/Xenithium), built natively (CMake, `scripts/build-host.sh`)
rather than in Docker. The installed checkout is `v1.4.0-rc1` (`c9d0aeb`); `bun run versions` reports it
and `bun run update:engine:b-line` moves it to the newest release tag and rebuilds `xenithium-server`.
An attempted move to `v1.5.7` failed at the final SYCL link: the icpx `llvm-foreach` step segfaulted
("undefined value is referenced after decomposition"), even with the other services stopped and the
build throttled to `-j 1`, so the checkout was rolled back to `v1.4.0-rc1` and its saved build. Until
that link is fixed upstream, `v1.4.0-rc1` is the only measured-and-working b-line on this B60.
The runner is `/models/b-line/run-muse-glimmer-w4-g32.sh`, serving id `muse` (the fork's
`XEN_SERVED_NAME`, not Xenithium's `muse-glimmer`).

## What is wired here

One card (`XEN_TP=1`), 8 slots, int4 KV, the DBlaze-P8 drafter (`--drafter-tree 7 --drafter-tree-wide 23`),
QAT-g256 head via oneDNN, SYCL step graphs, copy lookup. The checkpoint packs are under
`/models/b-line/models`: `W4-g32` (16 GiB), `QAT-g256` (14 GiB), `DBlaze-P8` (5.2 GiB) and
`Vision-Q8` (2.0 GiB, unused — vision is off, the runner passes no vision flag). The ladder caps at
131,072 (`XEN_MAX_CONTEXT`); the runner default is 131,072 too. The server loads and answers at 131,072
(observed 2026-12-26, ~52 ms decode median, ~1.5–1.8k tok/s prefill in the journal), but no
`test:speed` / `test:quality` run has been recorded for it yet, so the coding menu marks it unmeasured.

## Reasoning shape

The fork's Jinja template opens a think block that only the closing tag closes: any `reasoning_effort` field,
and an absent one, leaves `content` empty (observed 2026-12-26). Requests therefore use
`chat_template_kwargs: { enable_thinking: false }` with no effort field — the switch's smoke request
(`smokeFields` in `model--switch.coding.ts`) and the quality harness's `muse` entry both do this.

## Engine

`bun run update:engine:b-line [-- --tag=vX.Y.Z] [-- --check]`, rollback with
`bun run rollback:engine:b-line`. An update saves the live commit and the whole `build/` directory under
`/models/b-line/.cookbook-rollback/<stamp>/`, stops the serving services, checks the tag out and rebuilds
`xenithium-server`, then restarts what was running.

Sources: [nxtlvlyt/b-line](https://github.com/nxtlvlyt/b-line), release notes `RELEASE-NOTES-muse-v1.4.0-rc1.md`.