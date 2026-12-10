import Base

def disc(b: Bool) -> Type:
  match b:
    case False{}:
      Unit
    case True{}:
      Empty

law false_ne_true:
  for h: {False{} == True{} : Bool}
  Empty

def false_ne_true(h):
  %h : disc(_)
  Unit{}

law le_zero:
  for +a: Nat
  {Nat.is_le(0n, a) == True{} : Bool}

def le_zero(a):
  match a:
    case 0n:
      {==}
    case 1n+p:
      {==}

law le_refl:
  for +a: Nat
  {Nat.is_le(a, a) == True{} : Bool}

def le_refl(a):
  match a:
    case 0n:
      {==}
    case 1n+p:
      le_refl(p)

law le_succ:
  for +a: Nat
  for +b: Nat
  for h: {Nat.is_le(a, b) == True{} : Bool}
  {Nat.is_le(a, 1n+b) == True{} : Bool}

def le_succ(a, b, h):
  match a b:
    case 0n _:
      {==}
    case 1n+p 0n:
      Empty.absurd({Nat.is_le(1n+p, 1n) == True{} : Bool}, false_ne_true(h))
    case 1n+p 1n+q:
      le_succ(p, q, h)

law le_trans:
  for +a: Nat
  for +b: Nat
  for +c: Nat
  for ab: {Nat.is_le(a, b) == True{} : Bool}
  for bc: {Nat.is_le(b, c) == True{} : Bool}
  {Nat.is_le(a, c) == True{} : Bool}

def le_trans(a, b, c, ab, bc):
  match a b c:
    case 0n _ _:
      le_zero(c)
    case 1n+p 0n _:
      Empty.absurd({Nat.is_le(1n+p, c) == True{} : Bool}, false_ne_true(ab))
    case 1n+p 1n+q 0n:
      Empty.absurd({Nat.is_le(1n+p, 0n) == True{} : Bool}, false_ne_true(bc))
    case 1n+p 1n+q 1n+r:
      le_trans(p, q, r, ab, bc)

law le_pred_l:
  for +a: Nat
  for +b: Nat
  for h: {Nat.is_le(1n+a, b) == True{} : Bool}
  {Nat.is_le(a, b) == True{} : Bool}

def le_pred_l(a, b, h):
  le_trans(a, 1n+a, b, le_succ(a, a, le_refl(a)), h)

law le_plus:
  for +k: Nat
  for +a: Nat
  for +b: Nat
  for +h: {Nat.is_le(a, b) == True{} : Bool}
  {Nat.is_le(a, Nat.add(k, b)) == True{} : Bool}

def le_plus(k, a, b, h):
  match k:
    case 0n:
      h
    case 1n+p:
      le_succ(a, Nat.add(p, b), le_plus(p, a, b, h))

law min_le_l:
  for +a: Nat
  for +b: Nat
  {Nat.is_le(Nat.min(a, b), a) == True{} : Bool}

def min_le_l(a, b):
  match a b:
    case 0n _:
      {==}
    case 1n+p 0n:
      {==}
    case 1n+p 1n+q:
      min_le_l(p, q)

law min_le_r:
  for +a: Nat
  for +b: Nat
  {Nat.is_le(Nat.min(a, b), b) == True{} : Bool}

def min_le_r(a, b):
  match a b:
    case 0n _:
      le_zero(b)
    case 1n+p 0n:
      {==}
    case 1n+p 1n+q:
      min_le_r(p, q)

law sub_zero:
  for +a: Nat
  {a == Nat.sub(a, 0n) : Nat}

def sub_zero(a):
  match a:
    case 0n:
      {==}
    case 1n+p:
      {==}

law sub1_le:
  for +a: Nat
  {Nat.is_le(Nat.sub(a, 1n), a) == True{} : Bool}

def sub1_le(a):
  match a:
    case 0n:
      {==}
    case 1n+p:
      %sub_zero(p) : {Nat.is_le(_, 1n+p) == True{} : Bool}
      le_succ(p, p, le_refl(p))

law le_flip:
  for +a: Nat
  for +b: Nat
  for h: {False{} == Nat.is_le(a, b) : Bool}
  {Nat.is_le(b, a) == True{} : Bool}

def le_flip(a, b, h):
  match a b:
    case 0n _:
      Empty.absurd({Nat.is_le(b, 0n) == True{} : Bool}, false_ne_true(%le_zero(b) : {False{} == _ : Bool}; h))
    case 1n+p 0n:
      {==}
    case 1n+p 1n+q:
      le_flip(p, q, h)

law add_mono:
  for +a: Nat
  for +b: Nat
  for +c: Nat
  for +d: Nat
  for +ac: {Nat.is_le(a, c) == True{} : Bool}
  for +bd: {Nat.is_le(b, d) == True{} : Bool}
  {Nat.is_le(Nat.add(a, b), Nat.add(c, d)) == True{} : Bool}

def add_mono(a, b, c, d, ac, bd):
  match a c:
    case 0n _:
      le_plus(c, b, d, bd)
    case 1n+p 0n:
      Empty.absurd({Nat.is_le(1n+Nat.add(p, b), d) == True{} : Bool}, false_ne_true(ac))
    case 1n+p 1n+q:
      add_mono(p, b, q, d, ac, bd)

law and_intro:
  for a: Bool
  for b: Bool
  for ha: {a == True{} : Bool}
  for hb: {b == True{} : Bool}
  {Bool.and(a, b) == True{} : Bool}

def and_intro(a, b, ha, hb):
  match a:
    case True{}:
      hb
    case False{}:
      Empty.absurd({Bool.and(False{}, b) == True{} : Bool}, false_ne_true(ha))

law and_elim_l:
  for a: Bool
  for b: Bool
  for h: {Bool.and(a, b) == True{} : Bool}
  {a == True{} : Bool}

def and_elim_l(a, b, h):
  match a:
    case True{}:
      {==}
    case False{}:
      Empty.absurd({False{} == True{} : Bool}, false_ne_true(h))

law and_elim_r:
  for a: Bool
  for b: Bool
  for h: {Bool.and(a, b) == True{} : Bool}
  {b == True{} : Bool}

def and_elim_r(a, b, h):
  match a:
    case True{}:
      h
    case False{}:
      Empty.absurd({b == True{} : Bool}, false_ne_true(h))

law and_false_r:
  for a: Bool
  {Bool.and(a, False{}) == False{} : Bool}

def and_false_r(a):
  match a:
    case True{}:
      {==}
    case False{}:
      {==}

law or_true_r:
  for a: Bool
  {Bool.or(a, True{}) == True{} : Bool}

def or_true_r(a):
  match a:
    case True{}:
      {==}
    case False{}:
      {==}

law or_false_l:
  for a: Bool
  for b: Bool
  for h: {Bool.or(a, b) == False{} : Bool}
  {False{} == a : Bool}

def or_false_l(a, b, h):
  match a:
    case False{}:
      {==}
    case True{}:
      Empty.absurd({False{} == True{} : Bool}, false_ne_true(Equal.sym(Bool, True{}, False{}, h)))

law or_false_r:
  for a: Bool
  for b: Bool
  for h: {Bool.or(a, b) == False{} : Bool}
  {b == False{} : Bool}

def or_false_r(a, b, h):
  match a:
    case False{}:
      h
    case True{}:
      Empty.absurd({b == False{} : Bool}, false_ne_true(Equal.sym(Bool, True{}, False{}, h)))
