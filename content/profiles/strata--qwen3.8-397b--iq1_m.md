# Strata · Qwen3.8-Flash-Next-397B · IQ1_M (GSQ-RCO Coder)

Measured on this host (Oct 2026, Strata 0.1.43). `strata://coder:IQ1_M`, registry entry
`qwen3.8-flash-next:coder:IQ1_M` (ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-Coder-GGUF).

## What is wired here

Switched via the registry (`switch --service=strata --model=coder:IQ1_M`); contexts
32,768 / 65,536 / 131,072. Sampling is baked into the Strata config at install
(`model--switch.ts`): `1.0 / 0.95 / 20, repeat_penalty 1.05, repeat_last_n 256`, plus
`reasoning_budget_tokens 4096`, `reasoning_loop_recovery recover`. Engine floor 0.1.83.

## Recommended params (upstream)

- Strata INTEL_ARC: B60 is PCI `8086:e211`, AOT `bmg-g21`, `xe` driver, Level Zero.
  Single B60: **Coder IQ1_M 11.9 tok/s decode** (4,042 of 12,288 experts mirrored in
  RAM); 2× B60: 56.6 tok/s decode, 428 tok/s prompt (8K ctx). `--stream-experts`,
  `--expert-cache auto`, `SYCL_CACHE_PERSISTENT=0` (persistent JIT cache crashed on Xe2).
- Base-card sampling: thinking `1.0 / 0.95 / 20`, non-thinking `0.7 / 0.80 / 20 /
  presence 1.5`. `--max-context` ≤ 32K–65K realistic on 30 GiB RAM with RAM-mirrored
  experts.

## Measured on this B60 (content/results.md)

| Run | Decode tok/s | Prefill tok/s | Date |
|---|---:|---:|---|
| local benchmark, 131,072 ctx, thinking off | 28.2 (short chat) / 39.1 (agent turns) | 1,070 (4K prompt) | 2026-10-11 |
| IQ1_M hard tasks / quality by reasoning level | — | — | Oct 2026 |

## Fit

Experts are not all resident on one card — the engine mirrors 4,042 on card and the rest
in RAM; that is why decode is slow and why `--max-context` must stay modest on 30 GiB.

Sources: [Strata INTEL_ARC](https://github.com/Niko1221/Strata/blob/main/docs/INTEL_ARC.md).