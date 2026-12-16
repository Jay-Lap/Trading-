# SOL 4h entry-filter study (A–E)

Reproduces the external study's features from Binance's public archive and tests each
filter on top of the bot's unchanged committee strategy (research BASE sizing, 2% risk).

    sh research/sol4h/fetch.sh            # download public data (no API key)
    node research/sol4h/verify.mjs <study.md>   # features match the study table
    node research/sol4h/run.mjs           # A–E, 2024-25 explored + 2026 holdout, bootstrap CI
    node research/sol4h/byyear.mjs        # A vs B by year

Result (2026-12-16): no filter adopted. See research/failure-journal.jsonl.
