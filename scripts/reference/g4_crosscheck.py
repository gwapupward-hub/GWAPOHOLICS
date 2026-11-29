#!/usr/bin/env python3
"""Recomputes every G4 cell posterior with SciPy from the pinned G1 counts (run in a scratch venv with SciPy)."""
import json, sys
import scipy
from scipy.stats import beta
g4 = json.load(open("docs/operation-capital/evidence/econometrics/g4-bayesian.json"))
worst = 0.0
for c in g4["cells"]:
    for name, p in g4["priors"].items():
        a, b = p["alpha"] + c["failures"], p["beta"] + c["founders"] - c["failures"]
        js = c["byPrior"][name]
        ref = [beta.ppf(0.025, a, b), beta.ppf(0.975, a, b), beta.sf(0.05, a, b), beta.sf(0.08, a, b)]
        got = js["credibleInterval95"] + [js["probabilityAboveTarget"], js["probabilityAboveReview"]]
        worst = max(worst, max(abs(x - y) for x, y in zip(ref, got)))
json.dump({"scipy": scipy.__version__, "cellsChecked": len(g4["cells"]), "priors": len(g4["priors"]), "maxAbsoluteDifference": worst, "g4RunHash": g4["runHash"]}, sys.stdout, indent=1); print()
