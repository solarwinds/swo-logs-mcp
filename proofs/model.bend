import Base

def size_at(xs: List<&2, Nat>, k: Nat) -> Nat:
  match xs k:
    case Nil{} _:
      0n
    case h <> t 0n:
      h
    case h <> t 1n+p:
      size_at(t, p)

def fits(+budget: Nat, +sizes: List<&2, Nat>, count: Nat) -> Bool:
  Nat.is_le(size_at(sizes, count), budget)

def shrink(+c: Nat, +budget: Nat, +sizes: List<&2, Nat>, ok: Bool) -> Nat:
  match c ok:
    case _ True{}:
      1n+c
    case 0n False{}:
      1n
    case 1n+q False{}:
      shrink(q, budget, sizes, fits(budget, sizes, 1n+q))

def done(+budget: Nat, +sizes: List<&2, Nat>, +count: Nat) -> Bool:
  Bool.or(fits(budget, sizes, count), Nat.is_eq(count, 1n))

def pick(+f: Nat, +budget: Nat, +sizes: List<&2, Nat>, +g: Nat, full_ok: Bool) -> Nat:
  match full_ok:
    case True{}:
      2n+f
    case False{}:
      shrink(Nat.min(g, f), budget, sizes, fits(budget, sizes, 1n+Nat.min(g, f)))

def select(+fetched: Nat, +budget: Nat, +sizes: List<&2, Nat>, +g: Nat) -> Nat:
  match fetched:
    case 0n:
      0n
    case 1n+p:
      match p:
        case 0n:
          1n
        case 1n+f:
          pick(f, budget, sizes, g, fits(budget, sizes, 2n+f))

type CU is Data:
  High{}
  Low{}
  Other{}

def is_high(u: CU) -> Bool:
  match u:
    case High{}:
      True{}
    case Low{}:
      False{}
    case Other{}:
      False{}

def is_low(u: CU) -> Bool:
  match u:
    case High{}:
      False{}
    case Low{}:
      True{}
    case Other{}:
      False{}

def cu_len(xs: List<&2, CU>) -> Nat:
  match xs:
    case Nil{}:
      0n
    case h <> t:
      1n+cu_len(t)

def cu_at(xs: List<&2, CU>, k: Nat) -> CU:
  match xs k:
    case Nil{} _:
      Other{}
    case h <> t 0n:
      h
    case h <> t 1n+p:
      cu_at(t, p)

def cu_take(xs: List<&2, CU>, n: Nat) -> List<&2, CU>:
  match xs n:
    case Nil{} _:
      Nil{}
    case h <> t 0n:
      Nil{}
    case h <> t 1n+p:
      h <> cu_take(t, p)

def cu_drop(xs: List<&2, CU>, n: Nat) -> List<&2, CU>:
  match xs n:
    case Nil{} _:
      Nil{}
    case h <> t 0n:
      h <> t
    case h <> t 1n+p:
      cu_drop(t, p)

def cu_append(xs: List<&2, CU>, ys: List<&2, CU>) -> List<&2, CU>:
  match xs:
    case Nil{}:
      ys
    case h <> t:
      h <> cu_append(t, ys)

def cut(+cap: Nat, hi: Bool) -> Nat:
  match hi:
    case True{}:
      Nat.sub(cap, 1n)
    case False{}:
      cap

def trunc_go(+s: List<&2, CU>, +cap: Nat, short: Bool) -> List<&2, CU>:
  match short:
    case True{}:
      s
    case False{}:
      cu_take(s, cut(cap, is_high(cu_at(s, Nat.sub(cap, 1n)))))

def truncate(+s: List<&2, CU>, +cap: Nat) -> List<&2, CU>:
  trunc_go(s, cap, Nat.is_le(cu_len(s), cap))

def splits(+s: List<&2, CU>, +k: Nat) -> Bool:
  Bool.and(is_low(cu_at(s, k)), is_high(cu_at(s, Nat.sub(k, 1n))))

type Sym is Data:
  LB{}
  RB{}
  Ch{code: Nat}

def ch_eq(+n: Nat, s: Sym) -> Bool:
  match s:
    case LB{}:
      False{}
    case RB{}:
      False{}
    case Ch{m}:
      Nat.is_eq(n, m)

def is_prefix(t: List<&2, Nat>, s: List<&2, Sym>) -> Bool:
  match t s:
    case Nil{} _:
      True{}
    case n <> ts Nil{}:
      False{}
    case n <> ts c <> cs:
      Bool.and(ch_eq(n, c), is_prefix(ts, cs))

def occurs(+t: List<&2, Nat>, +s: List<&2, Sym>) -> Bool:
  match s:
    case Nil{}:
      is_prefix(t, Nil{})
    case c <> cs:
      Bool.or(is_prefix(t, c <> cs), occurs(t, cs))

def tlen(xs: List<&2, Nat>) -> Nat:
  match xs:
    case Nil{}:
      0n
    case h <> t:
      1n+tlen(t)

def slen(xs: List<&2, Sym>) -> Nat:
  match xs:
    case Nil{}:
      0n
    case h <> t:
      1n+slen(t)

def sym_append(xs: List<&2, Sym>, ys: List<&2, Sym>) -> List<&2, Sym>:
  match xs:
    case Nil{}:
      ys
    case h <> t:
      h <> sym_append(t, ys)

