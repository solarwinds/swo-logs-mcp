import Base
import ./model.bend as M
import ./lemmas.bend as L
import ./LAWS.bend as Laws

law shrink_done:
  for +c: Nat
  for +budget: Nat
  for +sizes: List<&2, Nat>
  for ok: Bool
  for h: {ok == M.fits(budget, sizes, 1n+c) : Bool}
  {M.done(budget, sizes, M.shrink(c, budget, sizes, ok)) == True{} : Bool}

def shrink_done(c, budget, sizes, ok, h):
  match c ok:
    case _ True{}:
      %h : {Bool.or(_, Nat.is_eq(1n+c, 1n)) == True{} : Bool}
      {==}
    case 0n False{}:
      %h : {Bool.or(_, True{}) == True{} : Bool}
      {==}
    case 1n+q False{}:
      shrink_done(q, budget, sizes, M.fits(budget, sizes, 1n+q), {==})

law shrink_le:
  for +c: Nat
  for +budget: Nat
  for +sizes: List<&2, Nat>
  for ok: Bool
  {Nat.is_le(M.shrink(c, budget, sizes, ok), 1n+c) == True{} : Bool}

def shrink_le(c, budget, sizes, ok):
  match c ok:
    case _ True{}:
      L.le_refl(c)
    case 0n False{}:
      {==}
    case 1n+q False{}:
      L.le_succ(M.shrink(q, budget, sizes, M.fits(budget, sizes, 1n+q)), 1n+q,
        shrink_le(q, budget, sizes, M.fits(budget, sizes, 1n+q)))

law shrink_pos:
  for +c: Nat
  for +budget: Nat
  for +sizes: List<&2, Nat>
  for ok: Bool
  {Nat.is_le(1n, M.shrink(c, budget, sizes, ok)) == True{} : Bool}

def shrink_pos(c, budget, sizes, ok):
  match c ok:
    case 0n True{}:
      {==}
    case 1n+q True{}:
      {==}
    case 0n False{}:
      {==}
    case 1n+q False{}:
      shrink_pos(q, budget, sizes, M.fits(budget, sizes, 1n+q))

law pick_ok:
  for +f: Nat
  for +budget: Nat
  for +sizes: List<&2, Nat>
  for +g: Nat
  for full_ok: Bool
  for h: {full_ok == M.fits(budget, sizes, 2n+f) : Bool}
  {Bool.and(M.done(budget, sizes, M.pick(f, budget, sizes, g, full_ok)),
     Bool.and(Nat.is_le(1n, M.pick(f, budget, sizes, g, full_ok)),
       Nat.is_le(M.pick(f, budget, sizes, g, full_ok), 2n+f))) == True{} : Bool}

def pick_ok(f, budget, sizes, g, full_ok, h):
  match full_ok:
    case True{}:
      %h : {Bool.and(Bool.or(_, Nat.is_eq(2n+f, 1n)), Nat.is_le(2n+f, 2n+f)) == True{} : Bool}
      L.le_refl(f)
    case False{}:
      +m = Nat.min(g, f)
      +s = M.shrink(m, budget, sizes, M.fits(budget, sizes, 1n+m))
      L.and_intro(M.done(budget, sizes, s), Bool.and(Nat.is_le(1n, s), Nat.is_le(s, 2n+f)),
        shrink_done(m, budget, sizes, M.fits(budget, sizes, 1n+m), {==}),
        L.and_intro(Nat.is_le(1n, s), Nat.is_le(s, 2n+f),
          shrink_pos(m, budget, sizes, M.fits(budget, sizes, 1n+m)),
          L.le_trans(s, 1n+m, 2n+f, shrink_le(m, budget, sizes, M.fits(budget, sizes, 1n+m)), L.le_succ(m, f, L.min_le_r(g, f)))))

def Laws.select_ok(p, budget, sizes, g):
  match p:
    case 0n:
      L.and_intro(M.done(budget, sizes, 1n), True{}, L.or_true_r(M.fits(budget, sizes, 1n)), {==})
    case 1n+f:
      pick_ok(f, budget, sizes, g, M.fits(budget, sizes, 2n+f), {==})

law len_take_le:
  for xs: List<&2, M.CU>
  for +n: Nat
  {Nat.is_le(M.cu_len(M.cu_take(xs, n)), n) == True{} : Bool}

