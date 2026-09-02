# Configuration for the new events (400m, 400H, 110H/100H, 60H).
# Keeps the same spirit as xgb_params_100m / xgb_params_200m in services.py,
# but generalized so one function can serve any event instead of hardcoding
# a branch per event.

# --- XGBoost hyperparameters, chosen via 5-fold CV grid search on our data ---
# (see /train/tune.py for the search script; MAE below is cross-validated,
#  not train-set error)
xgb_params_400m = {
    "max_depth": 5, "learning_rate": 0.05, "n_estimators": 100,
    "subsample": 0.7, "colsample_bytree": 1.0, "min_child_weight": 3,
}  # CV MAE ~0.40s (n=5059)

xgb_params_400h_m = {
    "max_depth": 3, "learning_rate": 0.05, "n_estimators": 100,
    "subsample": 0.7, "colsample_bytree": 1.0, "min_child_weight": 3,
}  # CV MAE ~0.48s (n=2661)

xgb_params_400h_w = {
    "max_depth": 3, "learning_rate": 0.1, "n_estimators": 100,
    "subsample": 1.0, "colsample_bytree": 1.0, "min_child_weight": 3,
}  # CV MAE ~0.56s (n=2499)

xgb_params_110h = {
    "max_depth": 3, "learning_rate": 0.05, "n_estimators": 300,
    "subsample": 0.7, "colsample_bytree": 1.0, "min_child_weight": 5,
}  # CV MAE ~0.09s (n=3874)

xgb_params_100h = {
    "max_depth": 3, "learning_rate": 0.05, "n_estimators": 300,
    "subsample": 0.7, "colsample_bytree": 1.0, "min_child_weight": 5,
}  # CV MAE ~0.09s (n=3603)

xgb_params_60h_m = {
    "max_depth": 5, "learning_rate": 0.05, "n_estimators": 100,
    "subsample": 0.7, "colsample_bytree": 1.0, "min_child_weight": 3,
}  # CV MAE ~0.06s (n=515 -- small dataset, revisit as more races are added)

xgb_params_60h_w = {
    "max_depth": 5, "learning_rate": 0.05, "n_estimators": 100,
    "subsample": 0.7, "colsample_bytree": 1.0, "min_child_weight": 3,
}  # CV MAE ~0.13s (n=380 -- small dataset, revisit as more races are added)

# --- Event registry ---------------------------------------------------------
# "points": the ONLY columns allowed as model input/target (excludes the
#            derived interval columns like "100m-200m", which stay in the CSV
#            for reference/UI but must never be fed to the model as a feature
#            or target -- they are arithmetically dependent on the points).
EVENT_CONFIG = {
    "400m": {
        "csv_path": "400m_combined.csv",
        # "180m"/"220m" are not measured directly -- they're derived via
        # quadratic (Lagrange) interpolation from each race's own 150/200/250m
        # splits, only when all three are present. Validated by testing the
        # identical method (3 anchors 50m apart, evaluate 30m past the first /
        # 20m past the middle) against the 100m dataset's real 10m-resolution
        # splits, where the true values ARE known: MAE ~0.033-0.05s. We did NOT
        # apply the bias-correction that dropped that to ~0.01s in validation,
        # because calibrating it requires real 180m/220m ground truth, which we
        # don't have for the 400m's 150-250m race phase (a different part of
        # the velocity curve than the 100m validation range) -- using the
        # 100m-derived correction there would be an unjustified assumption.
        "points": ["50m", "100m", "150m", "180m", "200m", "220m", "250m", "300m", "350m", "400m",
                   # Intervals are now valid TARGETS too (previously input-only): a person can ask
                   # "what will my 300-350m split be" the same way they can ask for "300m" itself.
                   "50m-100m", "100m-150m", "150m-200m", "200m-250m", "250m-300m", "300m-350m", "350m-400m",
                   "50m-150m", "100m-200m", "150m-250m", "200m-300m", "250m-350m", "300m-400m",
                   "0-200m", "200-400m"],
        "xgb_params": xgb_params_400m,
    },
    "400h_m": {
        "csv_path": "mens_400h.csv",
        "points": ["H1", "H2", "H3", "H4", "H5", "200m", "H6", "H7", "H8", "H9", "H10",
                   "Run-In", "Official Time",
                   "H1-H2", "H2-H3", "H3-H4", "H4-H5", "H6-H7", "H7-H8",
                   "H8-H9", "H9-H10", "H10-Run-In", "H1-H4", "H4-H7", "H7-H10"],
        "xgb_params": xgb_params_400h_m,
    },
    "400h_w": {
        "csv_path": "womens_400h.csv",
        "points": ["H1", "H2", "H3", "H4", "H5", "200m", "H6", "H7", "H8", "H9", "H10",
                   "Run-In", "Official Time",
                   "H1-H2", "H2-H3", "H3-H4", "H4-H5", "H6-H7", "H7-H8",
                   "H8-H9", "H9-H10", "H10-Run-In", "H1-H4", "H4-H7", "H7-H10"],
        "xgb_params": xgb_params_400h_w,
    },
    "110h_m": {
        "csv_path": "mens_110h.csv",
        "points": ["H1", "H2", "H3", "H4", "H5", "H6", "H7", "H8", "H9", "H10",
                   "Run-In", "Official Time",
                   "H1-H2", "H2-H3", "H3-H4", "H4-H5", "H5-H6", "H6-H7", "H7-H8",
                   "H8-H9", "H9-H10", "H10-Run-In", "H1-H4", "H4-H7", "H7-H10"],
        "xgb_params": xgb_params_110h,
    },
    "100h_w": {
        "csv_path": "womens_100h.csv",
        "points": ["H1", "H2", "H3", "H4", "H5", "H6", "H7", "H8", "H9", "H10",
                   "Run-In", "Official Time",
                   "H1-H2", "H2-H3", "H3-H4", "H4-H5", "H5-H6", "H6-H7", "H7-H8",
                   "H8-H9", "H9-H10", "H10-Run-In", "H1-H4", "H4-H7", "H7-H10"],
        "xgb_params": xgb_params_100h,
    },
    "60h_m": {
        "csv_path": "mens_60h.csv",
        "points": ["H1", "H2", "H3", "H4", "H5", "Run-In", "Official Time",
                   "H1-H2", "H2-H3", "H3-H4", "H4-H5", "H5-Run-In", "H1-H4"],
        "xgb_params": xgb_params_60h_m,
    },
    "60h_w": {
        "csv_path": "womens_60h.csv",
        "points": ["H1", "H2", "H3", "H4", "H5", "Run-In", "Official Time",
                   "H1-H2", "H2-H3", "H3-H4", "H4-H5", "H5-Run-In", "H1-H4"],
        "xgb_params": xgb_params_60h_w,
    },
}

