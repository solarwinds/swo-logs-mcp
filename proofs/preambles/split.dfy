ghost predicate MatchesAt(s: string, d: string, i: int)
{
  0 <= i && i + |d| <= |s| && s[i..i + |d|] == d
}

ghost predicate Occurs(s: string, d: string)
{
  exists i :: 0 <= i && MatchesAt(s, d, i)
}

function FirstMatchFrom(s: string, d: string, from: nat): (r: int)
  requires |d| > 0
  decreases |s| - from
  ensures r == -1 ==> forall i :: from <= i ==> !MatchesAt(s, d, i)
  ensures r != -1 ==> from <= r && MatchesAt(s, d, r) && forall i :: from <= i < r ==> !MatchesAt(s, d, i)
{
  if from + |d| > |s| then -1
  else if s[from..from + |d|] == d then from
  else FirstMatchFrom(s, d, from + 1)
}

function SeqJoin(s: seq<string>, sep: string): string
  decreases |s|
{
  if |s| == 0 then ""
  else if |s| == 1 then s[0]
  else s[0] + sep + SeqJoin(s[1..], sep)
}

opaque function StringSplit(s: string, d: string): (r: seq<string>)
  requires |d| > 0
  decreases |s|
  ensures |r| >= 1
  ensures SeqJoin(r, d) == s
  ensures forall k :: 0 <= k < |r| ==> !Occurs(r[k], d)
{
  var i := FirstMatchFrom(s, d, 0);
  if i == -1 then
    [s]
  else
    var head := s[..i];
    var rest := StringSplit(s[i + |d|..], d);
    assert forall j :: !MatchesAt(head, d, j) by {
      forall j | MatchesAt(head, d, j) ensures false {
        assert head[j..j + |d|] == s[j..j + |d|];
        assert MatchesAt(s, d, j);
      }
    }
    assert s == head + d + s[i + |d|..];
    [head] + rest
}
