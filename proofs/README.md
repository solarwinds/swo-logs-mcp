# Proofs

[Bend](https://bend-lang.com) models of the server's implicit invariants. `LAWS.bend` states them, `PROOF.bend` proves them, `model.bend` mirrors the TypeScript they cover. CI runs `bend proofs/PROOF.bend` (Bend 2.0.40); it must print `ALL PROOFS CHECK`.

```sh
curl -fsSL https://bend-lang.com/install.sh | sh
npm run proofs
```

The models are hand-written mirrors, not extracted from the TypeScript. A change to a covered function must update its model.

| Law                                                                                         | Code                                                           | Claim                                                                                                                                                 |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `select_ok`                                                                                 | `formatSearchResult` count search (`src/core/format.ts`)       | For any per-count render sizes and any grow-loop result, the returned count is in `[1, fetched]` and fits the 100 KB budget unless it is 1.           |
| `truncate_len`, `truncate_prefix`, `truncate_no_split`                                      | `truncate` (`src/core/errors.ts`)                              | Result has at most `cap` UTF-16 units, is a prefix of the input, and never ends between a high and a low surrogate.                                   |
| `redact_hides_token`, `two_pass_hides_token`, `two_pass_hides_escaped`, `redact_idempotent` | `redact` (`src/core/errors.ts`), token rule in `src/config.ts` | For a token of 9+ characters without `[` or `]`, neither the token nor its JSON-escaped form survives redaction, and redacting twice changes nothing. |
| `short_token_leaks`                                                                         | same                                                           | Counterexample: with token `d`, the output `[redacted]` still contains the token.                                                                     |
| `jbytes_le6`, `jbytes_le3`                                                                  | `JSON.stringify` cost of a string                              | At most 6 UTF-8 bytes per UTF-16 unit; at most 3 for a valid query (no control characters except tab, no lone surrogates).                            |
| `skip_token_fits`                                                                           | `encodeSkipToken` (`src/core/skipToken.ts`)                    | With every field at its maximum, the base64url token is at most 20000 characters (`MAX_SKIP_TOKEN_LENGTH`), so every emitted token is accepted back.  |
| `response_fits`                                                                             | `formatSearchResult`                                           | A result with at most one event is at most 100000 bytes. With `select_ok`, every result fits the budget.                                              |
| `scope_preserved`                                                                           | `formatSearchResult` → skip token                              | If `group` and `entity_id` are exclusive, the emitted token satisfies the decoder's scope rule (`resolved_entity_id` only with `group`).              |
| `retry_delay_le`                                                                            | `parseRetryAfter` (`src/api/logsClient.ts`)                    | The retry delay is at most 5000 ms for any `Retry-After` value.                                                                                       |

Byte bounds used by `token_max` and `response_max` (skeletons measured from `JSON.stringify` with empty fields):

- Skip token: skeleton 135, query 3 × 4096, times 24 each, scope 6 × 256 + 256, order 12, limit 3, `after` 64.
- Result: skeleton 347, query 3 × 4096, times 24 each, scope 6 × 256, order 12, limit 3, id 20, time/host/program/severity 6 × 256 each, message 6 × 4000, `message_length` 10, counts 40, `skip_token` 20000, notice 512.

Redaction never makes a string longer, because a valid token (16+ characters) is longer than `[redacted]`.
