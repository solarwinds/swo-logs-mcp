import Base
import ./model.bend as M

law select_ok:
  for +p: Nat
  for +budget: Nat
  for +sizes: List<&2, Nat>
  for +g: Nat
  {Bool.and(M.done(budget, sizes, M.select(1n+p, budget, sizes, g)),
     Bool.and(Nat.is_le(1n, M.select(1n+p, budget, sizes, g)),
       Nat.is_le(M.select(1n+p, budget, sizes, g), 1n+p))) == True{} : Bool}

law truncate_len:
  for +s: List<&2, M.CU>
  for +cap: Nat
  {Nat.is_le(M.cu_len(M.truncate(s, cap)), cap) == True{} : Bool}

law truncate_prefix:
  for +s: List<&2, M.CU>
  for +cap: Nat
  exs rest: List<&2, M.CU>
  {M.cu_append(M.truncate(s, cap), rest) == s : List<&2, M.CU>}

law truncate_no_split:
  for +s: List<&2, M.CU>
  for +cap: Nat
  {M.splits(s, M.cu_len(M.truncate(s, cap))) == False{} : Bool}

law short_token_leaks:
  {M.occurs([100n], M.redact([100n], [M.Ch{100n}])) == True{} : Bool}

law redact_hides_token:
  for +t: List<&2, Nat>
  for +s: List<&2, M.Sym>
  for +h: {Nat.is_le(9n, M.tlen(t)) == True{} : Bool}
  {M.occurs(t, M.redact(t, s)) == False{} : Bool}

law two_pass_hides_token:
  for +t: List<&2, Nat>
  for +e: List<&2, Nat>
  for +s: List<&2, M.Sym>
  for +ht: {Nat.is_le(9n, M.tlen(t)) == True{} : Bool}
  {M.occurs(t, M.redact(e, M.redact(t, s))) == False{} : Bool}

law two_pass_hides_escaped:
  for +t: List<&2, Nat>
  for +e: List<&2, Nat>
  for +s: List<&2, M.Sym>
  for +he: {Nat.is_le(9n, M.tlen(e)) == True{} : Bool}
  {M.occurs(e, M.redact(e, M.redact(t, s))) == False{} : Bool}

law redact_idempotent:
  for +t: List<&2, Nat>
  for +s: List<&2, M.Sym>
  for +h: {Nat.is_le(9n, M.tlen(t)) == True{} : Bool}
  {M.redact(t, M.redact(t, s)) == M.redact(t, s) : List<&2, M.Sym>}

law jbytes_le6:
  for +s: List<&2, M.JU>
  {Nat.is_le(M.jbytes(s), M.times(6n, M.ulen(s))) == True{} : Bool}

law jbytes_le3:
  for +s: List<&2, M.JU>
  for h: {M.qvalid(s) == True{} : Bool}
  {Nat.is_le(M.jbytes(s), M.times(3n, M.ulen(s))) == True{} : Bool}

law skip_token_fits:
  for +xs: List<&2, Nat>
  for +len: Nat
  for +h: {M.all_le(xs, M.token_max()) == True{} : Bool}
  for +b64: {Nat.is_le(M.times(3n, len), Nat.add(M.times(4n, M.sum(xs)), 2n)) == True{} : Bool}
  {Nat.is_le(len, 20000n) == True{} : Bool}

law response_fits:
  for +xs: List<&2, Nat>
  for +h: {M.all_le(xs, M.response_max()) == True{} : Bool}
  {Nat.is_le(M.sum(xs), 100000n) == True{} : Bool}

law scope_preserved:
  for +group: Maybe<&2, Nat>
  for entity: Maybe<&2, Nat>
  for next: Maybe<&2, Nat>
  for input: Maybe<&2, Nat>
  for h: {Bool.or(M.is_none(group), M.is_none(entity)) == True{} : Bool}
  {M.token_valid(group, entity, M.resolved_out(group, next, input)) == True{} : Bool}

law retry_delay_le:
  for ms: M.Ms
  {Nat.is_le(M.retry_delay(ms), 5000n) == True{} : Bool}