def len_take_le(xs, n):
  match xs n:
    case Nil{} _:
      L.le_zero(n)
    case h <> t 0n:
      {==}
    case h <> t 1n+p:
      len_take_le(t, p)

law cut_le:
  for +cap: Nat
  for hi: Bool
  {Nat.is_le(M.cut(cap, hi), cap) == True{} : Bool}

def cut_le(cap, hi):
  match hi:
    case True{}:
      L.sub1_le(cap)
    case False{}:
      L.le_refl(cap)

law trunc_go_len:
  for +s: List<&2, M.CU>
  for +cap: Nat
  for short: Bool
  for h: {short == Nat.is_le(M.cu_len(s), cap) : Bool}
  {Nat.is_le(M.cu_len(M.trunc_go(s, cap, short)), cap) == True{} : Bool}

def trunc_go_len(s, cap, short, h):
  match short:
    case True{}:
      Equal.sym(Bool, True{}, Nat.is_le(M.cu_len(s), cap), h)
    case False{}:
      +k = M.cut(cap, M.is_high(M.cu_at(s, Nat.sub(cap, 1n))))
      L.le_trans(M.cu_len(M.cu_take(s, k)), k, cap, len_take_le(s, k), cut_le(cap, M.is_high(M.cu_at(s, Nat.sub(cap, 1n)))))

def Laws.truncate_len(s, cap):
  trunc_go_len(s, cap, Nat.is_le(M.cu_len(s), cap), {==})

law append_nil:
  for xs: List<&2, M.CU>
  {M.cu_append(xs, Nil{}) == xs : List<&2, M.CU>}

def append_nil(xs):
  match xs:
    case Nil{}:
      {==}
    case h <> t:
      %append_nil(t) : {h <> M.cu_append(t, Nil{}) == h <> _ : List<&2, M.CU>}
      {==}

law take_drop:
  for xs: List<&2, M.CU>
  for +n: Nat
  {M.cu_append(M.cu_take(xs, n), M.cu_drop(xs, n)) == xs : List<&2, M.CU>}

def take_drop(xs, n):
  match xs n:
    case Nil{} _:
      {==}
    case h <> t 0n:
      {==}
    case h <> t 1n+p:
      %take_drop(t, p) : {h <> M.cu_append(M.cu_take(t, p), M.cu_drop(t, p)) == h <> _ : List<&2, M.CU>}
      {==}

law trunc_go_prefix:
  for +s: List<&2, M.CU>
  for +cap: Nat
  for short: Bool
  exs rest: List<&2, M.CU>
  {M.cu_append(M.trunc_go(s, cap, short), rest) == s : List<&2, M.CU>}

def trunc_go_prefix(s, cap, short):
  match short:
    case True{}:
      (Nil{}, append_nil(s))
    case False{}:
      +k = M.cut(cap, M.is_high(M.cu_at(s, Nat.sub(cap, 1n))))
      (M.cu_drop(s, k), take_drop(s, k))

def Laws.truncate_prefix(s, cap):
  trunc_go_prefix(s, cap, Nat.is_le(M.cu_len(s), cap))

law at_len:
  for xs: List<&2, M.CU>
  {M.Other{} == M.cu_at(xs, M.cu_len(xs)) : M.CU}

def at_len(xs):
  match xs:
    case Nil{}:
      {==}
    case h <> t:
      at_len(t)

law hi_not_lo:
  for u: M.CU
  for h: {True{} == M.is_high(u) : Bool}
  {False{} == M.is_low(u) : Bool}

def hi_not_lo(u, h):
  match u:
    case M.High{}:
      {==}
    case M.Low{}:
      Empty.absurd({False{} == True{} : Bool}, L.false_ne_true(Equal.sym(Bool, True{}, False{}, h)))
    case M.Other{}:
      {==}

law len_take_eq:
  for xs: List<&2, M.CU>
  for +n: Nat
  for h: {Nat.is_le(n, M.cu_len(xs)) == True{} : Bool}
  {n == M.cu_len(M.cu_take(xs, n)) : Nat}

def len_take_eq(xs, n, h):
  match xs n:
    case Nil{} 0n:
      {==}
    case Nil{} 1n+p:
      Empty.absurd({1n+p == 0n : Nat}, L.false_ne_true(h))
    case x <> t 0n:
      {==}
    case x <> t 1n+p:
      %len_take_eq(t, p, h) : {1n+p == 1n+_ : Nat}
      {==}

