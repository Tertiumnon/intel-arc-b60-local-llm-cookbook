# Pi setup

Run `bun run pi` after switching to a language model. The command reads `AI_API_URL` and
`AI_API_KEY` from the environment, fetches the served model and its context, and adds or updates the model in Pi's
`models.json` and moves the default model selection in `settings.json`. The GPU's provider
block is re-saved with only the served model: models an earlier run wrote are dropped, and a
block an earlier engine switch left under another `arc-b60--*` key is dropped too, because
one model is active per GPU host; other providers (e.g. the other GPU's) pass through
untouched. Other settings are preserved, except thinking levels for models this host no
longer serves. Existing files are copied to `.previous` before replacement.

The written model carries the shared `{server}--{engine}--{author}--{model}--{quantization}` display name
(derived from the served `/models` id, with the engine from `owned_by` when present); the `id` itself stays
the server's id. The written model caps output at 32768 tokens (or a quarter of the served context, whichever is
smaller), because reasoning tokens share the output budget when thinking is enabled. The model
carries `compat.thinkingTokenBudgetField: "thinking_budget_tokens"`, so Pi also sends llama.cpp's
per-request reasoning budget (16384 tokens at high by Pi's default `thinkingBudgets`), which stops
reasoning early and leaves room for the visible reply. If a reply still ends with "Response was
truncated before completion.", raise `maxTokens`, lower the thinking level, or compact the session.
