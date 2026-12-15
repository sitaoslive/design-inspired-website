# Follow-up implementation: guarded checkout and independent release checks

The existing owner-authenticated proposal path now refuses Stripe checkout if the recorded delivery cost is missing, malformed, negative, or below the required estimated margin. It checks both the active offer before inserting the deal and the persisted scope before creating a Stripe session. Changed prices or credits require review. It does not approve discounts, reserve delivery capacity or change the Stripe webhook contract.

TRINITY_CHECKOUT_MIN_MARGIN_BPS defaults to 6500 (the existing revenue recovery planning floor). Set an explicit reviewed integer from 0 to 9999 when a different floor is required. Existing offers with no stored cost estimate will be blocked from checkout; fill and review the catalogue first. Even a zero margin floor rejects a known estimated loss. This checks estimated economics, not realized margin or total spend. Other checkout and paid execution paths are not covered by this change.

The independent release validator checks three private repository identities, distinct staging/production project refs and origins, exact shared package versions, commit SHAs, and declared test evidence. It is a pure validation contract, not a live verifier or production deployment gate. Actual evidence must be obtained by a trusted release process.

The connected Supabase account exposed an accessible project named Trinityai with no recorded migrations and none of the HQ binding, client catalogue or inference attempt tables. It has not been identified as the intended production target. No migrations were applied; confirm intended project identities before writing to any environment.

The new tests are committed but must pass in a real checkout of the repository. No private targets have been provisioned by this branch. No secrets or real customer records belong in Git.
