\version "2.24.0"
#(set-global-staff-size 27)
\paper { #(set-paper-size "a4") top-margin = 16 bottom-margin = 16 left-margin = 16 right-margin = 16 system-system-spacing.basic-distance = #20 }
\header { title = "Minuet in G" subtitle = "(test score)" composer = "C. Petzold" tagline = ##f }
rh = \relative c'' {
  \key g \major \time 3/4
  d4-5^\markup { \italic "가볍게, 2마디를 한 호흡으로" } g,8-1 a b c | d4 g, g | e'4 c8 d e fis | g4 g, g |
  c4-4 d8 c b a | b4 c8 b a g | fis4 g8 a b g | b4 a2 | \break
  d4\mf g,8 a b c | d4 g, g | e'4 c8 d e fis | g4 g, g |
  c4 d8 c b a | b4 c8 b a g | a4 b8 a g fis | g2. \bar "||" \break
  b'4^\markup { \italic "한 단계 크게" } g8 a b g | a4 d,8 e fis d | g4 e8 fis g d | cis4 b8 cis a4 |
  a8 b cis d e fis | g4 fis e | fis4 a, cis | d2. | \break
  d4 g,8 fis g4 | e'4 g,8 fis g4 | d'4 c b | a8 g fis g a4 |
  d,8 e fis g a b | c4 b a | b8 d g,4 fis | g2. \bar "|."
}
lh = \relative c' {
  \key g \major \time 3/4 \clef bass
  <g b d>2 a4 | b2. | c2. | b2. | a2. | g2. | d'4 b g | d'4 d,8 c' b a |
  b2 a4 | g4 b g | c2. | b4 c8 b a g | a2 fis4 | g2 b4 | c4 d d, | g2 g,4 |
  g'2. | fis2. | e4 g e | a2 a,4 | a'2. | b4 d cis | d4 fis, a | d4 d, c'! |
  b2 b4 | c2 c4 | b4 a g | d'2 r4 | d,2 r4 | e4 g fis | g4 b, d | g4 d g, |
}
\score { \new PianoStaff << \new Staff \rh \new Staff \lh >> \layout { } }