law split_go:
  for +s: List<&2, M.CU>
  for +cap: Nat
  for hi: Bool
  for hh: {hi == M.is_high(M.cu_at(s, Nat.sub(cap, 1n))) : Bool}
  {M.splits(s, M.cut(cap, hi)) == False{} : Bool}

def split_go(s, cap, hi, hh):
  match hi:
    case True{}:
      %hi_not_lo(M.cu_at(s, Nat.sub(cap, 1n)), hh) : {Bool.and(_, M.is_high(M.cu_at(s, Nat.sub(Nat.sub(cap, 1n), 1n)))) == False{} : Bool}
      {==}
    case False{}:
      %hh : {Bool.and(M.is_low(M.cu_at(s, cap)), _) == False{} : Bool}
      L.and_false_r(M.is_low(M.cu_at(s, cap)))

law trunc_go_split:
  for +s: List<&2, M.CU>
  for +cap: Nat
  for short: Bool
  for h: {short == Nat.is_le(M.cu_len(s), cap) : Bool}
  {M.splits(s, M.cu_len(M.trunc_go(s, cap, short))) == False{} : Bool}

def trunc_go_split(s, cap, short, h):
  match short:
    case True{}:
      %at_len(s) : {Bool.and(M.is_low(_), M.is_high(M.cu_at(s, Nat.sub(M.cu_len(s), 1n)))) == False{} : Bool}
      {==}
    case False{}:
      +hi = M.is_high(M.cu_at(s, Nat.sub(cap, 1n)))
      +k = M.cut(cap, hi)
      %len_take_eq(s, k, L.le_trans(k, cap, M.cu_len(s), cut_le(cap, hi), L.le_flip(M.cu_len(s), cap, h))) : {M.splits(s, _) == False{} : Bool}
      split_go(s, cap, hi, {==})

def Laws.truncate_no_split(s, cap):
  trunc_go_split(s, cap, Nat.is_le(M.cu_len(s), cap), {==})

def Laws.short_token_leaks():
  {==}

law agree:
  for +e: List<&2, Nat>
  for +s: List<&2, M.Sym>
  for hit: Bool
  for +u: List<&2, Nat>
  for +h: {M.is_prefix(u, M.red(e, s, 0n, hit)) == True{} : Bool}
  {M.is_prefix(u, s) == True{} : Bool}

def agree(e, s, hit, u, h):
  match s hit u:
    case Nil{} _ _:
      h
    case c <> cs True{} Nil{}:
      {==}
    case c <> cs True{} n <> us:
      Empty.absurd({M.is_prefix(n <> us, c <> cs) == True{} : Bool}, L.false_ne_true(h))
    case c <> cs False{} Nil{}:
      {==}
    case c <> cs False{} n <> us:
      L.and_intro(M.ch_eq(n, c), M.is_prefix(us, cs),
        L.and_elim_l(M.ch_eq(n, c), M.is_prefix(us, M.red(e, cs, 0n, M.is_prefix(e, cs))), h),
        agree(e, cs, M.is_prefix(e, cs), us,
          L.and_elim_r(M.ch_eq(n, c), M.is_prefix(us, M.red(e, cs, 0n, M.is_prefix(e, cs))), h)))

law hits_bracket:
  for +u: List<&2, M.Sym>
  for +t: List<&2, Nat>
  for +y: List<&2, M.Sym>
  for h: {Nat.is_le(1n+M.slen(u), M.tlen(t)) == True{} : Bool}
  {False{} == M.is_prefix(t, M.sym_append(u, M.RB{} <> y)) : Bool}

def hits_bracket(u, t, y, h):
  match u t:
    case Nil{} Nil{}:
      Empty.absurd({False{} == True{} : Bool}, L.false_ne_true(h))
    case Nil{} n <> ts:
      {==}
    case x <> us Nil{}:
      Empty.absurd({False{} == True{} : Bool}, L.false_ne_true(h))
    case x <> us n <> ts:
      %hits_bracket(us, ts, y, h) : {False{} == Bool.and(M.ch_eq(n, x), _) : Bool}
      Equal.sym(Bool, Bool.and(M.ch_eq(n, x), False{}), False{}, L.and_false_r(M.ch_eq(n, x)))

law skip_bracket:
  for +u: List<&2, M.Sym>
  for +t: List<&2, Nat>
  for +y: List<&2, M.Sym>
  for +h: {Nat.is_le(1n+M.slen(u), M.tlen(t)) == True{} : Bool}
  {M.occurs(t, y) == M.occurs(t, M.sym_append(u, M.RB{} <> y)) : Bool}

