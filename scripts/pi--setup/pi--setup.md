# Pi setup

Run `bun run pi` after switching to a language model. The command reads `AI_API_URL` and
`AI_API_KEY` from the environment, fetches the served model and its context, and writes Pi's
`models.json` and default model selection in `settings.json`. Other settings, including the
thinking level, are preserved. Existing files are copied to `.previous` before replacement.

The written model caps output at 32768 tokens (or a quarter of the served context, whichever is
smaller), because reasoning tokens share the output budget when thinking is enabled. The model
carries `compat.thinkingTokenBudgetField: "thinking_budget_tokens"`, so Pi also sends llama.cpp's
per-request reasoning budget (16384 tokens at high by Pi's default `thinkingBudgets`), which stops
reasoning early and leaves room for the visible reply. If a reply still ends with "Response was
truncated before completion.", raise `maxTokens`, lower the thinking level, or compact the session.
