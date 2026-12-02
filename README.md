[![bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Hassanxj/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Hassanxj/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram solver

Entry for the [make.fun nonogram solver bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202) (2 December 2026).

A single-file Node program (`main.ts`, plain JavaScript, stdlib only) that solves a set of 10 nonogram puzzles in one run: exact DP line solving propagated to a fixed point, full probing at the root, then depth-first search over single-cell branches. All work budgets are fixed counts scaled by grid size — never the clock — so two runs are byte-identical.

Practice set: 600,000 / 1,000,000 (solves the 15–25, 20–30 and 40–50 tiers; the 60–70 tier is beyond line-solve/probe/DFS within the 60 s wall and fails fast instead of eating it). House baseline line-guess 1.0.0 scores 200,000 on the same practice set.