def skip_bracket(u, t, y, h):
  match u:
    case Nil{}:
      %hits_bracket(Nil{}, t, y, h) : {M.occurs(t, y) == Bool.or(_, M.occurs(t, y)) : Bool}
      {==}
    case x <> us:
      %hits_bracket(x <> us, t, y, h) : {M.occurs(t, y) == Bool.or(_, M.occurs(t, M.sym_append(us, M.RB{} <> y))) : Bool}
      skip_bracket(us, t, y, L.le_pred_l(1n+M.slen(us), M.tlen(t), h))

law skip_placeholder:
  for +t: List<&2, Nat>
  for +y: List<&2, M.Sym>
  for +h: {Nat.is_le(9n, M.tlen(t)) == True{} : Bool}
  {M.occurs(t, y) == M.occurs(t, M.sym_append(M.placeholder(), y)) : Bool}

def skip_placeholder(t, y, h):
  match t:
    case Nil{}:
      Empty.absurd({M.occurs(Nil{}, y) == M.occurs(Nil{}, M.sym_append(M.placeholder(), y)) : Bool}, L.false_ne_true(h))
    case n <> ts:
      skip_bracket(M.word(), n <> ts, y, h)

law prefix_nil:
  for +t: List<&2, Nat>
  for h: {Nat.is_le(9n, M.tlen(t)) == True{} : Bool}
  {M.is_prefix(t, Nil{}) == False{} : Bool}

def prefix_nil(t, h):
  match t:
    case Nil{}:
      Empty.absurd({True{} == False{} : Bool}, L.false_ne_true(h))
    case n <> ts:
      {==}

law impl_false:
  for a: Bool
  for +b: Bool
  for hi: {M.implies(a, b) == True{} : Bool}
  for hb: {False{} == b : Bool}
  {False{} == a : Bool}

def impl_false(a, b, hi, hb):
  match a:
    case True{}:
      Empty.absurd({False{} == True{} : Bool}, L.false_ne_true(Equal.trans(Bool, False{}, b, True{}, hb, hi)))
    case False{}:
      {==}

law contra:
  for x: Bool
  for +p: Bool
  for hp: {False{} == p : Bool}
  for f: {x == True{} : Bool} -> {p == True{} : Bool}
  {False{} == x : Bool}

def contra(x, p, hp, f):
  match x:
    case False{}:
      {==}
    case True{}:
      Empty.absurd({False{} == True{} : Bool}, L.false_ne_true(Equal.trans(Bool, False{}, p, True{}, hp, f({==}))))

law no_leak:
  for +t: List<&2, Nat>
  for +e: List<&2, Nat>
  for +s: List<&2, M.Sym>
  for k: Nat
  for hit: Bool
  for +hh: {hit == M.is_prefix(e, s) : Bool}
  for +hl: {Nat.is_le(9n, M.tlen(t)) == True{} : Bool}
  for +hc: {M.covers(t, e, s) == True{} : Bool}
  {M.occurs(t, M.red(e, s, k, hit)) == False{} : Bool}

def no_leak(t, e, s, k, hit, hh, hl, hc):
  match s k hit:
    case Nil{} _ _:
      prefix_nil(t, hl)
    case c <> cs 1n+j _:
      no_leak(t, e, cs, j, M.is_prefix(e, cs), {==}, hl,
        L.and_elim_r(M.implies(M.is_prefix(t, c <> cs), M.is_prefix(e, c <> cs)), M.covers(t, e, cs), hc))
    case c <> cs 0n True{}:
      +y = M.red(e, cs, Nat.sub(M.tlen(e), 1n), M.is_prefix(e, cs))
      %skip_placeholder(t, y, hl) : {_ == False{} : Bool}
      no_leak(t, e, cs, Nat.sub(M.tlen(e), 1n), M.is_prefix(e, cs), {==}, hl,
        L.and_elim_r(M.implies(M.is_prefix(t, c <> cs), M.is_prefix(e, c <> cs)), M.covers(t, e, cs), hc))
    case c <> cs 0n False{}:
      +y = M.red(e, cs, 0n, M.is_prefix(e, cs))
      +hp = impl_false(M.is_prefix(t, c <> cs), M.is_prefix(e, c <> cs),
        L.and_elim_l(M.implies(M.is_prefix(t, c <> cs), M.is_prefix(e, c <> cs)), M.covers(t, e, cs), hc), hh)
      %contra(M.is_prefix(t, c <> y), M.is_prefix(t, c <> cs), hp, hx => agree(e, c <> cs, False{}, t, hx)) : {Bool.or(_, M.occurs(t, y)) == False{} : Bool}
      no_leak(t, e, cs, 0n, M.is_prefix(e, cs), {==}, hl,
        L.and_elim_r(M.implies(M.is_prefix(t, c <> cs), M.is_prefix(e, c <> cs)), M.covers(t, e, cs), hc))

