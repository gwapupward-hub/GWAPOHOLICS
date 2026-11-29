# G4 — Bayesian intelligence: validated posteriors and the hierarchical design

**The posteriors below describe Monte Carlo uncertainty about a synthetic model under its own assumptions. They are not evidence about players.** No player observation exists: there is no authorized rollout and no telemetry. No placeholder counts are used anywhere; every count is an exact G1 count.

## 1. Validation against trusted references

| Check | Result |
| --- | --- |
| Two independent JS algorithms: the integer-shape Beta–Binomial identity (`insolvencyPosterior`, from the candidate) and a Lentz continued-fraction regularised incomplete beta with a Lanczos log-gamma (`betaCdf`, `betaQuantile`, new) | both implemented in `scripts/gwap-econometrics-bayes.mjs` |
| Reference: **SciPy 1.14.1** (`scipy.stats.beta`), 54 cases: 18 count pairs (0/0 to 12,230/100,000) × 3 priors | pinned in `evidence/econometrics/beta-reference-scipy.json` by `scripts/reference/beta_reference.py` |
| Agreement, general algorithm | 95 % interval endpoints ≤ 1e-13; tail probabilities ≤ 5e-12 |
| Agreement, integer identity | ≤ 3e-11 |
| Every G1 cell × every prior (72 posteriors) recomputed in SciPy | max absolute difference **1.65e-13** (`g4-scipy-crosscheck.json`) |
| Analytic identities | Beta(1, n) and Beta(a, 1) closed forms, symmetry, log Γ(10) = log 9! (tested) |

## 2. The four ratified cells (minimum entry capital, 100,000 founders each, 30 days)

| Cell | Insolvencies / founders | Band (OC-D-002) | Posterior mean (uniform) | 95 % credible interval | P(p > 5 %) | P(p > 8 %) |
| --- | ---: | --- | ---: | --- | ---: | ---: |
| Scheduled, conservative | 0 / 100,000 | below target | 0.00001 | [0.00000, 0.00004] | ≈ 0 | ≈ 0 |
| Scheduled, adaptive | 1,362 / 100,000 | below target | 0.01363 | [0.01292, 0.01436] | ≈ 0 | ≈ 0 |
| Flexible, conservative | 7,495 / 100,000 | **monitor (5–8 %)** | 0.07496 | [0.07333, 0.07660] | ≈ 1 | 1.4e-9 |
| Flexible, adaptive | 12,086 / 100,000 | **review (> 8 %)** | 0.12087 | [0.11885, 0.12290] | ≈ 1 | ≈ 1 |

**Prior sensitivity** (uniform Beta(1, 1), Jeffreys Beta(½, ½), weakly informative target-centred Beta(1, 19)): the largest change in the four ratified cells' means is below 3e-5, and in any of the 24 cells below 2e-4 (the adversarial distress-seeking cells, whose rates near 1 sit furthest from the target-centred prior). At this sample size the prior is practically irrelevant. That will **not** be true for the first real cohorts, which is why the hierarchical model below is needed before real data is interpreted.

All 24 cells, with all three priors: `evidence/econometrics/g4-bayesian.json`.

## 3. What these posteriors may and may not be used for

* **May:** state whether the model, as specified, misses the 5 % target, with its Monte Carlo uncertainty. It does, for the flexible supplier at minimum capital.
* **May not:** compare cells by differencing these marginals (paired dice make the cells dependent); describe players; justify an automatic change; be pooled with any real cohort.

## 4. Hierarchical model architecture (prepared, not run: no real data)

**Unit of observation:** a founder who opened a business, followed for a fixed horizon (or right-censored at the analysis date), with outcome *ever below 100 G*. Cohort keys: supplier `s`, strategy class `k` (inferred from behaviour, with misclassification acknowledged), opening-capital band `c`, policy version `v`, cohort week `w`.

**Model (binomial-logit, partial pooling):**

```
y[s,k,c] ~ Binomial(n[s,k,c], p[s,k,c])
logit p[s,k,c] = μ + α_s + β_k + γ_c + (αβ)_{s,k} + δ_v
α_s, β_k, γ_c ~ Normal(0, σ_main),   (αβ)_{s,k} ~ Normal(0, σ_int),   δ_v ~ Normal(0, σ_version)
μ ~ Normal(logit 0.05, 1.5),  σ_main, σ_int, σ_version ~ Half-Normal(0, 1)
```

* Interactions are shrunk more strongly than main effects; a supplier × strategy effect is only reported if its posterior excludes zero **and** survives the prior-sensitivity check (σ priors scaled ×0.5 and ×2).
* Censoring: founders followed for less than the horizon contribute through a discrete-time hazard version of the same linear predictor (per-day hazard, logit link), not as completed non-failures.
* **Validation before use:** simulation-based calibration on synthetic G1/G2 cohorts (where the truth is known), prior-predictive checks, posterior-predictive checks against held-out weeks, and the R-hat / effective-sample-size diagnostics of whichever sampler is chosen. MCMC only if the conjugate or Laplace approximations fail the checks.
* **Synthetic as prior information:** if ever used, the G1 rates enter only as an explicitly down-weighted prior (a stated effective sample size), never as pooled observations.
* **Decision outputs:** P(p > 5 %) and P(p > 8 %) per supplier at comparable capital and horizon, the tolerance for "material deterioration" fixed *before* release (OC-D-002), and no automatic policy action.

## 5. Outstanding

Real counts, a censoring-aware data extract, the chosen sampler, the release tolerance and the minimum real sample per cell (the G5 contract uses 30 for display) are not available yet.
