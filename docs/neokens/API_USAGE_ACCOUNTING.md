# API Usage Accounting
Local task-level accounting (`ai_execution_logs`) is kept separate from provider-reported wallet balances (`fetchNeokensBalanceStatus()`). Where Neokens V2 does not expose a public balance endpoint, the UI explicitly displays `Unavailable via V2 API` and never invents a balance.