law impl_refl:
  for a: Bool
  {M.implies(a, a) == True{} : Bool}

def impl_refl(a):
  match a:
    case True{}:
      {==}
    case False{}:
      {==}

law covers_self:
  for +t: List<&2, Nat>
  for +s: List<&2, M.Sym>
  {M.covers(t, t, s) == True{} : Bool}

def covers_self(t, s):
  match s:
    case Nil{}:
      {==}
    case c <> cs:
      L.and_intro(M.implies(M.is_prefix(t, c <> cs), M.is_prefix(t, c <> cs)), M.covers(t, t, cs),
        impl_refl(M.is_prefix(t, c <> cs)), covers_self(t, cs))

law covers_absent:
  for +t: List<&2, Nat>
  for +e: List<&2, Nat>
  for +s: List<&2, M.Sym>
  for +h: {M.occurs(t, s) == False{} : Bool}
  {M.covers(t, e, s) == True{} : Bool}

def covers_absent(t, e, s, h):
  match s:
    case Nil{}:
      {==}
    case c <> cs:
      L.and_intro(M.implies(M.is_prefix(t, c <> cs), M.is_prefix(e, c <> cs)), M.covers(t, e, cs),
        %L.or_false_l(M.is_prefix(t, c <> cs), M.occurs(t, cs), h) : {M.implies(_, M.is_prefix(e, c <> cs)) == True{} : Bool}
        {==},
        covers_absent(t, e, cs, L.or_false_r(M.is_prefix(t, c <> cs), M.occurs(t, cs), h)))

def Laws.redact_hides_token(t, s, h):
  no_leak(t, t, s, 0n, M.is_prefix(t, s), {==}, h, covers_self(t, s))

def Laws.two_pass_hides_token(t, e, s, ht):
  +x = M.redact(t, s)
  no_leak(t, e, x, 0n, M.is_prefix(e, x), {==}, ht, covers_absent(t, e, x, Laws.redact_hides_token(t, s, ht)))

def Laws.two_pass_hides_escaped(t, e, s, he):
  Laws.redact_hides_token(e, M.redact(t, s), he)

law red_noop:
  for +t: List<&2, Nat>
  for +s: List<&2, M.Sym>
  for hit: Bool
  for +hh: {hit == M.is_prefix(t, s) : Bool}
  for +h: {M.occurs(t, s) == False{} : Bool}
  {M.red(t, s, 0n, hit) == s : List<&2, M.Sym>}

def red_noop(t, s, hit, hh, h):
  match s hit:
    case Nil{} _:
      {==}
    case c <> cs True{}:
      Empty.absurd({M.red(t, c <> cs, 0n, True{}) == c <> cs : List<&2, M.Sym>},
        L.false_ne_true(Equal.trans(Bool, False{}, M.is_prefix(t, c <> cs), True{},
          L.or_false_l(M.is_prefix(t, c <> cs), M.occurs(t, cs), h), Equal.sym(Bool, True{}, M.is_prefix(t, c <> cs), hh))))
    case c <> cs False{}:
      Equal.cong(List<&2, M.Sym>, List<&2, M.Sym>, x => c <> x, M.red(t, cs, 0n, M.is_prefix(t, cs)), cs,
        red_noop(t, cs, M.is_prefix(t, cs), {==}, L.or_false_r(M.is_prefix(t, c <> cs), M.occurs(t, cs), h)))

def Laws.redact_idempotent(t, s, h):
  +x = M.redact(t, s)
  red_noop(t, x, M.is_prefix(t, x), {==}, Laws.redact_hides_token(t, s, h))

