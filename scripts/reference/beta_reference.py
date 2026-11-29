#!/usr/bin/env python3
"""GwapEconometrics G4: trusted reference values for Beta posteriors, from SciPy.

Not part of the product or CI. Run in a scratch virtualenv with SciPy installed:
    python3 scripts/reference/beta_reference.py > docs/operation-capital/evidence/econometrics/beta-reference-scipy.json
The JSON it writes is pinned in the repository and the JavaScript implementation is tested against it.
"""
import json, sys
import scipy, numpy
from scipy.stats import beta

# (failures, founders) pairs: edge cases, a symmetric case, and counts of the size the four-cell baseline produces.
COUNTS = [(0, 0), (0, 1), (1, 1), (0, 10), (5, 10), (50, 100), (0, 10000), (1, 10000), (134, 10000), (500, 10000),
          (758, 10000), (1223, 10000), (2502, 10000), (9999, 10000), (0, 100000), (1340, 100000), (7580, 100000), (12230, 100000)]
PRIORS = {"uniform": (1.0, 1.0), "jeffreys": (0.5, 0.5), "target-centred-weak": (1.0, 19.0)}
TARGET = 0.05
rows = []
for name, (a0, b0) in PRIORS.items():
    for f, n in COUNTS:
        a, b = a0 + f, b0 + n - f
        rows.append({"prior": name, "failures": f, "founders": n, "alpha": a, "beta": b,
                     "mean": a / (a + b), "q025": float(beta.ppf(0.025, a, b)), "q975": float(beta.ppf(0.975, a, b)),
                     "cdfAtTarget": float(beta.cdf(TARGET, a, b)), "sfAtTarget": float(beta.sf(TARGET, a, b)),
                     "cdfAt0_08": float(beta.cdf(0.08, a, b))})
json.dump({"generator": "scripts/reference/beta_reference.py", "scipy": scipy.__version__, "numpy": numpy.__version__,
           "python": sys.version.split()[0], "target": TARGET, "rows": rows}, sys.stdout, indent=1)
print()