# --- Cross-event bridges -----------------------------------------------------
# Only between events that share the same technique/mechanics. The first five
# hurdles of 110H/100H are the SAME physical positions as the five hurdles of
# 60H (13.72m to H1, 9.14m spacing for men; 13.00m/8.50m for women), so H1-H5
# is a legitimate shared column between the two -- unlike 100m/200m, no separate
# "*" pseudo-column is needed, we bridge directly on H1..H5.
#
# "adjustments" maps a shared point -> seconds ADDED when translating a value
# FROM the bridged event's own scale TO this event's scale (i.e. native_value =
# bridged_value + adjustments[point]). 0.0 means no adjustment is applied.
#
# No adjustment for 60H<->110H/100H. We checked for a systematic offset the same
# way the 100m/200m one was presumably derived (there IS a physical reason for
# that one: a 100m split run within a 200m race is deliberately not run
# flat-out, plus it includes the curve). For 60H vs 110H/100H there's no
# equivalent mechanism -- same start, same first 5 hurdles, same effort. We
# verified empirically: comparing each athlete's own best 60H run against their
# own best 110H/100H run (212 men, 191 women with times in both), the MEDIAN
# difference at every single hurdle (H1-H5) is 0.00s (men) to -0.04s (women) --
# negligible. The small negative *means* elsewhere are pulled by a handful of
# outliers, not a real effect.
BRIDGES = {
    "60h_m":  {"bridge_to": "110h_m", "shared_points": ["H1", "H2", "H3", "H4", "H5"],
               "adjustments": {"H1": 0.0, "H2": 0.0, "H3": 0.0, "H4": 0.0, "H5": 0.0},
               "adjustment_mae": 0.0448},  # same-athlete comparison, n=212 men
    "110h_m": {"bridge_to": "60h_m",  "shared_points": ["H1", "H2", "H3", "H4", "H5"],
               "adjustments": {"H1": 0.0, "H2": 0.0, "H3": 0.0, "H4": 0.0, "H5": 0.0},
               "adjustment_mae": 0.0448},
    "60h_w":  {"bridge_to": "100h_w", "shared_points": ["H1", "H2", "H3", "H4", "H5"],
               "adjustments": {"H1": 0.0, "H2": 0.0, "H3": 0.0, "H4": 0.0, "H5": 0.0},
               "adjustment_mae": 0.0719},  # same-athlete comparison, n=191 women
    "100h_w": {"bridge_to": "60h_w",  "shared_points": ["H1", "H2", "H3", "H4", "H5"],
               "adjustments": {"H1": 0.0, "H2": 0.0, "H3": 0.0, "H4": 0.0, "H5": 0.0},
               "adjustment_mae": 0.0719},

    # 400m <-> standalone 100m/200m. UNLIKE the hurdles bridge above, there IS
    # a real, expected difference here: the 100m/200m point of a 400m race is
    # deliberately paced, not run flat-out, because 300m/200m of the race still
    # remain. "bridge_to" is informational only here -- the standalone 100m/200m
    # csvs aren't one of our EVENT_CONFIG entries (they're served by the
    # original /predict_multiple_csvs/ endpoint), so at inference time we just
    # shift the value and feed it into the 400m model as a native input.
    #
    # 100m/200m adjustment = seconds ADDED to a standalone 100m/200m time to
    # estimate the equivalent split time within a 400m race. Estimated by
    # comparing the standalone-race csvs against the 400m dataset's own
    # 100m/200m columns, rank-matched at several percentile depths (top
    # 50/100/300/500/1000/2000) since the standalone csvs have no athlete
    # identity to match on directly. Stable across depths: ~0.95-0.99s (100m),
    # ~1.15-1.20s (200m). Using the median: 0.98s and 1.19s.
    #
    # 300m adjustment = derived differently, via World Athletics' 2025 scoring
    # tables (quadratic mark<->points fit, coefficients from
    # github.com/jchen1/iaaf-scoring-tables, validated against a known
    # reference: 100m 10.71 -> 974 pts, matched exactly). For every race in our
    # OWN 400m dataset we: (1) convert the athlete's actual 400m time to WA
    # points, (2) invert the 300m curve to find what STANDALONE 300m mark is
    # worth that same points total, (3) compare that to their ACTUAL native
    # 300m split from the same race. Computed separately per sex (important --
    # mixing sexes here was a bug in an earlier draft of this file). Men:
    # median +0.84s (n=2651, stable 0.75-0.97s across ability quintiles).
    # Women: median +0.80s (n=2366, stable 0.69-0.94s). Pooled median: +0.83s.
    # CAVEAT: this is still a rank/points-based estimate, not a same-athlete
    # comparison -- treat as a good approximation.
    #
    # 250m/350m: not bridged. World Athletics scoring tables don't cover these
    # distances (only 100/200/300/400/500/600/800...), so the same method
    # doesn't apply. They stay purely native (usable as within-400m inputs,
    # just not bridgeable from a standalone equivalent).
    # 100m/200m adjustments: no adjustment_mae here -- unlike 300m and the 60H
    # bridge, we don't have athlete-matched data for the standalone 100m/200m
    # csvs (they carry no athlete identity at all), so we can't compute a real
    # per-observation residual. Known gap: predictions bridged through 100m*/
    # 200m* currently under-report their true uncertainty (model MAE only).
    #
    # 250m/350m adjustments: World Athletics scoring tables don't cover these
    # distances (only 100/200/300/400/500/600/800...), so the per-athlete
    # points-inversion method used for 300m doesn't apply. Instead: fit a
    # quadratic through our 3 validated anchor points -- (100m, 0.98),
    # (200m, 1.19), (300m, 0.83) -- and evaluate at 250 (interpolation, inside
    # the anchor range) and 350 (extrapolation, outside it). 250m is fairly
    # safe: a linear-interpolation cross-check gives 1.01s vs the quadratic's
    # 1.08s, a small 0.07s spread. 350m is much less certain: the same
    # cross-check gives 0.65s (linear) vs 0.44s (quadratic) -- a 0.21s spread,
    # reflecting that extrapolating past the last real anchor is inherently
    # shakier. adjustment_mae for 350m is inflated accordingly (combined in
    # quadrature with that 0.21s method-sensitivity, on top of the 300m-level
    # base uncertainty, since we have no direct per-athlete data at 250/350m).
    "400m": {"bridge_to": "sprint_legacy", "shared_points": ["100m", "150m", "180m", "200m", "300m", "250m", "350m"],
             "adjustments": {"100m": 0.98, "150m": 1.156, "180m": 1.194, "200m": 1.19, "300m": 0.83, "250m": 1.08, "350m": 0.44},
             "adjustment_mae": {"300m": 0.32, "250m": 0.32, "350m": 0.38, "150m": 0.32, "180m": 0.32}},  # 350m inflated for extrapolation risk; 150/180 use the 250m-level estimate (interior points, similar reliability)
}
# NOTE: 400h_m / 400h_w are intentionally NOT bridged to 400m. Hurdling
# technique, rhythm, and fatigue management make it a different event, not a
# variant of the flat 400m -- same reasoning the project already applies to
# not deriving 400m from 200m. Revisit only with a dedicated correlation
# study, and if added, expose it as a clearly lower-confidence "cross-event
# experimental" prediction rather than mixing it into the default flow.