def Laws.jbytes_le6(s):
  match s:
    case Nil{}:
      {==}
    case M.Lead{} <> M.Trail{} <> r:
      L.le_plus(8n, M.jbytes(r), M.times(6n, M.ulen(r)), Laws.jbytes_le6(r))
    case M.Lead{} <> Nil{}:
      {==}
    case M.Lead{} <> M.Lead{} <> r:
      Laws.jbytes_le6(M.Lead{} <> r)
    case M.Lead{} <> M.Plain{} <> r:
      Laws.jbytes_le6(M.Plain{} <> r)
    case M.Lead{} <> M.Esc{} <> r:
      Laws.jbytes_le6(M.Esc{} <> r)
    case M.Lead{} <> M.Ctl{} <> r:
      Laws.jbytes_le6(M.Ctl{} <> r)
    case M.Lead{} <> M.Two{} <> r:
      Laws.jbytes_le6(M.Two{} <> r)
    case M.Lead{} <> M.Three{} <> r:
      Laws.jbytes_le6(M.Three{} <> r)
    case M.Trail{} <> r:
      Laws.jbytes_le6(r)
    case M.Plain{} <> r:
      L.le_plus(5n, M.jbytes(r), M.times(6n, M.ulen(r)), Laws.jbytes_le6(r))
    case M.Esc{} <> r:
      L.le_plus(4n, M.jbytes(r), M.times(6n, M.ulen(r)), Laws.jbytes_le6(r))
    case M.Ctl{} <> r:
      Laws.jbytes_le6(r)
    case M.Two{} <> r:
      L.le_plus(4n, M.jbytes(r), M.times(6n, M.ulen(r)), Laws.jbytes_le6(r))
    case M.Three{} <> r:
      L.le_plus(3n, M.jbytes(r), M.times(6n, M.ulen(r)), Laws.jbytes_le6(r))

def Laws.jbytes_le3(s, h):
  match s:
    case Nil{}:
      {==}
    case M.Lead{} <> M.Trail{} <> r:
      L.le_plus(2n, M.jbytes(r), M.times(3n, M.ulen(r)), Laws.jbytes_le3(r, h))
    case M.Lead{} <> Nil{}:
      Empty.absurd({Nat.is_le(M.jbytes(M.Lead{} <> Nil{}), M.times(3n, M.ulen(M.Lead{} <> Nil{}))) == True{} : Bool}, L.false_ne_true(h))
    case M.Lead{} <> M.Lead{} <> r:
      Empty.absurd({Nat.is_le(M.jbytes(M.Lead{} <> M.Lead{} <> r), M.times(3n, M.ulen(M.Lead{} <> M.Lead{} <> r))) == True{} : Bool}, L.false_ne_true(h))
    case M.Lead{} <> M.Plain{} <> r:
      Empty.absurd({Nat.is_le(M.jbytes(M.Lead{} <> M.Plain{} <> r), M.times(3n, M.ulen(M.Lead{} <> M.Plain{} <> r))) == True{} : Bool}, L.false_ne_true(h))
    case M.Lead{} <> M.Esc{} <> r:
      Empty.absurd({Nat.is_le(M.jbytes(M.Lead{} <> M.Esc{} <> r), M.times(3n, M.ulen(M.Lead{} <> M.Esc{} <> r))) == True{} : Bool}, L.false_ne_true(h))
    case M.Lead{} <> M.Ctl{} <> r:
      Empty.absurd({Nat.is_le(M.jbytes(M.Lead{} <> M.Ctl{} <> r), M.times(3n, M.ulen(M.Lead{} <> M.Ctl{} <> r))) == True{} : Bool}, L.false_ne_true(h))
    case M.Lead{} <> M.Two{} <> r:
      Empty.absurd({Nat.is_le(M.jbytes(M.Lead{} <> M.Two{} <> r), M.times(3n, M.ulen(M.Lead{} <> M.Two{} <> r))) == True{} : Bool}, L.false_ne_true(h))
    case M.Lead{} <> M.Three{} <> r:
      Empty.absurd({Nat.is_le(M.jbytes(M.Lead{} <> M.Three{} <> r), M.times(3n, M.ulen(M.Lead{} <> M.Three{} <> r))) == True{} : Bool}, L.false_ne_true(h))
    case M.Trail{} <> r:
      Empty.absurd({Nat.is_le(M.jbytes(M.Trail{} <> r), M.times(3n, M.ulen(M.Trail{} <> r))) == True{} : Bool}, L.false_ne_true(h))
    case M.Ctl{} <> r:
      Empty.absurd({Nat.is_le(M.jbytes(M.Ctl{} <> r), M.times(3n, M.ulen(M.Ctl{} <> r))) == True{} : Bool}, L.false_ne_true(h))
    case M.Plain{} <> r:
      L.le_plus(2n, M.jbytes(r), M.times(3n, M.ulen(r)), Laws.jbytes_le3(r, h))
    case M.Esc{} <> r:
      L.le_plus(1n, M.jbytes(r), M.times(3n, M.ulen(r)), Laws.jbytes_le3(r, h))
    case M.Two{} <> r:
      L.le_plus(1n, M.jbytes(r), M.times(3n, M.ulen(r)), Laws.jbytes_le3(r, h))
    case M.Three{} <> r:
      Laws.jbytes_le3(r, h)