def word() -> List<&2, Sym>:
  [Ch{114n}, Ch{101n}, Ch{100n}, Ch{97n}, Ch{99n}, Ch{116n}, Ch{101n}, Ch{100n}]

def placeholder() -> List<&2, Sym>:
  LB{} <> sym_append(word(), [RB{}])

def red(+e: List<&2, Nat>, +s: List<&2, Sym>, k: Nat, hit: Bool) -> List<&2, Sym>:
  match s k hit:
    case Nil{} _ _:
      Nil{}
    case c <> cs 1n+j _:
      red(e, cs, j, is_prefix(e, cs))
    case c <> cs 0n True{}:
      sym_append(placeholder(), red(e, cs, Nat.sub(tlen(e), 1n), is_prefix(e, cs)))
    case c <> cs 0n False{}:
      c <> red(e, cs, 0n, is_prefix(e, cs))

def redact(+e: List<&2, Nat>, +s: List<&2, Sym>) -> List<&2, Sym>:
  red(e, s, 0n, is_prefix(e, s))

def implies(a: Bool, b: Bool) -> Bool:
  Bool.or(Bool.not(a), b)

def covers(+t: List<&2, Nat>, +e: List<&2, Nat>, +s: List<&2, Sym>) -> Bool:
  match s:
    case Nil{}:
      True{}
    case c <> cs:
      Bool.and(implies(is_prefix(t, c <> cs), is_prefix(e, c <> cs)), covers(t, e, cs))

type JU is Data:
  Plain{}
  Esc{}
  Ctl{}
  Two{}
  Three{}
  Lead{}
  Trail{}

def jbytes(s: List<&2, JU>) -> Nat:
  match s:
    case Nil{}:
      0n
    case Lead{} <> Trail{} <> r:
      4n+jbytes(r)
    case Lead{} <> r:
      6n+jbytes(r)
    case Trail{} <> r:
      6n+jbytes(r)
    case Plain{} <> r:
      1n+jbytes(r)
    case Esc{} <> r:
      2n+jbytes(r)
    case Ctl{} <> r:
      6n+jbytes(r)
    case Two{} <> r:
      2n+jbytes(r)
    case Three{} <> r:
      3n+jbytes(r)

def qvalid(s: List<&2, JU>) -> Bool:
  match s:
    case Nil{}:
      True{}
    case Lead{} <> Trail{} <> r:
      qvalid(r)
    case Lead{} <> r:
      False{}
    case Trail{} <> r:
      False{}
    case Ctl{} <> r:
      False{}
    case Plain{} <> r:
      qvalid(r)
    case Esc{} <> r:
      qvalid(r)
    case Two{} <> r:
      qvalid(r)
    case Three{} <> r:
      qvalid(r)

def ulen(s: List<&2, JU>) -> Nat:
  match s:
    case Nil{}:
      0n
    case h <> t:
      1n+ulen(t)

def times(+k: Nat, n: Nat) -> Nat:
  match n:
    case 0n:
      0n
    case 1n+p:
      Nat.add(k, times(k, p))

def sum(xs: List<&2, Nat>) -> Nat:
  match xs:
    case Nil{}:
      0n
    case x <> r:
      Nat.add(x, sum(r))

def all_le(xs: List<&2, Nat>, ys: List<&2, Nat>) -> Bool:
  match xs ys:
    case Nil{} Nil{}:
      True{}
    case Nil{} y <> yr:
      False{}
    case x <> xr Nil{}:
      False{}
    case x <> xr y <> yr:
      Bool.and(Nat.is_le(x, y), all_le(xr, yr))

def token_max() -> List<&2, Nat>:
  [135n, times(3n, 4096n), 24n, 24n, Nat.add(times(6n, 256n), 256n), 12n, 3n, 64n]

def response_max() -> List<&2, Nat>:
  [347n, times(3n, 4096n), 24n, 24n, times(6n, 256n), 12n, 3n,
   20n, times(6n, 256n), times(6n, 256n), times(6n, 256n), times(6n, 256n), times(6n, 4000n), 10n,
   40n, 20000n, 512n]

def is_none(m: Maybe<&2, Nat>) -> Bool:
  match m:
    case None{}:
      True{}
    case Some{x}:
      False{}

def token_valid(+group: Maybe<&2, Nat>, entity: Maybe<&2, Nat>, resolved: Maybe<&2, Nat>) -> Bool:
  Bool.and(
    Bool.or(Bool.not(is_none(group)), is_none(resolved)),
    Bool.or(is_none(group), is_none(entity)))

def or_else(a: Maybe<&2, Nat>, b: Maybe<&2, Nat>) -> Maybe<&2, Nat>:
  match a:
    case None{}:
      b
    case Some{x}:
      Some{x}

def resolved_out(group: Maybe<&2, Nat>, next: Maybe<&2, Nat>, input: Maybe<&2, Nat>) -> Maybe<&2, Nat>:
  match group:
    case None{}:
      None{}
    case Some{g}:
      or_else(next, input)

type Ms is Data:
  NaN{}
  Neg{mag: Nat}
  Pos{mag: Nat}

def retry_delay(ms: Ms) -> Nat:
  match ms:
    case NaN{}:
      1000n
    case Neg{m}:
      0n
    case Pos{m}:
      Nat.min(5000n, m)
