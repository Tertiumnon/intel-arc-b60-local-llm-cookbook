# Intel Arc B60 Speed Test and Benchmark Results

On November 28, all 15 available image configurations generated a Harry Potter
book/cartoon illustration on the B60. See the [image comparison](./image_generation/TEST.md#harry-potter-bookcartoon-comparison-november-28-2026)
for settings, individual timings, visual observations and the local gallery.

One Intel Arc Pro B60, 24 GB VRAM. Local rows are October–November 2026 measurements;
published model and community rows use other machines or test methods. Values
from different prompts, caches, and runtimes are not head-to-head rankings.
For current commands and saved results, see the [model test README](../scripts/README.md).

The quality suite was corrected after these historical runs: version 2 strengthens
edge cases, supplies the long-task fixtures, and distinguishes truncated answers
and request errors from quality failures. Older scores do not measure the same
checks and should not be compared directly with version 2.
**The sandbox changed on December 15**: the answer and its checks now run in one
`node:vm` realm, so an answer that compares against `Object.prototype` is graded
against the objects the checks build. Before that the two lived in separate realms,
that comparison was always false, and a `deepClone` written that way was recorded as
sharing a nested object. Treat every `deep-clone` failure recorded before December 15
as unverified: the two whose answers are still on disk (December 5 Qwen4 UD-IQ4_XS
and December 15 Qwen4 W4A16) both pass the corrected sandbox.
Version 3 additionally requests explicit sampling settings and can put each
complex task in a long synthetic project context. See the
[comparison protocol](../scripts/README.md#comparing-coding-models). No full
version 3 model sweep was completed when the historical rows below were written.
The November 27–28 partial sweep is recorded below; the automated section is
published only after the whole sweep finishes.
The task suite changed again on December 17 (commit `0fbbe69`): nine tasks —
three verified tasks each in an easy, medium and complex group — replaced the
17-task basic/complex/long set. The arcis section below records the first scores
under the new suite (December 17, 9/9 at 131,072, saved in `test-results/quality/`
but not published as a table row); the December 22 Xenithium row is the first
published one, and its `suiteHash` matches the tree. Rows above that name the
17-task set ran the old suite and are not comparable to it.

<!-- quality-comparison:start -->
## Latest automated complex-model comparison

No completed automated comparison has been published yet. Run
`bun run test:quality:ctx64k:complex:all-models` to update this section.
<!-- quality-comparison:end -->

## Xenithium Qwen4-35B-A3B W4A16 re-measured on the rebuilt image: December 26, 2026

The configuration the switch serves today, and the fastest language path measured on this host; on the
current suite it ties the arcis Qwen4 row at 10/10. The December 22 section below was measured on the
v0.3.1 image; on 2026-12-22 at 16:14 UTC the image was rebuilt from source again, from the head of
PR #96 (`muse-glimmer-1.5-30b`, `e3045f1`) — the build that carried Muse Glimmer support (the Muse
section below). Same checkpoint, same one-card preset, same 131,072 rung, but the new build serves it
from a per-model settings file under a b60-derived profile: 4 slots of 131,072 tokens on a shared
524,288-token KV pool (4.68 GiB on the card per the journal), int8-v4 KV, 6,610 of the 10,240 experts
whole on the card with 2,882 cold experts lent into the pool's free pages, MTP drafting from the
checkpoint's own layer at depth 3, oneDNN prefill GEMMs, and a prefix cache pinning 3.96 GiB of host
memory. Three speed runs followed on 2026-12-25 and 2026-12-26 (saved under
`test-results/qwen4-35b-a3b/`: `2026-12-25T18-05-48-471Z.json`,
`2026-12-25T20-59-40-083Z.json`, `2026-12-26T14-25-27-771Z.json`) and two quality runs on 2026-12-26
(`test-results/quality/2026-12-26T14-25-31-526Z-…json` and
`…2026-12-26T14-52-43-566Z-…json`). The published speed figures are the 2026-12-26 run.

| Configuration | Engine | Weights loaded | Preset (what it adds over the plain unit) | SYCL switches | Decode tok/s | TTFT ms | Prefill tok/s | Quality | Status |
|---|---|---|---|---|---:|---:|---:|---|---|
| xenithium-qwen4-w4a16 at 131,072 (rebuilt image) | Xenithium PR #96 (`e3045f1`), `xenithium:beta` image rebuilt 2026-12-22, Docker | **Wrapzii/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound**, int4 AutoRound, 15.5 GiB of experts on the card | `qwen4-35b-a3b-w4a16` — runner `run-qwen4-35b-a3b-w4a16.sh 131072`, per-model env, 4 slots, MTP depth 3, int8-v4 KV + lending, prefix cache | not applicable; the SYCL switches in `bun run tune:*` belong to llama.cpp | 138.83 | 37.0 | 5,057.2 | 10/10 ×2 (suite v4 at the template default and at `high`) | done |

Three completions after a warm-up, 32 prompt tokens, 256-token output cap. **Decode is the fastest
language path measured on this host and, unlike the section below, it is stable**: per-completion
values of 134.06–147.35 tok/s across the three runs (means 138.83–144.96) against the old image's
263.97–1,464.31, where the mean was carried by one run. Overall throughput is comparable to the old
run's stable band (131.54–144.50 tok/s against 136.53–141.40), so the win is stability and
time-to-first-token, not raw tokens per second. The 256-token cap splits between chain-of-thought and
answer (the saved runs carry 578–762 reasoning characters and 173–372 content characters per
completion), so the decode figures are a reasoning-inclusive generation rate — the same basis as the
arcis rows — and the split the December 22 row left unknown is now visible in the saved artifact. The
2026-12-25 18:05 run used temperature 0.7; the other two left the field out and let the server apply
the model-card default. All three land in the same band, so the spread is not a sampling artifact.

TTFT is 34.2–41.8 ms across the runs (means 35.5–37.0 ms) against 878–1,700 ms on the old image at
the same rung — the prefix-cache snapshots and the oneDNN prefill path are the visible difference in
the journal. Server-side prefill reads 4,284–5,914 tok/s over 1,342–1,347 prompt tokens (published
run: 5,057.2 tok/s over 1,344); the old image read 5,058.5 over the same 1,344-token probe, so
prefill is in the same band and the difference is in time-to-first-token.

**Engine RAM: 897–1,100 MiB peak in the run windows, 5,215–5,239 MiB high-water for the container** —
unchanged from the old image's 5,257 MiB. What moved is where the budget sits: the new build pins
3.96 GiB of host memory for up to 64 prefix-cache snapshots and keeps the 524,288-token KV pool on
the card (4.68 GiB per the journal), with 2,882 cold experts lent into the pool's free pages and read
back in place over PCIe.

**Quality: 10 of 10, twice — the current 10-task suite** (`26b42a0a…`, suite v4; the `complex-sudoku`
task was added after the December 22 rows, which ran the 9-task `e173544b…` set). The same hash as the
arcis rows below, so the scores compose. The 14:25 run predates the reasoning-table fix of 2026-12-26
(commit `0b0b46f`) and records effort `unspecified`: Qwen4's table entry was `null` then, so the
request carried no `reasoning_effort` and the template applied its default — which the verified
template turns out to be the high instruction. The 14:52 run asks for `high` explicitly. The two runs
produce **byte-identical answers on all ten tasks** (17,480 characters at seed 42): the template
default and an explicit `high` agreeing on the wire, not a harness coincidence. Per-task completions
run 129–8,902 tokens; the sudoku task takes 8,902 tokens and 55.8 seconds, and the ten tasks together
finish in 120 seconds at `high`. Version 4, 16,384-token cap, seed 42, temperature 0.5,
`serverContext` 131,072 as the server reports it.

What this is not, yet: a multi-rung measurement. 131,072 is still the only rung measured on this
build, and the 262,144 rung — "still only a plan" on the old image — is unmeasured on the new one.

## Xenithium Qwen4-35B-A3B int4 at 131K: December 22, 2026

The first start and the first measurement of Xenithium on this host. The engine moved to `v0.3.1`, its image was
rebuilt from source, and the installed model is **Wrapzii/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound** (Apache-2.0):
int4 AutoRound experts, 15.5 GiB on the card at TP1, served under the shipped one-card preset with MTP drafting from
the checkpoint's own layer, an int8-v4 KV pool and 4 slots. The 131,072 rung loads, serves and answers; the 262,144
rung is still only a plan. Speed run saved as
`test-results/qwen4-35b-a3b/2026-12-22T10-45-49-467Z.json`, quality pass as
`test-results/quality/2026-12-22T10-46-12-606Z-0c8b1415-82ff-4723-95dd-4348b9c41966.json`.

| Configuration | Engine | Weights loaded | Preset (what it adds over the plain unit) | SYCL switches | Decode tok/s | TTFT ms | Prefill tok/s | Quality | Status |
|---|---|---|---|---|---:|---:|---:|---|---|
| xenithium-qwen4-int4 at 131,072 | Xenithium `v0.3.1`, `xenithium:beta` image, Docker | **Wrapzii/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound**, int4 AutoRound, 15.5 GiB of experts on the card | `qwen4-35b-a3b-w4a16` — runner `run-qwen4-35b-a3b-w4a16.sh 131072`, one-card preset (`XEN_MODEL_ENV=qwen4-35b-a3b`, `XEN_Q38_TP=1`, `XEN_VISION=0`), MTP self-drafting, int8-v4 KV, 4 slots | not applicable; the SYCL switches in `bun run tune:*` belong to llama.cpp | 690.62 | 1,215 | 5,058.5 | 9/9 of the current suite | done |

Three completions after a warm-up, 32 prompt tokens, 256-token output cap, temperature 0.7. The chat template exposes
no verified reasoning level, so requests carried no `reasoning_effort`. The speed tool reads only `reasoning_content`
and captured none on these completions — the arcis speed runs above show the reader does capture thinking when an
engine streams it into that field — while the quality pass below, which also reads the `reasoning` stream field,
captured the template's default thinking on every task. Whether the 256 tokens here included chain-of-thought is
therefore unknown from the saved artifact, and the decode figures carry that ambiguity.

**The decode column is the least stable figure in this table, by a wide margin.** The three measured runs decoded at
263.97, 343.59 and 1,464.31 tok/s; the warm-up reached 298.06. The 690.62 mean is carried by the third run and should
not be read as a steady rate — the overall throughput column is the stable one here: 136.53–141.40 tok/s across the
three runs, 117.13 for the warm-up. Even at its spread this is the fastest decode recorded on this host (the arcis
and xe-serve rows above sit at 114 and 89 tok/s), but one day and one rung is a start, not a ranking. TTFT ran
878–1,700 ms (mean 1,215 ms), an order of magnitude above the 11–15 ms the llama.cpp rows post on short prompts; the
figure has not been characterized further. Prefill came from the server's own prompt timing over 1,344 prompt tokens
(265.7 ms to the first token), 5,058.5 tok/s — the same unstable measure as everywhere else on this host, so it is
recorded, not compared.

**Engine RAM: 917 MiB peak in the run window, 5,257 MiB high-water for the container.** The probe sums `VmRSS` and
`VmHWM` over the `xenithium-` container's processes, so this is the engine's host-side memory; the weights live in
device memory. The idle plan budgets 11.61 GiB of pinned host RAM at this rung; the short test prompts never filled
the KV pool, so the run did not reach that figure and nothing here measures the pinned-expert path under load.

**Quality: 9 of 9 — the first published score of the restructured suite** (arcis scored 9/9 on the same suite and at
the same allocation on December 17; see its section below). Version 4, 16,384-token cap, seed 42, temperature 0.5,
top_p 0.95, top_k 20, no `reasoning_effort` (this chat template has no verified level, so the run collapses to
`unspecified`), `serverContext` 131,072 as the server reports it. 66.0 s of generation; every task reached a verdict
with `finish: stop` — none incomplete, none errored, no repeated-lines flag. The template thinks by default: all nine
completions carried a reasoning split (314–11,144 characters) alongside the answer, in a stream field the speed tool
does not read.

| Group | Result |
|---|---|
| Easy 3 | 3/3 — `sort-unique` 488 tokens, `chunk` 407, `fix-average` 129 |
| Medium 3 | 3/3 — `debounce` 1,316 tokens, `map-limit` 937, `commit-login` 201 |
| Complex 3 | 3/3 — `complex-merge-intervals` 603 tokens, `complex-expression` 2,304, `complex-get-path` 3,952 |

The `suiteHash` (`e173544b…`) matches the tree, verified by recomputing it against the current fixtures; it is not
comparable with any score recorded before the December 17 suite change, including the arcis and xe-serve rows above,
which ran the 17-task set. The two saved arcis runs of December 17 share this hash — 9/9 each at the same 131,072
allocation — so this table and those runs are directly comparable: both engines pass all nine tasks, and the current
suite has no discriminating power between them.

The 32,768, 65,536 and 262,144 rungs are unmeasured — only the 131,072 row above has a number. The top rung keeps
only 2,533 of 10,240 experts on the card and pins 16.59 GiB in host RAM per the idle plan; whether it loads, and
what decode does once the pool fills, is open.

A repeat of the same measurement later that day (speed `2026-12-22T13-48-51-312Z`, quality
`2026-12-22T13-49-01-819Z-88c5f674-5e2b-4f89-b1d3-c0efdfad13ff`) reproduces it: at seed 42 the quality pass returns
**byte-identical outputs** to the 10:46 run — same nine tasks, same per-task token counts, same text and reasoning
(wall-clock differs, 63.8 s against 66.0 s) — so the 9/9 is deterministic, not a lucky sample. The speed repeat
decoded 314.28, 550.94 and 4,081.92 tok/s across its three runs (overall 142.4–152.3 tok/s), widening rather than
narrowing the decode spread above: the instability is a property of this engine and rung, not a one-off.

## Xenithium Muse Glimmer 1.5 30B at 131K: December 22, 2026

The first measurement of the Xenithium Muse Glimmer port — the PR #96 branch (`muse-glimmer-1.5-30b`, `e3045f1`)
the engine moved to the same day. Served with **vision off** (`XEN_VISION=0`): the recipe's 4.45 GiB tower
reservation leaves room for only 10,432 tokens on this card, below the helper's lowest rung, so the tower is the
term that made the first switch refuse. What loads is the [muni501 GPTQ int4 g128 bake](https://huggingface.co/muni501/Muse-Glimmer-1.5-30B-GPTQ-Int4-G128)
(20.8 GiB) with the official DFlash-2 assistant as drafter, one card (`XEN_TP=1`), 8 slots, auto KV pool, prefix
cache. The 131,072 rung loads, serves and answers; the checkpoint's trained length is 1,048,576 but no rung above
131,072 has been started. Speed run saved as `test-results/muse-glimmer/2026-12-22T16-58-32-178Z.json`, quality
pass as `test-results/quality/2026-12-22T16-58-36-300Z-7028197b-bd5c-47f5-b616-f0f0a70a3f7d.json`.

| Configuration | Engine | Weights loaded | Preset (what it adds over the plain unit) | SYCL switches | Decode tok/s | TTFT ms | Prefill tok/s | Quality | Status |
|---|---|---|---|---|---:|---:|---:|---|---|
| muse-glimmer-30b-gptq-int4 at 131,072 | Xenithium PR #96 (`muse-glimmer-1.5-30b`, `e3045f1`), `xenithium:beta` image, Docker | **muni501/Muse-Glimmer-1.5-30B-GPTQ-Int4-G128**, int4 GPTQ g128, 20.8 GiB, plus the DFlash-2 assistant drafter | `muse-glimmer-30b-gptq-int4` — runner `run-muse-glimmer-30b-gptq-int4.sh 131072`, one card (`XEN_TP=1`), **vision off**, 8 slots, auto KV pool, prefix cache, int4 drafter | not applicable; the SYCL switches in `bun run tune:*` belong to llama.cpp | — | — | 1,949.3 | 9/9 of the current suite | done |

**The speed run is not a usable decode measurement for this model with this tool, and the recorded figures show
why.** The speed request carries no reasoning effort (the tool only asks for one under `--no-reasoning`), so
Muse's Jinja template applies its default — `xhigh` — and the model thinks in `to=self` blocks. The 256-token cap
is consumed entirely by that thinking before any answer arrives, and the tool reads only `content` and
`reasoning_content`, neither of which Muse's `to=self` blocks populate, so it captured no output: `content` and
`reasoning` come back empty, `firstTokenAt` never fires, `ttftMs` collapses to the whole-request time, and
`genMs = max(totalMs − ttftMs, 1)` floors at 1 ms. The recorded decode of **256,000 tok/s is that floor (256
tokens ÷ 1 ms), not a rate**, and the recorded TTFT of 3,264 ms is the full request time, not time-to-first-token.
The one solid figure is prefill: **1,949.3 tok/s** over 1,399 prompt tokens from the server's own prompt timing
(717.7 ms). A decode figure this model can give needs either a larger cap or an explicit low effort — the quality
run below uses 16,384 tokens and passes, and the switch's own smoke check now sends `reasoning_effort: "low"` for
this entry (see [setup.md §8](./setup.md#8-xenithium-experimental)).

**Quality: 9 of 9 — another published score of the restructured suite** (the Xenithium Qwen4 row above is the
first; arcis also scored 9/9 on December 17). Version 4, 16,384-token cap, seed 42, temperature 0.5, top_p 0.95,
top_k 20, no `reasoning_effort` — the quality harness has no verified level for `muse-glimmer` yet, so every task
runs once at the template default — `serverContext` 131,072 as the server reports it. 175.7 s of generation across
the nine tasks; every task reached a verdict with `finish: stop`, none incomplete, none errored, no repeated-lines
flag. The template thinks by default: all nine completions carried a reasoning split (1,901–13,334 characters)
alongside the answer, in a stream field the speed tool does not read.

| Group | Result |
|---|---|
| Easy 3 | 3/3 — `sort-unique` 737 tokens, `chunk` 937, `fix-average` 504 |
| Medium 3 | 3/3 — `debounce` 1,273 tokens, `map-limit` 1,751, `commit-login` 588 |
| Complex 3 | 3/3 — `complex-merge-intervals` 1,099 tokens, `complex-expression` 3,784, `complex-get-path` 3,313 |

The `suiteHash` (`e173544b…`) matches the tree, so this is directly comparable with the Xenithium Qwen4 and arcis
9/9 rows: all three engines pass all nine tasks at the same allocation, and the current suite has no discriminating
power between them. Muse answers more verbosely than Qwen4 on most tasks (its completions run longer on seven of
the nine), consistent with the `xhigh` default thinking the Qwen4 template does not apply.

Only the 131,072 rung has a number; 32,768, 65,536 and the trained 1,048,576 are unmeasured. With vision off the
131,072 KV (1.79 GiB) fit the 5.47 GiB the load leaves free, but nothing above this rung has been started, and the
vision tower — the term that made 131,072 refuse with it on — is off here, so the fit at higher rungs with vision
back remains open.

### Re-measured on the rebuilt image: December 24–26, 2026

The speed tool now runs at the recommended settings and captures the reasoning stream, so the caveat
above no longer holds. Seven of the nine saved speed runs (`test-results/muse-glimmer/`, all but the
2026-12-22 16:58 and 2026-12-24 17:03 artifacts) read 75.71–83.82 tok/s decode and 160–164 ms TTFT
across 2026-12-24, 2026-12-25 and 2026-12-26 — the three 2026-12-26 runs
(`2026-12-26T12-39-23-331Z.json`, `2026-12-26T13-06-08-869Z.json`,
`2026-12-26T13-58-21-663Z.json`) read 75.71–80.33 tok/s. `bun run test:quality` on the current suite
(`26b42a0a…`, suite v4) passes 20 of 20 at `low` and `medium` (the 12:39 run,
`test-results/quality/2026-12-26T12-39-35-762Z-…json`) and 10 of 10 at `high` (the 13:58 run,
`test-results/quality/2026-12-26T13-58-26-888Z-…json`), so `low`, `medium` and `high` all pass on
this engine. `xhigh` is accepted by the template but its default shape makes thinking run away on
complex-sudoku (33,953 reasoning characters, no answer; verified 2026-12-25), so no suite run asks
for it. The December 22 16:58 speed run's 256,000 tok/s prefill remains an artifact and is not
republished.

## arcis Muse Glimmer 1.5 30B INT4 at 131K with the DFlash-2 drafter: December 26, 2026

The same checkpoint as the xe-serve Muse row, on the arcis engine, with the drafter it was missing. Wired
2026-12-25 with `--spec off` and no drafter in the HF cache, Muse decoded at 25.5 tok/s while the journal said
"speculative decoding off"; the drafter (`meta-models/Muse-Glimmer-1.5-30B-INT4-assistant`, 1.7 GB) was downloaded
2026-12-26, the runner flipped to `--spec auto`, the engine moved to 1.14.1, and the preset switch that followed
ran at 131,072. Three speed runs followed (09:42, 09:45, 10:00 UTC), three
completions after a warm-up each, 256-token output cap, the checkpoint's own sampling (`temperature 1.0, top_p 0.95,
top_k 64`), reasoning on and counted in the throughput. The published figures are the clean 10:00 run,
`test-results/meta-models_Muse-Glimmer-1.5-30B-INT4/2026-12-26T10-00-59-615Z.json`; the 09:42 run agrees (decode
77.38, TTFT 80.9 ms).

| Configuration | Engine | Weights loaded | Preset (what it adds over the plain unit) | SYCL switches | Decode tok/s | TTFT ms | Prefill tok/s | Quality | Status |
|---|---|---|---|---|---:|---:|---:|---|---|
| arcis-muse-glimmer-30b-int4 at 131,072 | urakozz/intel-arc-inference-server `1.14.1`, Docker, hand-written Level Zero kernels | **meta-models/Muse-Glimmer-1.5-30B-INT4**, INT4 QAT, 13.38 GiB, plus the 1.7 GB DFlash-2 assistant drafter | `muse-glimmer-arcis` — runner `run-muse-glimmer-30b-int4.sh 131072`, `--parallel 1 --spec auto --max-len 131072`, **no `--kv-cache`** (Muse refuses it), vision off | none; the SYCL switches in `bun run tune:*` belong to llama.cpp | 78.78 | 77.6 | 1,328.0 | 20/20 | done |

Across the three speed runs the decode averages are 77.35–78.78 tok/s and prefill 1,250–1,328 tok/s over ~1,402
prompt tokens. **The 09:45 run's TTFT column (28,991 and 21,019 ms on its first two completions) is a queueing
artifact, not prefill cost**: `--parallel 1` serialises, a concurrent request held the slot, and the journal breaks
both down as "parse and queue" with prefill 0.0 on a cached prompt; its third completion read 63 ms. Idle small-prompt
TTFT in the journal is 0.20–0.23 s. Decode is 3.1× the 25.5 tok/s this host read under `--spec off` and in line with
the 76–86 tok/s xe-serve reads on the same checkpoint plus drafter.

**Quality: 20 of 20 in all four runs** (09:42, 09:47, 10:01, 10:11 UTC) — the suite v4 (`26b42a0a…`) 10-task set at
`low` (10/10) and `medium` (10/10), at 131,072, saved under `test-results/quality/`. That hash is the tree's, so
these rows are comparable with the December 22 Xenithium rows above; they are **not** comparable with the 14/17
figure in the December 15 arcis section below, which ran the old 17-task suite. A fifth run at 14:07 UTC asks
for `high` effort and passes 10 of 10 on the same hash
(`test-results/quality/2026-12-26T14-07-34-060Z-8b017e8e-cbc2-48a8-99ac-be9d8423be4b.json`), so `low`,
`medium` and `high` all pass on arcis.

## arcis Qwen4-35B W4A16 re-measured on 1.14.1: December 26, 2026

The engine moved 1.14.0 → 1.14.1 on 2026-12-26 (the same move that carried the Muse drafter above), and Qwen4 was
re-measured the same morning to show the move cost nothing. Two speed runs: decode averages 114.48 and 116.10 tok/s
with TTFT 8.5–10.4 ms and prefill 2,987.8 / 3,547.3 tok/s — against 114.06 tok/s on 1.9.1 in the December 15 row
below. Three quality runs (09:06, 09:13, 09:20 UTC), 10 of 10 each on suite v4 (`26b42a0a…`) at 131,072 with the
effort unspecified, which is comparable with the December 22 rows above and not with the 14/17 old-suite figure.
Saved under `test-results/urakozz_Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ/` and `test-results/quality/`.

| Configuration | Engine | Weights loaded | Preset (what it adds over the plain unit) | SYCL switches | Decode tok/s | TTFT ms | Prefill tok/s | Quality | Status |
|---|---|---|---|---|---:|---:|---:|---|---|
| arcis-qwen4-w4a16 at 131,072, engine 1.14.1 | urakozz/intel-arc-inference-server `1.14.1`, Docker, hand-written Level Zero kernels | **urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ**, int4 g64 AutoRound, 19.5 GB of weights plus the 20.8 GB `ple-int8` n-gram table | `qwen4-arcis` — runner `run-qwen4-35b-w4a16.sh 131072`, `--parallel 1 --spec off --max-len 131072`, `--kv-cache int8` | none; the SYCL switches in `bun run tune:*` belong to llama.cpp | 116.10 | 8.5 | 3,547.3 | 10/10 ×3 | done |

Published figures are the 08:53 run (the 08:48 run read 114.48 tok/s, TTFT 10.4 ms, prefill 2,987.8). Per-run
spread inside the published run is inside the December 15 row's 112–115 band, so this is parity, not a gain.

## arcis Qwen4-35B W4A16 at 131K: December 15, 2026

The first measurement of [urakozz/intel-arc-inference-server](https://github.com/urakozz/intel-arc-inference-server) on
this host, and the answer to the question the install left open: **the 131,072 rung loads on 22.71 GiB beside 19.5 GB
of weights**, with the engine running the B65's kernels under `ALLOW_B60_EXPERIMENT=1`. Three completions after a
warm-up, 256-token output cap, temperature 0.7, reasoning **on** and counted in the throughput. Saved as
`test-results/urakozz_Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ/2026-12-15T15-42-09-870Z.json`.

| Configuration | Engine | Weights loaded | Preset (what it adds over the plain unit) | SYCL switches | Decode tok/s | TTFT ms | Prefill tok/s | Quality | Status |
|---|---|---|---|---|---:|---:|---:|---|---|
| arcis-qwen4-w4a16 at 131,072 | urakozz/intel-arc-inference-server `1.9.1`, Docker, hand-written Level Zero kernels | **urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ**, int4 g64 AutoRound, 19.5 GB of weights plus the 20.8 GB `ple-int8` n-gram table | `qwen4-arcis` — runner `run-qwen4-35b-w4a16.sh 131072`, `--parallel 1 --spec off --max-len 131072`, `ALLOW_B60_EXPERIMENT=1` | none; the SYCL switches in `bun run tune:*` belong to llama.cpp | 114.06 | 14 | 4,326.8 | 14/17 | done |

Per-run spread: decode 112.09–115.22 tok/s, TTFT 12–17 ms, overall throughput 111.52–114.53 tok/s; the warm-up reached
114.09 tok/s. Each measured run sent 32 prompt tokens and came back with 256 completion tokens of which 97–252 were
reasoning tokens, so the reported throughput includes chain-of-thought. Prefill came from the server's own prompt
timing over 1,343 prompt tokens (334 ms to the first token); it stays unreported as a comparison because the same
figure has ranged from 28.1 to 5,899.9 tok/s across engines on this host.

**Do not compare this row with the December 14 or the 131K xe-serve row.** A different engine, different weights and a
different reasoning setting are all in play: this ran with reasoning **on**, the 131,072 xe-serve row with it **off**.
What it does establish is that the planner accepts the top rung on this card and that the engine serves OpenAI-shaped
`/v1` at 114 tok/s on a 35B-A3B MoE.

**Engine RAM: 928 MiB peak in the run window, 4,779 MiB high-water for the container.** The probe sums `VmRSS` over the
`arcis` container's cgroup, so this is the engine's host-side memory: the weights live in device memory and the 20.8 GB
n-gram table is mapped rather than resident. The high-water mark is the kernel's own `memory.peak` for the container's
lifetime, so it covers the load, not just the three completions.

**Quality, first full pass against this engine: 14 of 17 tasks**, saved as
`test-results/quality/2026-12-15T16-46-59-229Z-a7c070d5-6734-47cc-bd70-d0b7db9384b8.json`. Version 3, 16,384-token cap,
seed 42, temperature 0.5, top_p 0.95, top_k 20, no `reasoning_effort` (this chat template has no verified level, so the
run collapses to `unspecified`). 240.7 s of generation, and every task reached a verdict: no incomplete row, no error.

This run predates two changes to the task suite: the prompts now ask for TypeScript and the fixtures are `.ts`, and the
sandbox runs Bun instead of Node, so the answers are imported as they are rather than transpiled on the client. Its
`suiteHash` covers the old prompts and fixtures, so it matches nothing in the tree and is not comparable to a future run.
Re-measure before quoting it against anything recorded after the switch. The 15 code tasks were re-verified against the
server with reference answers under the new sandbox: 15 pass, 0 fail.

| Group | Result |
|---|---|
| Basic 10 | 10/10 |
| Complex 5 | 3/5 — `complex-topo-sort` and `complex-get-path` failed, `complex-ttl-cache` passed at 9,714 tokens |
| Long 2 | 1/2 — both ran; `long-shipping` failed on an unresolvable import |

The three failures are answer defects, not grader errors. `complex-topo-sort` reads `deps[task] || []` and picks up
`Object.prototype.toString` for a dependency named `toString`. `complex-get-path` returns the default for any path
ending in `[n]`. `long-shipping` is arithmetically correct — it throws the right `RangeError` and matches every expected
cost — but it opens with `import { CURRENT_SHIPPING } from './table.js'`, a file the shown code base does not contain,
so the sandbox cannot link it. The two long tasks needed the probe measurement described in
[scripts/README.md](../scripts/README.md#testmodelquality): arcis exposes no `/tokenize`, so the padding is walked onto
the 30,000-token target with one-token completions and the engine's own `usage.prompt_tokens` (29,999 and 29,995).

The run cited above is the one after `repeatedLines` stopped counting short lines. The earlier file from the same day,
`2026-12-15T16-16-42-535Z-cee3baba-52e1-409f-8d09-270132058961.json`, carries `repeatedLines: true` on `complex-ttl-cache`
and `complex-get-path` because `} else {`, `return this;` and a closing fence repeat eight times in ordinary code;
the current rule raises no flag on any task in either run.

The 32,768 and 65,536 rungs are still unmeasured — only the 131,072 row above has a number. Compared with
`qwen4-xeserve`'s 6/10 basic, this engine's 10/10 is the better basic score, but the two rows differ in engine, weights
and reasoning setting, so read it as "the top rung serves and answers", not as a ranking.

### Suite version 4, the same engine: December 15, 2026

**16 of 17**, saved as `test-results/quality/2026-12-15T18-20-19-443Z-3c94af8f-e0f1-4c21-82b1-325f730dd3c4.json`.
Version 4, 16,384-token cap, seed 42, temperature 0.5, top_p 0.95, top_k 20, no `reasoning_effort`, 30,000-token long
prompt target. 235.6 s of generation; no incomplete row, no error.

| Group | Result |
|---|---|
| Basic 10 | 10/10 |
| Complex 5 | 4/5 — `complex-ttl-cache` failed |
| Long 2 | 2/2 — `long-discount` 30,000 prompt tokens, `long-shipping` 29,999 |

This is the first run whose `suiteHash` matches the tree: the prompts ask for TypeScript, the fixtures are `.ts`, and
the sandbox runs Bun. The two long tasks now reach a verdict, which the version 3 run could not — arcis exposes no
`/tokenize`, so the padding is walked onto the target with one-token completions and the engine's own
`usage.prompt_tokens`. That walk previously gave up after three passes and blamed the context; it now runs six and
lands on the target.

The single failure is an answer defect. `complex-ttl-cache` keeps a `liveCount` alongside the entry map, and its
`pruneExpired()` removes expired entries from the map without decrementing the counter, so `size` returns the stale
`liveCount` — 2 instead of 0 once every entry has expired. Reproduced against the recorded answer: `has('b')`,
`get('a')` and `get('c')` are all correct, then `size` reports 2 where the contract asks for 0.

### The default now fills the allocation: December 15, 2026

The same engine with the default prompt target derived from the server's allocation instead of a fixed 30,000: on the
131,072 rung the long tasks now run at 109,413 and 114,425 prompt tokens, close to filling the allocation the server
reports. 16 of 17, the same single failure (`complex-ttl-cache`, the `liveCount` defect above), 0 incomplete, 0 error.
Reproduced across two runs the same day with identical per-task token counts:
`test-results/quality/2026-12-15T18-45-56-523Z-023ef212-66ab-4f0a-b6c3-9a5e4a0873b6.json` and
`test-results/quality/2026-12-15T19-07-36-312Z-18221db9-0ba6-4c04-8d69-87173ef03bdf.json`. The suite version is
still 4 — the default is an option, not part of the suite hash.

The measure path needed a fix for this. The filler's token density rises with length, so the rate estimated from a
small sample understates it and the first probe can exceed the server's context; the engine answers such a request
with a 400 rather than a count, so the walk never got to correct itself. The estimate now starts at half the target
and grows, and a probe the engine refuses is shrunk and retried.

### The loop cut and the restructured suite: December 16–17, 2026

The sampling-penalty experiment of December 16, 2026 left four saved runs that are not published as table rows and
are recorded here because they are the measurement behind the loop story, and because three of them ran at the 262,144
allocation. `presence_penalty` and `frequency_penalty` at 0.3 (seed 42, old 17-task suite) turned the December 15
baseline green runs red on this engine: `debounce` ran away to 12,362 completion tokens with no answer
(`finish: length`, identical across two runs —
`test-results/quality/2026-12-16T16-21-20-559Z-09c044ee-3866-4b1c-ab46-c1c9d60f59ce.json` and
`2026-12-16T16-36-02-135Z-b27d0c2a-6a37-4f77-9b2d-04c06adfed44.json`), `parse-query` produced code that did not
compile (fail at 2,796 tokens in the first run), and none of the three penalty attempts completed the suite: the
first stopped in `deep-clone`, the second in `parse-query`, and a third at 131,072 in `debounce`
(`2026-12-16T16-40-40-382Z-7b28ecb9-f90c-4641-bbcf-9c4453c17030.json`).
At penalties 0 the same tasks passed
(`test-results/quality/2026-12-16T16-53-40-645Z-6dc8a52b-759d-4f5d-8e9f-beb2973d79da.json`: 14/17 on the old suite
at the 262,144 allocation — `debounce` 2,068 tokens, `parse-query` 2,567, both long tasks filling the allocation at
235,775 and 245,497 prompt tokens; failures `commit-rename`, `complex-ttl-cache`, `complex-topo-sort`). Penalties are
not the answer to the repetition loops; the per-request `thinking_budget_tokens` cut is, and the journal evidence
behind it is in
[code_generation/INSTALL.md](./code_generation/INSTALL.md#intel-arc-inference-server-arcis-experimental-on-this-card).
The 262,144 allocation also shows the top rung loads and serves on this engine; it has no speed measurement.

On December 17, 2026 the restructured nine-task suite ran at 131,072, twice: **9 of 9**, penalties 0, no
`reasoning_effort`, identical per-task token counts across the two runs (deterministic at seed 42):
`test-results/quality/2026-12-17T19-59-16-079Z-6ccdfba3-0717-4e2d-9957-19606215e1e2.json` and
`2026-12-17T20-07-44-203Z-cfa7a6c2-219c-4a93-aa09-f4f347ac373c.json`. These are the first scores under the new
suite; they share the `suiteHash` (`e173544b…`) with the Xenithium row above, which also scores 9/9.

## xe-serve Qwen4-35B EXL3 at 131K: December 15, 2026

The 131,072 rung, measured the way `qwen4-baseline` was measured: three completions after a warm-up, 256-token output
cap, temperature 0.7, reasoning **off** (`--no-reasoning`), then a version 3 basic quality pass. Saved as
`test-results/qwen4-35b-exl3-3.65/2026-12-15T14-38-19-337Z.json` and
`test-results/quality/2026-12-15T14-43-49-104Z-246f951b-b0ac-4922-9d35-d0aa49f545de.json`.

| Configuration | Engine | Weights loaded | Preset (what it adds over the plain unit) | SYCL switches | Decode tok/s | TTFT ms | Prefill tok/s | Quality | Status |
|---|---|---|---|---|---:|---:|---:|---|---|
| xeserve-qwen4-exl3 at 131,072 | xe-serve `v0.15.0-rc.4`, native Level Zero build | **turboderp/Qwen4-35B-A3B-exl3**, revision `3.65bpw_h5_ng8`, 15.33 GiB, plus a prompt-lookup n-gram table | `qwen4-xeserve` — runner `run-qwen4-35b-exl3-3.65.sh 131072`, `--kv-quant int8 --max-concurrent 1 --ngram-table /models/xe-serve/ple/ngram_lm4_row128.bin` | none; the SYCL switches in `bun run tune:*` belong to llama.cpp | 89.10 | 51 | 5899.9 | 6/10 basic | done |

Per-run spread: decode 86.11–91.29 tok/s, TTFT 43–64 ms, overall throughput 83.30–89.30 tok/s; the warm-up reached
85.15 tok/s. Prefill came from the server's own prompt timing over 1,344 prompt tokens, and it is the least stable
figure here (the same preset has measured 28.1, 894.9, 3,975.1 and now 5,899.9 tok/s), so it is not compared with
anything.

**Engine RAM, first time measured for this engine: 9,316 MiB peak, 9,954 MiB high-water mark.** The probe now reads
every process of the active engine unit, so this is xe-serve at 131,072, not the unrelated `llama-embed` container the
old probe matched. It is about three times the ~3.0 GiB the same engine idled at on the 65,536 rung: the prefix cache
budget and the pinned experts grow with the allocation.

**Quality is 6 of 10**, not the 9 of 10 `qwen4-baseline` scores. The four failures are `parse-query`, `deep-clone`,
`commit-login` and `commit-rename`. The `deep-clone` verdict is unverified — see the sandbox note at the top of this
page — while the other three stand. This is a different engine *and* different weights from `qwen4-baseline` (EXL3
3.65 bpw against UD-IQ4_XS), so the gap is not attributable to the engine alone; both ran at 131,072 with reasoning
off and the same version 3 basic group, which is what makes the two rows comparable at all.

Decode throughput did not fall between the rungs — 88.40 tok/s at 65,536 with reasoning on, 89.10 tok/s at 131,072
with reasoning off — so the extra context costs memory, not speed, on this engine.

## xe-serve Qwen4-35B EXL3 at 64K: December 15, 2026

First run of xe-serve on this host, and the first row here that is neither llama.cpp nor Strata. `bun run
test:speed` against the served endpoint: three measured completions after a warm-up, 256-token output cap,
temperature 0.7 and the same prompt as the December 14 rows. Saved as
`test-results/qwen4-35b-exl3-3.65/2026-12-15T12-17-18-087Z.json`.

| Configuration | Engine | Weights loaded | Preset (what it adds over the plain unit) | SYCL switches | Decode tok/s | TTFT ms | Prefill tok/s | Quality | Status |
|---|---|---|---|---|---:|---:|---:|---|---|
| xeserve-qwen4-exl3 | xe-serve `v0.15.0-rc.4`, native Level Zero build | **turboderp/Qwen4-35B-A3B-exl3**, revision `3.65bpw_h5_ng8`, 15.33 GiB, plus a prompt-lookup n-gram table | `qwen4-xeserve:ctx64k` — runner `run-qwen4-35b-exl3-3.65.sh 65536`, `--kv-quant int8 --max-concurrent 1 --ngram-table /models/xe-serve/ple/ngram_lm4_row128.bin` | none; the SYCL switches in `bun run tune:*` belong to llama.cpp | 88.40 | 57 | 3975.1 | — | done |

Per-run spread: decode 87.84–88.83 tok/s, TTFT 52–68 ms, overall throughput 85.82–87.26 tok/s; the warm-up reached
86.29 tok/s. `completion_tokens_details.reasoning_tokens` is absent, so the run's 256 tokens include chain-of-thought
with no split reported.

**Do not compare this row with the December 14 table.** Four things change at once: the engine (a Level Zero server
instead of llama.cpp SYCL), the weights (EXL3 3.65 bpw instead of UD-IQ4_XS), the reasoning setting (this speed test ran
with reasoning **on**; every llama.cpp row was measured with `--no-reasoning`) and the rung (**65,536** allocated
context, not 131,072). Its 88.40 tok/s is not "+40% over `qwen4-baseline`", and it is not a measurement of the
131,072 rung at all.

**Engine RAM was not measured for this row.** The probe sampled `pgrep -x llama-server`, which at the time matched the
unrelated `llama-embed` container, so the 1,581 MiB recorded in that JSON belongs to a process that was not serving the
model. The probe now reads every process of the active engine unit (`scripts/model--test/model--test.memory.ts`); idle
xe-serve then measured about 3.0 GiB RSS with a 3.4 GiB high-water mark, but that is not a per-run figure and is not
claimed here. The same engine at 131,072 measured 9,316 MiB peak on the same evening — see the section above.

What a clean comparison needs, and what `xeserve-qwen4-exl3` in
[benchmark--suite/benchmark--suite.matrix.yml](../profiles/benchmark--suite.matrix.yml) now measures in one step: switch to
`qwen4-xeserve` (131,072), re-run the speed test with `--no-reasoning`, and add a version 3 basic pass for the quality
cell. That has been done; the row is [above](#xe-serve-qwen4-35b-exl3-at-131k-december-15-2026).

## Qwen4 vs Terse Coder at 131K: December 14, 2026

One evening, one B60, nine configurations from a single `bun run suite` run
(`test-results/suite/2026-12-14T19-52-58-330Z/results.md`, with its plan and raw run lines beside it). This is the
first measurement of Qwen4-35B-A3B on this host and the first head-to-head of the two language models the server still
holds. Every row ran at **131,072 allocated context**, q8_0 KV cache, one slot, batch 512 / ubatch 128, reasoning off,
temperature 0.7 and a 256-token output cap for speed; three measured completions after a warm-up, then one
~1,330-token prefill probe. The quality pass used the version 3 basic group: ten tasks, 8,192-token cap, seed 42,
temperature 0.5, top_p 0.95, top_k 20.

Engines at the time of the run, from the suite's own version snapshots: llama.cpp image built 2026-12-14 (newest
upstream v1.1.1), Strata app + source v0.2.31 with Control 0.1.80, inkling2 engine 0.1.73 and q4_lite 0.1.74,
Xenithium source at `origin/master` `58d83c2`. Xenithium was not measured; its engine image was not rebuilt.

The eight `llama.cpp` rows all load the same files and differ only in flags or environment; the last row is a
different engine *and* a different quantisation, which is stated in its own cells.

| Configuration | Engine | Weights loaded | Preset (what it adds over the plain unit) | SYCL switches | Decode tok/s | TTFT ms | Prefill tok/s | Quality | Status |
|---|---|---|---|---|---:|---:|---:|---|---|
| terse-baseline | llama.cpp SYCL, Docker image built 2026-12-14 | Signal Terse Coder i1-Q4_K_M (`/models/gguf`, 16.8 GB) | `terse` — MTP draft on, no profile | none | 37.39 | 152 | 264.8 | — | done |
| qwen4-baseline | llama.cpp SYCL, same image | Qwen4-35B-A3B UD-IQ4_XS (Unsloth, two shards) | `qwen4-35b` — MTP off, profile `qwen4`: `--load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU` | none | 63.02 | 69 | 28.1 | 9/10 basic | done |
| qwen4-mtp | llama.cpp SYCL, same image | same UD-IQ4_XS shards | `qwen4-35b-mtp` — baseline plus `--spec-type draft-mtp --spec-draft-n-max 1` | none | 65.61 | 98 | 414.4 | — | done |
| qwen4-moe-cache | llama.cpp SYCL, same image | same UD-IQ4_XS shards | `qwen4-35b-moe` — profile `qwen4-moe-cache`, i.e. baseline plus `--moe-cache-mib 4096` | none | 64.11 | 69 | 28.3 | — | done |
| qwen4-sparsefa | llama.cpp SYCL, same image | same UD-IQ4_XS shards | `qwen4-35b`, the baseline | `GGML_SYCL_SPARSE_FA=1` | 63.74 | 70 | 28.3 | — | done |
| qwen4-mmid | llama.cpp SYCL, same image | same UD-IQ4_XS shards | `qwen4-35b`, the baseline | `GGML_SYCL_MMID_SCHED=3` | 63.72 | 92 | 894.9 | — | done |
| qwen4-gather-off | llama.cpp SYCL, same image | same UD-IQ4_XS shards | `qwen4-35b`, the baseline | `GGML_SYCL_XMX_GATHER_TYPES=0` | 63.89 | 86 | 891.6 | — | done |
| qwen4-esimd-off | llama.cpp SYCL, same image | same UD-IQ4_XS shards | `qwen4-35b`, the baseline | `GGML_SYCL_ENABLE_XMX_ESIMD=0` | 61.74 | 91 | 872.9 | — | done |
| strata-qwen4-baseline | Strata v0.2.31, native SYCL `strata-q4-lite` engine 0.1.74 (no Docker) | **Strata Qwen4 UD-Q4_K_XL**, a different quantisation of the same model | runner `qwen4-ud-q4_k_xl-ctx131072`, config `--max-context 131072` | not applicable | 54.79 | 81 | 1225.9 | — | done |

Preset names are the keys in [scripts/model--switch/model--switch.preset.yml](../scripts/model--switch/model--switch.preset.yml); an unprefixed
name is the 131,072 rung. `bun run switch --preset=<name>` reproduces any llama.cpp row, and
`bun run switch --service=strata --model=qwen4:UD-Q4_K_XL --context=131072` reproduces the last one.

The Strata row is **not** a like-for-like engine test: it serves UD-Q4_K_XL while the llama.cpp rows serve UD-IQ4_XS, so
its 54.79 tok/s folds the engine, the quant and the runtime together. A clean engine comparison needs the same quant on
both.

**Decode tok/s is the comparable column.** An earlier run of the same suite measured Terse Coder at 35.18 and Qwen4
baseline at 62.82 tok/s, so repeat rows for one configuration agree within about 2 tok/s; that spread is the size of a
real difference here.

**Do not compare the prefill column across rows.** The same Qwen4 preset produced 28.1 and 894.9 tok/s in two different
rows: the probe measures about 1,330 tokens once per speed test, and whether it pays for reading model weights back is
not controlled by this suite. It tracks how recently that model's file was touched, not the switches under test. Treat
prefill as unmeasured until the runner forces a cold state per row.

### What the SYCL switches did

Nothing measurable except one regression. Sparse flash-attention, the device-side MoE schedule at 3, and clearing the
XMX gather-type bits all landed within 1% of the baseline decode (63.0 tok/s), i.e. inside the repeat spread. Turning
`GGML_SYCL_ENABLE_XMX_ESIMD` **off** cost about 2% (61.74), which says the upstream default should stay on. These are
one run each at one context, so a switch that matters only for very long prompts or a different quant is not ruled out —
just no reason to change a default today.

### Quality

Only `qwen4-baseline` had a quality pass in this matrix, recorded as **9/10 basic tasks** with `deep-clone` failing.
That verdict is not trustworthy: the sandbox compared `Object.prototype` across two realms until December 15, and the
one Qwen4 `deepClone` answer of this suite still on disk (December 5, same UD-IQ4_XS shards) passes the corrected
sandbox. Re-run the basic group to settle it. The MTP, MoE-cache, switch and Strata rows carry no quality data, so
this run does not show whether the draft head or the expert cache changes answers. Terse Coder's basic scores above
come from November runs with an older script version and are not part of this comparison. No complex or long task was
run against Qwen4 at any context.

## Strata 0.2.23 update validation: November 28, 2026

The Qwen SYCL engine 0.1.70 was built from `4560d0379` for the single B60's
`bmg-g21` target with zero build errors. The first baseline used the existing
Coder IQ1_M weights, **before** the replacement first shard was downloaded.
The old first shard's SHA-256 is
`e11083ba855e7666b48ea3f2db6a9c3a20c18751a012cc24f948de91b7087fad`;
the current catalog expects `bfa3644db4adfff072fc946c20994f2909d2cf89879d83f80a4c811d4016c211`.
The shared second shard matches the current catalog. Earlier Coder results
therefore do not evaluate the replacement shard.

At 57,344 allocated context, `bun run test:speed qwen3.8-flash-next-coder-iq1_m
--no-reasoning` measured 34.40 tok/s mean generation and 180 ms mean TTFT
(three short coding replies, 24–51 output tokens, after warm-up; temperature
0.7, output cap 256). Downloads were running concurrently. The saved result
is `test-results/qwen3.8-flash-next-coder-iq1_m/2026-11-28T08-37-20-474Z.json`.

The version 3 five-task quality baseline requested low effort, a 40,960-token
input target and an 8,192-token output cap: **0 passed, 2 failed, 3 request
errors**. Topological sorting failed with a non-iterable dependency error;
path lookup failed the hyphen-key check. The TTL request disconnected after
about 180 seconds; expression and interval tasks also had request/token-count
errors. Their missing answers have no quality verdict. The cause of the
disconnect is unconfirmed. Raw run:
`test-results/quality/2026-11-28T08-37-22-030Z-c5d17dcc-a59d-4b31-9e8b-568a1481b548.json`
(gitignored). This baseline does not validate the updated Coder weights or
Inkling, and does not establish a quality improvement from the engine update.

Inkling-2-Mini SQ-20 subsequently loaded on the B60 at 57,344 context. A
single measured short coding response after warm-up, reasoning off, temperature
0.7 and a 256-token cap, generated 135 tokens at 22.85 tok/s with 471 ms TTFT.
This smoke test is not a coding-quality evaluation; the NVIDIA download was
running concurrently. The current Coder replacement shard was verified and
packed separately; its quality has not yet been evaluated.

The replacement Coder shard then loaded at 57,344 context and answered the
same short speed-test prompt at 39.37 tok/s and 290 ms TTFT in one measured
run after warm-up (34 output tokens, reasoning off, cap 256, temperature 0.7).
One sample is insufficient to establish a speed or quality improvement.

## Partial 57K complex sweep: November 27–28, 2026

The saved version 3 sweep contains 12 finished configurations (60 requests),
with Dirk MTP on still marked `running` at the first task. `completedAt` is
empty: this is a saved snapshot, not evidence that the process is still live.
Later configurations have no results in this sweep. The source is
`test-results/quality/comparison-2026-11-27T22-33-14-948Z-9f539067-c1ea-4f27-8561-8eb8caf215dc.json`
and its individual run files (gitignored).

All 12 runs report 57,344 allocated context and the same suite hash. Each used
five complex tasks padded with synthetic project context to a 40,960-token
target, low requested reasoning and an 8,192-token output cap. Requested
sampling: temperature 0.5, top-p 0.95, top-k 20, min-p 0, repetition penalty 1,
presence/frequency penalties 0, seed 42. Actual input counts are below.
These are single samples per task; this sweep does not evaluate basic tasks,
the pricing/shipping tasks, or real agent projects.

| Model | Approach | Pass | Fail | Incomplete | Actual input tokens | Total seconds |
|---|---|---:|---:|---:|---:|---:|
| Flash-Next Coder IQ1_M | Strata | 3 | 2 | 0 | 40,960 | 521.1 |
| Flash-Next IQ2_XS | Strata | 3 | 2 | 0 | 40,946–40,948 | 497.5 |
| Qwen3.8 UD-Q4_K_M | arc-lab DFlash2 | 4 | 1 | 0 | 40,999–41,000 | 1,155.8 |
| Signal Terse i1-Q4_K_M | llama.cpp, MTP on | 3 | 2 | 0 | 40,999–41,000 | 1,368.5 |
| Signal Terse i1-Q4_K_M | llama.cpp, MTP off | 2 | 3 | 0 | 40,999–41,000 | 1,646.0 |
| Qwen3.6 IQ4_XS | llama.cpp, MTP on | 4 | 0 | 1 | 40,969–40,970 | 3,656.1 |
| Qwen3.6 IQ4_XS | llama.cpp, MTP off | 3 | 0 | 2 | 40,969–40,970 | 4,930.6 |
| Qwen3.8 IQ3_M (pearsonkyle) | llama.cpp, MTP on | **5** | **0** | **0** | 40,999–41,000 | 4,092.0 |
| Qwen3.8 IQ3_M (pearsonkyle) | llama.cpp, MTP off | 4 | 1 | 0 | 40,999–41,000 | 4,568.8 |
| Qwen3.8 UD-Q4_K_M | llama.cpp, MTP off | 4 | 1 | 0 | 40,999–41,000 | 2,698.9 |
| Qwen3.8 UD-Q4_K_XL | llama.cpp, MTP off | 4 | 0 | 1 | 40,999–41,000 | 2,654.0 |
| Swift 1.5 Q4_K_M | llama.cpp, MTP off | 4 | 1 | 0 | 40,999–41,000 | 1,946.9 |

There were no request errors in those 60 requests. All four incomplete answers
hit the output cap: Qwen3.6's TTL task with MTP on/off, its expression task with
MTP off, and Qwen3.8 Q4_K_XL's TTL task. They have no quality verdict.
Seconds sum the five requests, including truncated answers; they are not
generation-throughput measurements or full switch-and-test wall times.

Qwen3.8 IQ3_M with MTP was the only 5/5 functional result so far, taking
68.2 minutes in total. Its TTL answer alone used 8,014 output tokens and took
1,540.2 seconds; the checker explicitly leaves O(1) complexity for manual
review. This is a quality-first candidate, not a proven interactive default.

Both Strata models failed TTL LRU behavior and topological sorting with a
non-iterable dependency error. Signal failed TTL expiry/size and expression
validation with MTP on/off; without MTP it also failed basic path lookup.
Arc-lab, Qwen3.8 IQ3_M without MTP, base Q4_K_M, and Swift all failed the TTL
expired-entry eviction check and passed the other four tasks. Arc-lab was the
fastest 4/5 configuration (19.3 minutes); Swift was the fastest llama.cpp 4/5
configuration with all answers complete (32.4 minutes). Single samples do not
establish a general MTP quality benefit or replace agent-workflow testing.

## Historical complex sweep coverage

The comparison includes every coding choice, including MTP on/off variants where
available. At the time of the observations below, a full version 3 sweep was
pending; these historical measurements are not substitutes for the latest run.

| Approach | Models included | Version 3 sweep |
|---|---|---|
| Strata | Flash-Next Coder IQ1_M; Flash-Next IQ2_XS | Pending |
| arc-lab DFlash2 | Qwen3.8-27B UD-Q4_K_M | One 49K-allocation task incomplete; see below |
| llama.cpp | Signal Terse; Qwen3.6-27B; Qwen3.8 IQ3_M, UD-Q4_K_M and UD-Q4_K_XL; Swift; Dirk; Qwen3.8-pi; Arc-tuned pi; ThinkingCap | Pending |

A version 3 single-task validation used arc-lab at 49,152 allocated context,
32,807 actual input tokens, low effort, temperature 0.5, top-p 0.95, top-k 20,
min-p 0, repetition penalty 1, presence/frequency penalties 0 and seed 42. The
TTL response reached the 8,192-token output cap after 451.6 seconds, so it is
**incomplete**, with no quality verdict. This is not a model comparison. Its
raw result is `test-results/quality/2026-11-27T14-08-45-924Z-1dbea96d-cb49-4ec5-995d-2087519a0850.json`
(gitignored).

## arc-lab Qwen3.8 at 57K: November 27, 2026

An earlier low-reasoning run with a 4,096-token output cap completed all 10 basic
checks. The TTL response reached the cap after 165.3 s and was incomplete; the
expression task passed in 78.1 s. The pricing answer referenced an undefined
`CURRENT_PRICING`. The run stopped during shipping before the other three
complex tasks were attempted. The server recorded a client cancellation; its
cause was not recorded. Thus the missing complex results were not all model
failures. The original checker also omitted the supplied fixtures for imports.

A corrected suite version 2 rerun at low reasoning, 57,344 allocated context and
an 8,192-token output cap completed all five complex tasks: **3 passed, 2 failed**.
Expression parsing passed (2,176 tokens, 66.3 s), interval merging passed (593,
17.4 s), and path lookup passed (1,227, 40.3 s). TTL cache failed because it
evicted a live entry while an expired entry remained (7,415, 298.4 s); topological
sort failed for the dependency name `toString` (1,257, 40.0 s). None was truncated
or rejected by the server. One sample per task; the saved run is
`test-results/quality/2026-11-27T13-40-12-017Z-0a9bc4e4-0c6b-4d4a-a0c2-163d046e7e35.json`
(gitignored). This run did not repeat the basic or long tasks.

## Dirk Qwen3.8-27B at 57K: November 27, 2026

The latest saved run used `peculiar-ragdoll/Dirk-Qwen3.8-27B-GGUF` UD-Q4_K_XL on llama.cpp SYCL with one MTP draft token, Q8 KV cache, one slot, 57,344 allocated context and a 4,096-token output cap. The quality script used ten basic, five complex and two long tasks. The run stopped after 29 of the planned 51 requests; the reason is not recorded. Results are single samples, not a complete comparison. The saved file is `test-results/quality/2026-11-27T12-07-09-045Z.json` (gitignored).

| Requested reasoning | Basic | Complex | Long | Status |
|---|---:|---:|---:|---|
| Low | 10/10 | 4/5 | 0/2 standalone checks | Completed |
| Medium | 10/10 | 1/2 completed | — | Incomplete |
| High | — | — | — | Not run |

The TTL-cache answer hit the output cap at both low and medium, after 213.4 and 217.6 seconds. The loop detector flagged those answers and both passing expression-parser answers; a loop flag alone is not proof of a loop. Basic tasks averaged 30.1 s at low and 28.9 s at medium. The two low long inputs were 54,639 and 54,689 tokens and took 324.8 and 319.3 s. Those actual inputs plus the requested 4,096 output tokens exceeded the 57,344 window, although the returned answers were short.

The long discount answer referenced `CURRENT_PRICING` without defining or importing it. The shipping answer imported `./shipping/table.js`, which the standalone checker did not supply; its failure is not evidence that its shipping logic is wrong when the current table is available. No new token-per-second benchmark, completed medium long tasks, or high-reasoning results were saved.

## Signal Terse Coder at 57K: November 27, 2026

The latest saved quality run used Signal 3.8 Terse Coder i1-Q4_K_M on llama.cpp SYCL with MTP, 57,344 allocated context and a 4,096-token output cap. The existing quality script ran ten basic, five complex and two long tasks at each requested reasoning level. One run per task; the raw run is `test-results/quality/2026-11-27T08-47-22-496Z.json` (gitignored).

| Requested reasoning | Basic | Complex | Long | Result |
|---|---:|---:|---:|---|
| Low | 9/10 | 5/5 | 2/2 | 16/17 checks passed |
| Medium | 10/10 | 4/5 | 2/2 | 16/17 checks passed |
| High | — | — | — | All 17 requests were rejected by the server; not a quality score |

At low reasoning, `parse-query` produced an invalid regular expression. At medium, the TTL cache failed the expiry-and-size check. The low TTL answer passed that check but can evict a live entry while an expired entry remains; its passing score does not establish full correctness. The loop detector flagged two passing low-reasoning complex answers and one passing medium answer; these flags alone do not prove a loop.

The long tasks contained 54,458–54,538 actual input tokens and completed in 287–292 seconds each; their generated answers passed the standalone checks. The observed outputs were 276–374 tokens. A 4,096-token output is not guaranteed to fit after a 54.5K input in a 57K window. The high requests returned HTTP 500 because the model's chat template rejects `high` and reports `low`, `medium`, and `xhigh` as supported; `xhigh` was not tested. The script recorded the empty error responses as failed answers, so its 0/17 high score must not be compared with model quality. No new token-per-second speed test was part of this run.

## arc-llm-lab Qwen3.8 DFlash2: November 26, 2026

The experimental `switch --service=arc-lab` service ran Qwen3.8-27B UD-Q4_K_M with a DFlash2 Q4_K_M draft, patched Vulkan llama.cpp, f16 KV cache, one slot, and 65,536 allocated context. Short speed measurements use `bun run test:speed --no-reasoning`, three runs after warm-up, 256 output cap and temperature 0.7. The 15 basic and complex answers used the existing quality task prompts, low reasoning and an 8,192-token cap. They were **reviewed manually against the supplied examples; generated code was not executed**, so the review counts are not automated pass rates.

| Check | Result |
|---|---|
| Short generation | 26.62 tok/s average (24.23–28.29); average TTFT 0.536 s |
| Prefill | 365.23 tok/s for 1,331 tokens |
| Basic 10 | 10/10 appear to satisfy the supplied examples; 749 output tokens and 27.2 s average |
| Complex 5 | 4/5 appear to satisfy the supplied examples; 2,828 output tokens and 100.2 s average |
| Long pricing / shipping | 54,488 / 54,538 input tokens; 217.0 / 210.5 s. Shipping appears to satisfy the standalone examples; pricing references an undefined `CURRENT_PRICING` and would fail without a fixture. |

The TTL cache leaves expired entries counted and can evict live entries before expired ones; it took 310.8 s and 7,991 output tokens. The query parser fails on inherited property names such as `toString`, and the path parser mishandles hyphenated keys; those edge cases are outside the supplied examples. Long prompts used the quality runner's planted current and legacy files and repeated filler, but generated code was inspected rather than run. Supplying the current pricing fixture would make the pricing answer usable; the standalone checker does not supply it. The roughly 54.5K inputs were sent directly to the API; the generated VS Code configuration limits input to 53,248 tokens.

Earlier, the same uncached 30,021-token prompt took 89.15 s with the experimental 64K f16 configuration and 168.85 s with the existing Qwen SYCL service at 49K with Q8 KV and no draft. This single comparison measures complete configurations, not the kernel in isolation. Response files are in `test-results/quality/arc-lab-manual.json` and `arc-lab-long-manual.json` (gitignored); the speed run is in `test-results/arc-lab-qwen38/`.

## Cross-model comparison

Rows pull from the dated sections below. Different contexts, output caps,
runtimes, and prompt sizes are not head-to-head; most cells are single runs. The
December 14 Qwen4 row is the only one at a full 131,072-token window with a
version 3 basic group, and its reasoning level was left unspecified because its
chat template has not been checked by hand.

### Basic 10 tasks

| Model | Context | Output cap | Reasoning | Pass | Avg tokens | Avg seconds | Run |
|---|---:|---:|---|---:|---:|---:|---|
| Signal 3.8 Terse Coder i1-Q4_K_M | 32,768 | — | low | 10/10 | 551 | 19.5 | Oct 16 |
| Signal 3.8 Terse Coder i1-Q4_K_M | 131,072 | — | low | 9/10 | 529 | 18.8 | Oct 16 |
| Signal 3.8 Terse Coder i1-Q4_K_M | 57,344 | 4,096 | low | 9/10 | 503 | 18.0 | Nov 27 |
| Signal 3.8 Terse Coder i1-Q4_K_M | 57,344 | 4,096 | medium | 10/10 | 727 | 25.2 | Nov 27 |
| Strata Flash-Next Coder IQ1_M | 131,072 | 4,096 | low | 10/10 | 724 | 24 | Oct 16 |
| Strata Flash-Next Coder IQ1_M | 131,072 | 4,096 | medium | 10/10 | 1,154 | 39 | Oct 16 |
| Strata Flash-Next Coder IQ1_M | 131,072 | 4,096 | high | 10/10 | 1,792 | 70 | Oct 16 |
| Qwen3.8-27B UD-Q4_K_M | 131,072 | 8,192 | low | 10/10 | — | 49 | Oct 17 |
| Strata Flash-Next IQ2_XS | 131,072 | 1,024 | low | 9/10 | — | — | Nov 18 |
| Greatjedi Qwen3.8-27B-pi Arc-tuned Q4_K | 49,152 | 4,096 | low | 10/10 | 703 | 25.2 | Nov 25 |
| Greatjedi Qwen3.8-27B-pi Arc-tuned Q4_K | 49,152 | 4,096 | medium | 10/10 | 844 | 29.8 | Nov 25 |
| Dirk Qwen3.8-27B UD-Q4_K_XL | 57,344 | 4,096 | low | 10/10 | 571 | 30.1 | Nov 27 |
| Dirk Qwen3.8-27B UD-Q4_K_XL | 57,344 | 4,096 | medium | 10/10 | 537 | 28.9 | Nov 27 |
| Qwen4-35B-A3B UD-IQ4_XS (llama.cpp) | 131,072 | 8,192 | unspecified | 9/10 | 733 | 12.1 | Dec 14 |

The November 27 Signal run failed one low-reasoning basic task; IQ2_XS also
failed one with a 1,024-token cap. Different runs and settings are not a ranking.

### Complex 5 tasks

| Model | Context | Output cap | Reasoning | Pass | Edge-check failures | Run |
|---|---:|---:|---|---:|---|---|
| Signal 3.8 Terse Coder i1-Q4_K_M | 57,344 | 4,096 | low | 5/5 | TTL cache can evict live entries before expired entries | Nov 27 |
| Signal 3.8 Terse Coder i1-Q4_K_M | 57,344 | 4,096 | medium | 4/5 | TTL cache expiry and size | Nov 27 |
| Dirk Qwen3.8-27B UD-Q4_K_XL | 57,344 | 4,096 | low | 4/5 | TTL cache hit output cap | Nov 27 |
| Strata Flash-Next Coder IQ1_M | 131,072 | 8,192 | low | 4/5 | TTL cache failed | Oct 17 |
| Strata Flash-Next Coder IQ1_M | 131,072 | 8,192 | low | 5/5 | cache O(1), nested path | Nov 18 |
| Qwen3.8-27B-pi Q4_K_M | 65,536 | 8,192 | low | 5/5 | cache eviction, parser, topo sort | Nov 18 |
| Qwen3.8-27B UD-Q4_K_M | 131,072 | 8,192 | low | 4/5 | cache eviction, topo sort | Nov 18 |
| Qwen3.8-27B UD-Q4_K_M | 131,072 | 8,192 | medium | 4/5 | 2/4 edge checks (cache, topo sort) | Nov 20 |
| Strata Flash-Next IQ2_XS | 131,072 | 8,192 | low | 3/5 | cache, nested path, topo sort | Nov 18 |
| Greatjedi Qwen3.8-27B-pi Arc-tuned Q4_K | 49,152 | 4,096 | low | 4/5 | TTL cache looped, hit cap | Nov 25 |
| Greatjedi Qwen3.8-27B-pi Arc-tuned Q4_K | 49,152 | 4,096 | medium | 4/5 | TTL cache looped, hit cap | Nov 25 |

The TTL cache is the only task that has separated models so far: it failed on
Strata Coder in the October 17 run and on the Arc-tuned Q4_K in both passes,
and passed on Qwen3.8 UD-Q4_K_M once. The topo-sort `toString` case failed on
Qwen-pi, base Qwen, and IQ2_XS. Edge checks are not included in the pass
scores.

## Quality: Greatjedi Qwen3.8-27B-pi Arc-tuned Q4_K by reasoning level

November 25, 2026. llama.cpp, 49,152 context, 4,096 output cap, preset
`qwen38-pi-arc-tuned`. Seventeen tasks: ten basic, five complex, two long at
about 30K prompt tokens. Per-run rows are in `runs.jsonl`; the full run is in
`test-results/quality/2026-11-25T19-39-33-470Z.json` (gitignored).

| Reasoning | Pass | Loops | Avg tokens | Avg seconds |
|---|---:|---:|---:|---:|
| low | 14/17 | 2 | 985 | 34.7 |
| medium | 14/17 | 3 | 1,159 | 40.6 |
| high | 0/17 | 0 | — | — |

Findings:
- All ten basic tasks passed at low (avg 703 tokens, 25.2 s) and medium
  (avg 844 tokens, 29.8 s).
- `complex-ttl-cache` failed at both levels: it looped and hit the 4,096 cap
  after about 145 s with roughly 15K reasoning characters. It is the same task
  that failed on Strata Coder IQ1_M at every level; Qwen3.8 UD-Q4_K_M passed
  it once on October 17.
- The two long tasks (about 30K prompts) and every high-effort request
  returned empty responses from the server (no tokens, no finish reason), so
  those 22 results are request failures, not model failures. The high pass and
  the long tasks need a rerun before this model gets a high-reasoning or
  long-context verdict.
- Loop flags on passing answers: `complex-expression` (low, medium) and
  `complex-get-path` (medium); the detector is noisy (see October 16).

See the [cross-model comparison](#cross-model-comparison) for this model
against Strata Coder IQ1_M and Qwen3.8-27B-pi Q4_K_M on the same task sets.

## Pi agent comparison: November 20, 2026

One run per model on two isolated projects using Pi with medium thinking and an 8,192-token output cap. The first project implemented concurrent processing, retries and aggregation; it had six visible and seven independent checks. The second used a copy of a TypeScript board app and had two visible and three independent checks. Test files were read-only to Pi; independent checks ran in network-disabled sandboxes. The third task asked for a self-contained function using current rather than deprecated rules in a 45,371-token prompt. It used temperature 1, top-p 0.95, top-k 20, min-p 0 and requested medium reasoning; support for reasoning effort differs between runtimes. Strata, Signal and base Qwen used 131,072 context; Qwen-pi used 65,536. Times exclude model loading.

| Model | First project | Board project | 45K input | Agent times: first / board | 45K time |
|---|---:|---:|---:|---:|---:|
| Signal 3.8 27B Terse Coder i1-Q4_K_M | 13/13 | 5/5 | pass | 107 s / 50 s | 237 s |
| Qwen3.8-27B UD-Q4_K_M | 13/13 | 5/5 | pass | 193 s / 82 s | 327 s |
| Strata Flash-Next Coder IQ1_M | 13/13 | 5/5 | pass | 823 s / 117 s | 71 s |
| Qwen3.8-27B-pi Q4_K_M | 12/13 | 5/5 | pass | 145 s / 57 s | 247 s |

Qwen-pi's first project had a reproducible race: a temporary failure from one worker could replace the permanent error from another. Strata's aggregation copied an expanding object for each distinct category, giving quadratic behavior. Signal and base Qwen both allowed other workers to continue processing after a permanent failure; stopping them was not specified, but matters for side-effecting jobs. The independent concurrency race check was added after code review and rerun against every candidate. Raw traces and generated code are in the ignored `test-results/model-comparison/` directory; long-input results are in `test-results/long-context-retest.jsonl`.

Signal was the initial provisional choice: it passed the checks, avoided the identified race and quadratic aggregation, and was fastest on both project tasks. The user subsequently chose Strata as the default. The two project tasks are small and each result is a single sample; the 45K task checks rule retrieval, not a complete large-repository workflow. These results do not prove a universal model ranking.

## Qwen3.8-27B retest: November 20, 2026

The installed Unsloth UD-Q4_K_M ran on llama.cpp with a 131,072-token server context. Five short JavaScript tasks were sampled once each, requesting medium reasoning, an 8,192-token output cap, temperature 1.0, top-p 0.95, top-k 20 and min-p 0. The runtime may handle reasoning effort differently from Strata. Generated code ran in a network-disabled sandbox.

| Check | Result |
|---|---|
| Five complex tasks (medium reasoning) | 4/5 |
| Additional edge checks | 2/4 (cache expiry/eviction and O(1) failed; topo sort missed `toString`; expression and nested paths passed) |
| Time per task | 44–224 s |
| Pi session: bounded batch processor | 4/4 supplied tests; an independent check found a processor throwing `undefined` treated as a success |

Pi emitted thinking blocks, although token accounting reported zero reasoning
tokens. These are single short samples, not a representative repository or
agent benchmark, and do not establish a quality ranking against other models;
see the [cross-model comparison](#cross-model-comparison).

## Complex JavaScript comparison: November 18, 2026

## Complex JavaScript comparison: November 18, 2026

One run per task on each model at 131,072 server context, except Pi at 65,536. Each received the same five complex tasks, an 8,192-token output cap, low reasoning effort and the same requested sampling parameters. Strata's two configs used the same 4,096-token reasoning budget; llama.cpp may handle reasoning effort and sampling differently. Generated code was reviewed before its existing behavioral checks were run.

| Model | Complex task checks | 27K-input context checks | Context task times |
|---|---:|---:|---|
| Strata Flash-Next Coder IQ1_M | 5/5 | 2/2 | 52.2 s, 40.0 s |
| Qwen3.8-27B-pi Q4_K_M, llama.cpp | 5/5 | 2/2 | 148.2 s, 146.4 s |
| Qwen3.8-27B UD-Q4_K_M, llama.cpp | 4/5 | 2/2 | 184.0 s, 197.6 s |
| Strata Flash-Next IQ2_XS | 3/5 | 2/2 | 46.9 s, 44.5 s |

The Coder cache passed its functional checks but purges multiple expired entries in `get` or `set`, violating the prompt's strict worst-case O(1) requirement. Its nested-path solution failed an added hyphenated-key case. Pi's cache evicted a live entry while an expired one remained; its parser accepted `.` as a number, and its dependency sort failed an added `toString` dependency case. The base 27B cache counted expired entries and failed the expired-entry eviction case, and its dependency sort failed the `toString` case. IQ2_XS's cache tried to construct an arrow function and contained undefined helper references; its nested-path function failed the original bracket-notation check, and its dependency sort failed the `toString` case. These edge checks were not included in the 5-task scores.

Pi's single short speed sample at 65,536 context, reasoning off, measured 2.42 s to first token and 21.3 generated tokens/s; its 1,332-token prefill measured 209 tokens/s. This is one run, not a stable throughput benchmark.

For the two context tasks, the test supplied the current pricing and shipping files at the paths named in the input comments. The base 27B and IQ2_XS answers imported those files and passed with those fixtures present; a standalone-only checker would incorrectly flag those imports as missing. Earlier long-task results used the standalone checker and are not directly comparable.

These are small synthetic tasks and single samples, not proof of general coding quality. The two context tasks share a repeated filler pattern; they do not measure large-repository editing, tool use or multi-step debugging. Per-response code and timing are saved under the git-ignored `test-results/quality/` directory.

## Strata Qwen3.8-Flash-Next IQ2_XS

November 18, 2026. The full-expert Qwen IQ2_XS model started on the B60 with
131,072 context. Single measurements, not a head-to-head comparison.

| Metric | Value |
|---|---:|
| TTFT, reasoning off | 0.56 s |
| Generation | 50.7 tok/s |
| 1,334-token prefill | 551 tok/s |
| Basic 10 tasks (low, 1,024 cap) | 9/10 |

`parse-query` failed after hitting the cap and was flagged for repetition;
`deep-clone` passed its assertions but also hit the cap and was flagged for
repetition. Hard tasks and long-context behavior were not tested in this run.

## Qwen3.8 UD-Q4_K_XL at 64K and 131K

October 17, 2026. llama.cpp, no MTP, streamed requests, one slot. Preset `qwen38-27b-q4xl:ctx64k`.

| Context | Basic 10 (low) | Long 15K (low) | Complex 5 (low) | Notes |
|---|---:|---:|---:|---|
| 131,072 | 5/10, then server stopped | not run | 4/5 (medium 5/5) | Server stopped mid-run; no error in logs |
| 65,536 | 10/10 (46 s avg) | 1/2 (167 s avg) | 5/5 (161 s avg) | Ran to completion |

- At 131K the server crashed during the basic tasks. The 65K run finished every task, so the
  crash looks memory related. This is still a hypothesis.
- The TTL cache passed at low reasoning at 65K (the only Qwen run where it did at low). Both
  passes flagged a loop, so the loop detector and the pass may be measuring different things.
- The long-shipping task failed, and the failure needs looking at before drawing conclusions.

## Hard tasks: Strata IQ1_M vs Qwen3.8 UD-Q4_K_M

October 17, 2026. Five hard tasks (TTL cache, expression parser, merge intervals, topological
sort, nested get), one run each, output cap 8,192 tokens. Qwen3.8 Unsloth UD-Q4_K_M ran on llama.cpp
at 131,072 context (loaded without problems), no MTP. Rows in `runs.jsonl` (`group` complex).

| Test | Strata IQ1_M | Qwen3.8 Q4_K_M |
|---|---:|---:|
| Hard tasks, low reasoning | 4/5 | 5/5 |
| Hard tasks, medium reasoning | 4/5 | not run (first request timed out after ~5 min) |
| Basic 10 tasks, low | 10/10 (24 s avg) | 10/10 (49 s avg) |
| Long 27K tokens, depth 0.5, low | 4/4 (2 repeats; ~39 s per request) | 1/2 (174–212 s per request) |

Findings:
- The TTL cache task failed on Strata at every level and in every run (0 of 5 across runs), and passed
  on Qwen3.8 Q4_K_M once. This is the only task that separated the two models.
- Both models failed the long discount task by using `CURRENT_PRICING` without defining it.
- Qwen was about twice as slow on short tasks and about five times slower on a 27K prompt.
- One run per task. The TTL cache result needs repeats before it counts as a quant effect.
- The harness stops at the first client-side timeout (about 5 minutes), so the Qwen medium pass has no results.

## Long-context matrix: prompt size, depth, and model

October 16, 2026. Two long tasks (discount, shipping), low reasoning, planted files at depth
0.1, 0.5, or 0.9 of the prompt. Strata: 2 repeats at 3 sizes. Qwen3.8
UD-Q4_K_M: 1 repeat at 27K, depth 0.5 (October 17). Signal Q4_K_M at 131K
context: 1 repeat at 2 sizes. Prompt sizes are real tokens from the server. Per-run rows are in
`runs.jsonl` (`group` long, with `contextTokens`, `depth`, `rep`, `promptTokens`).

| Model | Prompt tokens | Pass | Avg seconds per request |
|---|---:|---:|---:|
| Strata IQ1_M | ~27K | 10/12 | 39 |
| Strata IQ1_M | ~55K | 10/12 | 59 |
| Strata IQ1_M | ~110K | 10/12 | 113 |
| Qwen3.8 UD-Q4_K_M | ~27K | 1/2 | 174–212 |
| Signal Q4_K_M | ~27K | 4/6 | 139 |
| Signal Q4_K_M | ~55K | 2/3 | 289 |

Strata by depth: 0.1 gave 9/12, 0.5 gave 11/12, and 0.9 gave 10/12. By task: shipping 18/18, discount 12/18.
All six Strata failures were the discount task: four were a `ReferenceError` (the reply used
`CURRENT_PRICING` without defining it) and two were logic errors.

Findings:
- Prompt size did not change accuracy on Strata from 27K to 110K tokens. Depth did not matter much.
- Signal needs about five times longer than Strata for the same prompt. At 55K tokens a
  request took about 290 s, and the second request (shipping) timed out after about 5 minutes in all three depth runs. The script allows 15 minutes, so the 5-minute limit comes from the client library.
  The 110K size was not run on Signal.
- Accuracy on the shared sizes was similar (Strata 5/6 at each size; Signal 4/6 and 2/3), but
  Signal's sample is small and incomplete.
- For large VS Code requests, Strata's prefill speed matters more than model differences here.

## Complex and long-context tasks: Strata Coder IQ1_M

October 16, 2026. Two complex tasks (no context) and two long tasks. Each long task asks
for code that must follow the current rules in a file, with deprecated rules in other
files. The file is buried in filler code at about 40% depth. Tasks are in
[model--quality.task.yml](../profiles/model--quality.task.yml), files in
[context/](../scripts/model--quality/context/). Sampling and context as in the Strata
config. Runs in `runs.jsonl` have `group`, `contextTokens`, and `promptTokens`.

| Group | Context (target) | Actual prompt tokens | Low | Medium | High |
|---|---|---:|---:|---:|---:|
| complex (TTL cache, expression parser) | none | ~120 | 1/2 | 1/2 | 1/2 |
| long | 30K | ~54K | 3/4 (2/2 rerun) | 2/4 (2/2 rerun) | 2/4 (1/2 rerun) |
| long | 60K | ~110K | 2/2 | 2/2 | 0/2 |

Findings:
- **Expression parser** passed at every level. **TTL cache** failed at every level: wrong
  logic, or the reply hit the 4,096-token cap.
- **Long tasks:** the 30K results differ between the first run and the rerun. The same
  settings gave 1/2 and then 2/2 at low reasoning. Use the rerun for the table; treat one
  run per level as a rough guide.
- **High reasoning at 60K:** the reply used the context's constant (`CURRENT_PRICING`,
  `CURRENT_SHIPPING`) without defining it, so the code failed with `ReferenceError`. At
  30K the same mistake happened once.
- **Looping flag:** the detector marks any line repeated 8 times as a loop. Several
  correct answers were flagged, so the flag is noisy.

Context size question: at 60K, low and medium passed both tasks. This is too small a
sample to say that bigger context helps, but it does not show that it hurts.

## Signal + Terse-Coder Q4_K_M: 32K vs 128K context

October 16, 2026. llama.cpp SYCL, Q8 KV cache, one slot, MTP on (one draft token),
no vision projector. Presets `terse:ctx49k` (the 32,768 run used the earlier `:ctx32k` preset) and `terse` (131,072) in
[model--switch.preset.yml](../scripts/model--switch/model--switch.preset.yml). Both switched and passed their health checks.

| Context | Speed: TTFT | Speed: gen tok/s | Speed: prefill tok/s | Quality (low) | Avg tokens | Avg seconds |
|---|---:|---:|---:|---|---:|---:|
| 32,768 | 484 ms | 28.6 | 186 | 10/10 | 551 | 19.5 |
| 131,072 | 483 ms | 28.7 | 186 | 9/10 | 529 | 18.8 |

The 128K failure was `parse-query`: the reply built an invalid regular expression
(`nothing to repeat`). Single runs vary, so one failure is not a context effect on its own.

Caveats:
- Reasoning level was sent as `low`, but llama.cpp may ignore it. These rows do not
  show a reasoning effect.
- Only one run per task. Speed numbers are from a single warm-up and three measured runs.
- The 128K load was not checked for VRAM headroom beyond the health check.

## Rating

October 17, 2026. Scores 1–5 from the runs in this file. Non-A3B models only.

| Model (context tested) | Stability | Quality | Speed | Avg |
|---|---:|---:|---:|---:|
| Strata Coder IQ1_M (131K, low) | 5 | 4 | 5 | 4.7 |
| Qwen3.8 UD-Q4_K_XL (64K, low) | 3 | 4 | 2 | 3.0 |
| Qwen3.8 UD-Q4_K_M (131K, low) | 4 | 4 | 2 | 3.3 |
| Signal Q4_K_M (32K, low) | 4 | 4 | 2 | 3.3 |

- **Stability:** 5 = no crashes or timeouts in the runs. Subtract 1 for each timeout or
  crash. Qwen Q4_K_XL crashed at 131K, so 3 at 64K. Signal had timeouts at 55K prompts.
- **Quality:** pass rate across basic, complex, and long tasks, with the hard tasks weighted.
  Based on one run per task, so differences of one task are noise.
- **Speed:** tokens per second and time per request on long prompts. Strata is the fastest
  on long prompts (about 39 s at 27K); the Qwen and Signal runs took 139–290 s at similar sizes.
- **Avg:** mean of the three scores.

Qwen Q4_K_M and Q4_K_XL are not directly comparable: their long-task runs used different
sizes. Use the scores to compare direction, not exact values.

## Quality: Strata Coder IQ1_M by reasoning level

October 16, 2026. 10 tasks, one run each, run alone on the server. Server settings:
Strata, 131,072 context, sampling from its config (temperature 1.0, top_p 0.95,
top_k 20, repeat penalty 1.05), reasoning effort set per request, 4,096 output cap.
Tasks and tests are in [profiles/model--quality.task.yml](../profiles/model--quality.task.yml).

| Reasoning | Pass | Loops | Avg tokens | Avg seconds |
|---|---:|---:|---:|---:|
| low (server default) | 10/10 | 0 | 724 | 24 |
| medium | 10/10 | 0 | 1,154 | 39 |
| high | 10/10 | 0 | 1,792 | 70 |

Recommended vs used: the model card suggests medium as the balance point; Strata's
default is high, and this server uses low on purpose. All three levels passed,
so low is the fastest with no measured quality loss on these tasks. One earlier
run had a high-reasoning failure (`deep-clone`, shared nested objects) and the clean rerun passed; that failure was
recorded under the two-realm sandbox and is unverified. Single runs can vary, so treat this as a first pass.

## Local Strata: Qwen3.8-Flash-Next Coder IQ1_M

October 11, 2026; Strata 0.1.43, SYCL on one Arc Pro B60, 30.2 GiB host RAM,
131,072 context, one slot, 8-bit KV, thinking off, temperature 0. Strata's
`bench.sh` used the already loaded model; startup time is excluded. One warm-up
chat and a 1K prompt were discarded. Prompt and decode rates come from engine
timings; TTFT is measured by the HTTP client.

| Workload | Prompt tokens | Requests | Prompt speed, median (range) | Decode speed, median (range) | TTFT, median (range) |
|---|---:|---:|---:|---:|---:|
| Short chat, up to 100 output tokens | 46 (43–51) | 9 | — | **28.2 tok/s** (19.4–34.2) | 0.94 s (0.91–0.97) |
| Fresh 4K prompt, 24 output token cap | 4,019 | 3 | **1,070.5 tok/s** (296.1–1,070.8) | — | 3.80 s (3.80–13.62) |
| Fresh 16K prompt, 24 output token cap | 16,058 | 3 | **1,064.1 tok/s** (848.9–1,064.3) | — | 15.14 s (15.14–18.97) |
| Agent follow-up turns, up to 64 output tokens | ~14,397 at last turn | 15 turns in 3 sessions | — | **39.1 tok/s** (28.6–49.6) | 3.72 s (2.47–19.35) |

| Agent session metric | Median (range) |
|---|---:|
| Follow-up prompt cache hit | 68.68% (68.52–68.68%) |
| Earlier-turn tokens read again per session | 4 (3–74) |
| First turn TTFT, no cache | 1.58 s (1.58–3.41) |

The agent workload used four tools and six turns per session. The benchmark
measured speed only, not answer correctness; the first 4K run was much slower
than the next two. Its report remains on the server at
`/models/Strata/bench/results/2026-10-11-community-arc-gpu-qwen3-8-flash-next-coder-iq1-m/`.

## Local short-request speed

October 10, 2026: three measured runs after one warm-up, the same JavaScript
prompt and a 256-token output cap. RAM is the remote `llama-server` process RSS,
excluding GPU memory.

| Backend and model | Context | Average TTFT | Generation | Peak test RAM | Process RAM HWM |
|---|---:|---:|---:|---:|---:|
| SYCL · Signal + Terse-Coder i1-Q4_K_M | 57,344 | 543 ms | **28.53 tok/s** | 2,921 MiB | 16,650 MiB |
| SYCL · Unsloth Qwen3.6-27B IQ4_XS | 57,344 | **504 ms** | 19.32 tok/s | **2,451 MiB** | 15,748 MiB |
| SYCL · Pearson Qwen3.8-27B IQ3_M + projector | 65,536 | 919 ms | 7.75 tok/s | 3,327 MiB | **13,186 MiB** |

Unsloth and Pearson used all 256 output tokens. Signal stopped after 74–202;
compare generation speed more readily than total request time.

## Local llama.cpp profiles

| Model | Backend | Context | Key settings |
|---|---|---:|---|
| [Unsloth Qwen3.6-27B MTP IQ4_XS](https://huggingface.co/unsloth/Qwen3.6-27B-MTP-GGUF) | SYCL | 57,344 | Q8 KV, one slot, one MTP draft token, no projector; October 9 |
| [Signal + Terse-Coder i1-Q4_K_M](https://huggingface.co/mradermacher/Signal-3.8-27B-Terse-Coder-i1-GGUF) | SYCL | 49,152 then 57,344 | Q8 KV, one slot, one MTP draft token, no projector; October 8 |
| Qwen3.8-27B IQ3_M | SYCL | 32,768 then 65,536 | Q8 KV, one slot, Q8_0 vision projector, one MTP draft token; October 6 |
| Swift 1.5 Qwen3.8-27B Q4_K_M | Vulkan / SYCL | 49,152 | Q8 KV, one slot, batch 512, microbatch 128, all layers on GPU |
| Unsloth Qwen3.8-27B UD-Q4_K_M | SYCL | 49,152 | Temperature 0.2, non-streaming; October 6 |
| Qwen3.6-35B-A3B Q4_K_M | llama.cpp | 49,152 | Q8 KV; earlier capacity check |

### Short requests and functionality

| Model | Request | Prompt / completion | Result | Time or speed |
|---|---|---:|---|---:|
| Qwen3.6 MTP IQ4_XS | Reply `READY`, thinking on | 15 / 95 | Stopped normally | ~7 s including model lookup |
| Qwen3.6 MTP IQ4_XS | JavaScript function, thinking on, cap 512 | 28 / 512 | Hit cap during thinking; no final code | 27.05 s |
| Qwen3.6 MTP IQ4_XS | Same function, thinking off, cap 512 | 30 / 43 | Returned code | 2.86 s |
| Qwen3.6 MTP IQ4_XS | `get_time` tool request | 284 / 189 | Valid call | 15.55 s |
| Signal + Terse-Coder | JavaScript function, cap 1,024 | 80 / 266 | Correct function and example | 11.28 s |
| Signal + Terse-Coder | `get_time` tool request | — | Valid call | 5.3 s |
| Qwen3.8 IQ3_M | Four GPU bullet points, 3 runs after warm-up, cap 256 | 117–156 output per run | All completed; warm cache | TTFT 890 ms; generation **7.39 tok/s**; overall 7.04 tok/s; 16.51–22.75 s |
| Swift 1.5 SYCL | Short coding prompt | 74 / 117 | Completed | 7.09 s |
| Swift 1.5 SYCL | Service restart smoke test | 56 / 22 | Returned `READY` | ~3.5 s |
| [Greatjedi Qwen3.8 Intel Arc tuned IQ3_S MTP](https://huggingface.co/Greatjedi/Qwen3.8-27B-Intel-Arc-Tuned-GGUF) | "commit changes", 3 runs after warm-up, cap 2,048, thinking on | 12 / 183–248 each | Completed; answer is git add/commit commands after thinking; **verdict: rejected**, too weak (failed "make conventional commits") | TTFT 467–482 ms; generation **27.8 tok/s** (27.0–28.9); 6.8–9.7 s; warm-up 327 tokens, 14.3 s |
| ~~Tiel-Coder 35B-A3B UD-Q4_K_XL MTP~~ (removed as deprecated) | "commit changes", 3 runs after warm-up, cap 2,048, thinking on, 57,344 context | 12 / 150–595 each | Historical only | TTFT 120–265 ms; generation **49.3 tok/s** (48.5–50.3); 3.2–12.2 s; process RAM HWM 22,329 MiB |
| Unsloth Qwen3.8 UD-Q4_K_M | Four GPU bullet points, 3 runs, cap 256 | 26 / 256 each | All hit cap during thinking | 4.41–5.47 s |
| Unsloth Qwen3.8 UD-Q4_K_M | Reply `READY`, 3 runs, cap 512 | 15 / 136–232 | All stopped normally | 2.41–4.02 s; mean 3.40 s |

### Long input and prefill

| Model / backend | Prompt / completion | Cached prompt | Result | End to end | Prefill | Generation |
|---|---:|---:|---|---:|---:|---:|
| Qwen3.6 MTP IQ4_XS / SYCL | 44,821 / 104 | 0 | `READY` | 326.38 s | — | — |
| Signal + Terse-Coder / SYCL | 37,856 / 37 | 42 | `READY` | 185.1 s | — | — |
| Signal + Terse-Coder / SYCL, 57K context | 44,856 / 39 | 0 | `READY` | 222.67 s | — | — |
| Qwen3.8 IQ3_M / SYCL, 32K context | 23,860 / 38 | 42 | `READY` | 195.02 s | 189.39 s; 125.76 tok/s | 7.01 tok/s |
| Qwen3.8 IQ3_M / SYCL, 65K context | 42,063 / 89 | 0 on first request | `READY` on warm retry, cap 8,192 | 14.88 s retry | 385.93 s uncached | — |
| Qwen3.8 IQ3_M / SYCL, 65K context | 49,106 / 88 | 42 | `READY`, cap 8,192 | 455.63 s | ~7 min 36 s | — |
| Swift 1.5 / Vulkan | 40,022 / 32 | 31,274 on retry | Completed on retry; first request timed out at 300 s | 157.91 s retry | 58.7 tok/s for remainder | 3.55 tok/s |
| Swift 1.5 / SYCL | 40,009 / 32 | 42 | Completed | 199.91 s | 203.30 tok/s | 10.62 tok/s |
| Unsloth Qwen3.8 UD-Q4_K_M / SYCL | 39,931 / 288 | 0 | `READY`, cap 8,192 | 63.31 s | — | — |
| Qwen3.6-35B-A3B Q4_K_M | 42,041 / — | — | Input accepted | — | — | — |

Long inputs were repeated synthetic code or filler, not repository tasks. A cap
of 8,192 was accepted where shown; none of those replies actually used all
8,192 tokens. Warm retries and uncached runs should not be compared by elapsed
time. The Qwen3.8 IQ3_M 32K run proposed 20 MTP tokens and accepted 17.

## Local OpenVINO Model Server: Qwen3.8-27B INT4

These are prior measurements of `OpenVINO/Qwen3.8-27B-int4-ov` on the same B60,
using OVMS on port 8000. They are a different model/runtime configuration from
the GGUF results above. Reasoning tokens were counted in generation.

### Bun speed-test quick check

Two measured runs, 256 output tokens each, temperature 0.7:

| Run | TTFT | Generation | Overall | Time |
|---|---:|---:|---:|---:|
| 1 | 287 ms | 25.02 tok/s | 24.33 tok/s | 10,521 ms |
| 2 | 279 ms | 25.03 tok/s | 24.36 tok/s | 10,509 ms |

| **Average** | **283 ms** | **25.02 tok/s** | **24.35 tok/s** | — |

### AIPerf load check

Synthetic 512-token input and 256-token output, with one warmup request:

| Concurrency | Average TTFT | Average inter-token latency | Tok/s per request | Aggregate tok/s |
|---:|---:|---:|---:|---:|
| 1 | 616 ms | 40.4 ms | 24.7 | 23.4 |
| 4 | 1,260 ms | 45.9 ms | 21.8 | **78.2** |

The four-request run delivered about 3.3× aggregate throughput; a separate
512-token prefill check measured about 830 tok/s. Neither checks long prompts.

## Published coding benchmark scores

These scores came from model cards and use different evaluation harnesses,
inference settings, and sometimes different benchmark versions. They are
**not controlled head-to-head B60 tests**. Swift's scores were reported for
BF16 vLLM, not the local Q4_K_M GGUF.

| Model | SWE-bench Pro | Terminal-Bench | Other published coding evidence |
|---|---:|---:|---|
| [Swift 1.5 Qwen3.8-27B](https://huggingface.co/ukisai/Swift-1.5-Qwen3.8-27B-GGUF) | Not published | 72.13 (v2.1, publisher BF16 vLLM evaluation) | Publisher reports LiveCodeBench v6 81.71% versus base 76.76%; its matched Terminal-Bench base score was 69.21%. |
| [Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B) | 61.7 | 73.0 (v2.1, publisher evaluation) | Base model of Swift 1.5. |
| [Qwen3.6-35B-A3B](https://huggingface.co/Qwen/Qwen3.6-35B-A3B) | 49.5 | 51.5 (v2.0) | Different Terminal-Bench version. |
| [KAT-Coder-V2.5-Dev](https://huggingface.co/Kwaipilot/KAT-Coder-V2.5-Dev) | 46.0 | 41.0 (v2.1) | Publisher result. |
| [Qwen3-Coder-30B-A3B-Instruct](https://huggingface.co/Qwen/Qwen3-Coder-30B-A3B-Instruct) | ~20 | 13.5 | Older baseline; source/harness details should be checked before comparison. |

JEV-27B's GGUF text path uses the frozen Qwen3.8 backbone; no independent
JEV coding benchmark was reported for that path.

## Community Windows LM Studio results

The [community report by u/AmericanRiskCouncil](https://www.reddit.com/r/IntelArc/comments/1veyi1z/dual_intel_arc_b60_lm_studio_best_drivers_settings/)
used Windows, LM Studio with Vulkan llama.cpp, Qwen3.6-35B-A3B, and one or two
Arc Pro B60 cards. These are another user's observations on an i9-14900K,
not measurements from the Ubuntu server in this repository.

| Workload | Single B60 | Dual B60 |
|---|---:|---:|
| Simple prompt (“what can you do?”) | 82–91 tok/s | 72–78 tok/s |
| Long prompt with extensive thinking | 50–62 tok/s | 33–44 tok/s |
| Claude Code (local) | 24–42 tok/s | 16–28 tok/s |

In that report, splitting this one-card model across two B60s was slower.
Dual cards can still help when a model or context requires their combined VRAM.

## Published Arena user ratings

October 6, 2026 text-leaderboard snapshot; crowd ratings, not B60 tests:

| Model | Elo | Votes |
|---|---:|---:|
| [Qwen3.8-27B](https://modelmarkets.ai/benchmarks/lmarena-text?model=Qwen/Qwen3.8-27B) | 1,438 | 6,913 |
| [Gemma 4 26B-A4B Instruct](https://modelmarkets.ai/benchmarks/lmarena-text?model=google/gemma-4-26B-A4B-it) | 1,435 | 5,813 |

## Interpreting the numbers

- A model's published context length is a model limit, not a measured B60
  capacity. The earlier Swift service completed a long-input request, but a
  full client-budget exchange remains unmeasured.
- Strata, Bun, AIPerf, and direct API checks used different prompts and runtime
  settings. Compare runs within the same test first.
- Model quality and the 1–5 practical ratings remain in the
  [Models Guide](./models.md); the tables there are recommendations,
  not controlled B60 benchmarks.