law sum_mono:
  for +xs: List<&2, Nat>
  for +ys: List<&2, Nat>
  for +h: {M.all_le(xs, ys) == True{} : Bool}
  {Nat.is_le(M.sum(xs), M.sum(ys)) == True{} : Bool}

def sum_mono(xs, ys, h):
  match xs ys:
    case Nil{} Nil{}:
      {==}
    case Nil{} y <> yr:
      Empty.absurd({Nat.is_le(0n, Nat.add(y, M.sum(yr))) == True{} : Bool}, L.false_ne_true(h))
    case x <> xr Nil{}:
      Empty.absurd({Nat.is_le(Nat.add(x, M.sum(xr)), 0n) == True{} : Bool}, L.false_ne_true(h))
    case x <> xr y <> yr:
      L.add_mono(x, M.sum(xr), y, M.sum(yr),
        L.and_elim_l(Nat.is_le(x, y), M.all_le(xr, yr), h),
        sum_mono(xr, yr, L.and_elim_r(Nat.is_le(x, y), M.all_le(xr, yr), h)))

law times_mono:
  for +k: Nat
  for +a: Nat
  for +b: Nat
  for +h: {Nat.is_le(a, b) == True{} : Bool}
  {Nat.is_le(M.times(k, a), M.times(k, b)) == True{} : Bool}

def times_mono(k, a, b, h):
  match a b:
    case 0n _:
      L.le_zero(M.times(k, b))
    case 1n+p 0n:
      Empty.absurd({Nat.is_le(M.times(k, 1n+p), 0n) == True{} : Bool}, L.false_ne_true(h))
    case 1n+p 1n+q:
      L.add_mono(k, M.times(k, p), k, M.times(k, q), L.le_refl(k), times_mono(k, p, q, h))

law third:
  for +l: Nat
  for +m: Nat
  for +h: {Nat.is_le(M.times(3n, l), Nat.add(M.times(3n, m), 2n)) == True{} : Bool}
  {Nat.is_le(l, m) == True{} : Bool}

def third(l, m, h):
  match l m:
    case 0n _:
      L.le_zero(m)
    case 1n+p 0n:
      Empty.absurd({Nat.is_le(1n+p, 0n) == True{} : Bool}, L.false_ne_true(h))
    case 1n+p 1n+q:
      third(p, q, h)

def Laws.skip_token_fits(xs, len, h, b64):
  +lim = Nat.add(M.times(4n, M.sum(M.token_max())), 2n)
  third(len, 20000n,
    L.le_trans(M.times(3n, len), Nat.add(M.times(4n, M.sum(xs)), 2n), Nat.add(M.times(3n, 20000n), 2n), b64,
      L.le_trans(Nat.add(M.times(4n, M.sum(xs)), 2n), lim, Nat.add(M.times(3n, 20000n), 2n),
        L.add_mono(M.times(4n, M.sum(xs)), 2n, M.times(4n, M.sum(M.token_max())), 2n,
          times_mono(4n, M.sum(xs), M.sum(M.token_max()), sum_mono(xs, M.token_max(), h)), {==}),
        {==})))

def Laws.response_fits(xs, h):
  L.le_trans(M.sum(xs), M.sum(M.response_max()), 100000n, sum_mono(xs, M.response_max(), h), {==})

def Laws.scope_preserved(group, entity, next, input, h):
  match group:
    case None{}:
      {==}
    case Some{g}:
      h

def Laws.retry_delay_le(ms):
  match ms:
    case M.NaN{}:
      {==}
    case M.Neg{m}:
      {==}
    case M.Pos{m}:
      L.min_le_l(5000n, m)
