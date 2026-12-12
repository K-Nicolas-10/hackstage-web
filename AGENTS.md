## Comments

Default: no comments. Clear names replace them.

Write a comment only when the code cannot show the reason:
- a non-obvious decision or trade-off
- a workaround, with a link to the issue
- a constraint from outside the code

Never write comments that describe the change you made ("now uses X", "fixed Y"). That belongs in the commit message.

Do not delete or rewrite existing comments unless they are wrong after your change.

Doc comments on exported identifiers: only when behavior, side effects, or edge cases are not obvious from the name and signature. Start with the identifier name (Go convention), then say something the signature does not.

Write comments in Simplified Technical English:
- One idea per sentence. Max 20 words per sentence.
- Active voice. Present tense.
- Use simple, common words. Use one word for one meaning.
- Say why, not what.
- No filler: no "basically", "simply", "note that", "this function".

```go
// Bad:  This function basically loops over all the usage records and adds up the cost.
// Good: Cost excludes free-tier usage. Invoices bill only usage above the quota.
```

## Git
 
Commits: Conventional Commits, imperative, max 72 chars.
Scope is the package or area.
