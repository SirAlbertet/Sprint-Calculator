import pandas as pd
import re
from sklearn.metrics import mean_absolute_error
from sklearn.preprocessing import StandardScaler, PolynomialFeatures
from sklearn.linear_model import LinearRegression
import xgboost as xgb
from sklearn.metrics import euclidean_distances
from fastapi import HTTPException
import warnings
import platform

warnings.filterwarnings("ignore")

system = platform.system()
model = platform.machine()

xgb_params_100m = {
    "colsample_bytree": 1.0,
    "learning_rate": 0.1,
    "max_depth": 3,
    "min_child_weight": 5,
    "n_estimators": 300,
    "subsample": 0.7
}

xgb_params_200m = {
    "colsample_bytree": 1.0,
    "learning_rate": 0.1,
    "max_depth": 5,
    "min_child_weight": 5,
    "n_estimators": 100,
    "subsample": 0.5
}

def is_input_similar(X_train, input, threshold):
    if X_train.isnull().values.any():
        X_train = X_train.dropna()

    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    input_values = list(input.values())
    input_scaled = scaler.transform([input_values])
    distances = euclidean_distances(X_train_scaled, input_scaled)
    
    min_distance = distances.min()
    return min_distance <= threshold

def train_and_predict(csv_path, input, target_column, poly_degree=2, threshold=0.15, xgb_params=None): 
    df = pd.read_csv(csv_path).dropna(subset=list(input.keys()) + [target_column])
    for col in list(input.keys()) + [target_column]:
        df[col] = pd.to_numeric(df[col], errors='coerce')

    X = df[list(input.keys())]
    y = df[target_column]
    valid_rows = X.notna().all(axis=1) & y.notna() 

    X = X[valid_rows]
    y = y[valid_rows]

    input_values = list(input.values())

    if not is_input_similar(X, input, threshold):
        raise HTTPException(status_code=400, detail="The inputs are not coherent, or there is no similar data in the database.")

    if len(input) == 1:
        poly = PolynomialFeatures(degree=poly_degree)
        X_poly = poly.fit_transform(X)
        model = LinearRegression().fit(X_poly, y)
        pred = model.predict(poly.transform([input_values]))[0]
        mae = mean_absolute_error(y, model.predict(X_poly))
    else:
        model = xgb.XGBRegressor(**xgb_params, random_state=42)
        model.fit(X, y)
        pred = model.predict([input_values])[0]
        mae = mean_absolute_error(y, model.predict(X))

    return pred, mae

def get_adjusted_prediction(target_column, longest_race, pred):
    adjustments = {
        "200m": {"180m": 0.03, "150m": 0.12},
        "180m": {"200m": -0.03, "150m": 0.09},
        "150m": {"200m": -0.12, "180m": -0.09}
    }
    return float(pred + adjustments.get(target_column, {}).get(longest_race, 0))

def train_and_predict_multiple_csvs(csv_paths, target_column, input):
    if target_column in input:
        raise HTTPException(status_code=400, detail="Target distance should not be present in input distances.")
    
    df_100m = pd.read_csv(csv_paths[0])
    df_200m = pd.read_csv(csv_paths[1])

    input_columns_100m = [col for col in input.keys() if col in df_100m.columns]
    input_columns_200m = [col for col in input.keys() if col in df_200m.columns]

    input_100m = {col: input[col] for col in input_columns_100m}
    input_200m = {col: input[col] for col in input_columns_200m}

    valid_keys = [key for key in input.keys() if '-' not in key]

    last_entry = max(valid_keys, key=lambda x: int(x.replace('m', '').replace('*', ''))) if valid_keys else 0

    if "100m" in input_100m and len(input_100m) > 1 and target_column in df_200m.columns:
        pred_100m = []
        for input_data in input_100m:
            pred_100m_i, _ = train_and_predict(csv_paths[0], {input_data: input_100m[input_data]}, "100m", xgb_params=xgb_params_100m)
            pred_100m.append(pred_100m_i)
        pred_100m = sum(pred_100m) / len(pred_100m)
        input_200m["100m*"] = pred_100m + 0.33
        pred, mae = train_and_predict(csv_paths[1], input_200m, target_column, xgb_params=xgb_params_200m)
        print(target_column, round(pred, 2), input)
        return pred, pred, mae
    
    if "100m" in input_100m and input_200m and target_column in df_100m.columns:
        pred_100m_1, first_mae = train_and_predict(csv_paths[0], input_100m, "100m", xgb_params=xgb_params_100m)
        pred_100m_2, second_mae = train_and_predict(csv_paths[1], input_200m, "100m*", xgb_params=xgb_params_200m)   
        pred_100m_both = (pred_100m_1 + (pred_100m_2 - 0.33)) / 2
        pred, third_mae = train_and_predict(csv_paths[0], {"100m": pred_100m_both}, target_column, xgb_params=xgb_params_100m)
        print(target_column, round(pred, 2), input)
        return pred, pred, first_mae + second_mae + third_mae

    if len(input_columns_100m) == len(input) and target_column not in df_200m.columns:
        pred, mae = train_and_predict(csv_paths[0], input, target_column, xgb_params=xgb_params_100m)
        print(target_column, round(pred, 2), input)
        return pred, pred, mae
    
    if len(input_columns_200m) == len(input) and target_column not in df_100m.columns:
        pred, mae = train_and_predict(csv_paths[1], input, target_column, xgb_params=xgb_params_200m)
        adjusted_prediction = get_adjusted_prediction(target_column, last_entry, pred)
        print(target_column, round(pred, 2), input)
        return pred, adjusted_prediction, mae
    
    if target_column == "100m" and input_100m and input_200m:
        pred_100m_1, first_mae = train_and_predict(csv_paths[0], input_100m, "100m", xgb_params=xgb_params_100m)
        pred_100m_2, second_mae = train_and_predict(csv_paths[1], input_200m, "100m*", xgb_params=xgb_params_200m)   
        pred = (pred_100m_1 + (pred_100m_2 - 0.33)) / 2
        print(target_column, round(pred, 2), input)
        return pred, pred, first_mae + second_mae
    
    if target_column in df_200m.columns:
        pred_100m, first_mae = train_and_predict(csv_paths[0], input_100m, "100m", xgb_params=xgb_params_100m)
        input_with_100m = {**input_200m, "100m*": pred_100m + 0.33}
        pred, second_mae = train_and_predict(csv_paths[1], input_with_100m, target_column, xgb_params=xgb_params_200m)
    else:
        pred_100m, first_mae = train_and_predict(csv_paths[1], input_200m, "100m*", xgb_params=xgb_params_200m)
        input_with_100m = {**input_100m, "100m": pred_100m - 0.33}
        pred, second_mae = train_and_predict(csv_paths[0], input_with_100m, target_column, xgb_params=xgb_params_100m)

    adjusted_prediction = get_adjusted_prediction(target_column, last_entry, pred)
    print(target_column, round(pred, 2), input)
    return pred, adjusted_prediction, first_mae + second_mae


from events_config import EVENT_CONFIG, BRIDGES

def train_and_predict_event(event_key, input, target_column):
    """
    Generic within-event predictor for 400m, 400H (M/W), 110H, 100H, 60H (M/W).

    `input` keys must be columns from that event's own CSV (e.g. "H4", "200m"),
    OR -- only for events with a configured bridge -- a starred key like "H3*"
    meaning "this value comes from the bridged event" (same convention as the
    existing "100m*" trick between 100m and 200m).
    """
    if event_key not in EVENT_CONFIG:
        raise HTTPException(status_code=400, detail=f"Unknown event '{event_key}'.")

    cfg = EVENT_CONFIG[event_key]
    valid_points = set(cfg["points"])

    if target_column not in valid_points:
        raise HTTPException(
            status_code=400,
            detail=f"target_column '{target_column}' is not valid for event '{event_key}'. "
                   f"Valid columns: {sorted(valid_points)}"
        )
    if target_column in input or f"{target_column}*" in input:
        raise HTTPException(status_code=400, detail="Target should not be present in input.")

    native_input = {k: v for k, v in input.items() if k in valid_points}
    starred_input = {k[:-1]: v for k, v in input.items() if k.endswith('*')}

    unrecognized = [k for k in input if k not in valid_points and not k.endswith('*')]
    if unrecognized:
        raise HTTPException(
            status_code=400,
            detail=f"Unrecognized input columns for event '{event_key}': {unrecognized}"
        )

    used_bridge_maes = []
    if starred_input:
        bridge = BRIDGES.get(event_key)
        if not bridge or any(k not in bridge["shared_points"] for k in starred_input):
            raise HTTPException(
                status_code=400,
                detail=f"Bridged inputs {list(starred_input.keys())} are not supported for event '{event_key}'. "
                       f"Bridging is only available between 60H and 110H (men) / 100H (women), "
                       f"and between standalone 100m/200m and the 400m."
            )
        adjustments = bridge["adjustments"]
        adj_mae_cfg = bridge.get("adjustment_mae")  # float (applies to all shared points),
                                                      # dict (per-point), or missing (unknown)
        for point, value in starred_input.items():
            if point in native_input:
                continue  # a directly-measured native value always wins over a bridged estimate
            native_input[point] = value + adjustments[point]
            if isinstance(adj_mae_cfg, dict):
                point_mae = adj_mae_cfg.get(point)
            else:
                point_mae = adj_mae_cfg  # float or None
            if point_mae is not None:
                used_bridge_maes.append(point_mae)

    if not native_input:
        raise HTTPException(status_code=400, detail="No usable input provided.")

    pred, mae = train_and_predict(
        cfg["csv_path"], native_input, target_column, xgb_params=cfg["xgb_params"]
    )

    # Combine the model's own (in-sample) MAE with the extra uncertainty that
    # each bridged input carries, in quadrature (standard error-propagation
    # for independent sources): total = sqrt(model_mae^2 + sum(bridge_mae_i^2)).
    # Without this, a bridged prediction would silently under-report its true
    # error -- the model treats the shifted value as if it were exact, when it
    # is itself an estimate with its own spread (see events_config.py for how
    # each bridge's adjustment_mae was measured).
    if used_bridge_maes:
        mae = (mae ** 2 + sum(m ** 2 for m in used_bridge_maes)) ** 0.5

    return pred, mae


import pandas as pd
from fastapi import HTTPException
from percentile_config import PERCENTILE_SOURCES

def compute_percentile(source, column, value):
    """
    Returns how the given `value` (a time in seconds) compares to every
    recorded mark for `column` within `source`'s database.

    Convention: percentile = "faster than X% of the database" (lower time is
    better). Ties are split down the middle (standard percentile-of-rank),
    so a value equal to the database median doesn't get an artificially high
    or low score depending on tie direction.
    """
    if source not in PERCENTILE_SOURCES:
        raise HTTPException(status_code=400, detail=f"Unknown source '{source}'.")

    cfg = PERCENTILE_SOURCES[source]
    df = pd.read_csv(cfg["csv_path"])

    if column not in df.columns:
        raise HTTPException(
            status_code=400,
            detail=f"Column '{column}' does not exist in source '{source}'. "
                   f"Available columns: {list(df.columns)}"
        )

    series = pd.to_numeric(df[column], errors='coerce').dropna()
    total = len(series)
    if total == 0:
        raise HTTPException(status_code=400, detail=f"No data available for '{column}' in '{source}'.")

    slower_count = (series > value).sum()
    tied_count = (series == value).sum()
    percentile = 100 * (slower_count + 0.5 * tied_count) / total

    return {
        "source": source,
        "source_label": cfg["label"],
        "column": column,
        "value": value,
        "percentile": round(float(percentile), 1),
        "faster_than_count": int(slower_count),
        "total_count": int(total),
    }

SPRINT_CSV_PATHS = ["100m_splits_data.csv", "200m_splits_data.csv"]
SPRINT_XGB_PARAMS = {"100m": xgb_params_100m, "200m": xgb_params_200m}  # for the direct hop1 call


def _untag_bridge(tagged_dict, return_bridged=False):
    """{'sprint::60m': 8.5, 'four_hundred::300m': 32.0} -> (sprint_native, fourhundred_native)"""
    sprint_native, fourhundred_native = {}, {}
    bridged_keys = []
    for key, value in tagged_dict.items():
        if "::" not in key:
            raise HTTPException(status_code=400, detail=f"'{key}' must be tagged as 'sprint::X' or 'four_hundred::X'.")
        source, col = key.split("::", 1)
        if source == "sprint":
            sprint_native[col] = value
        elif source == "four_hundred":
            fourhundred_native[col] = value
        elif source == "bridge400":
            # "as if run as its own race" value for a distance that only exists as a
            # 400m split (150/180/250/300/350m): convert straight to the 400m scale.
            adj = BRIDGES["400m"]["adjustments"]
            if col not in adj:
                raise HTTPException(status_code=400, detail=f"'{col}' cannot be bridged.")
            fourhundred_native.setdefault(col, value + adj[col])
            bridged_keys.append(col)
        else:
            raise HTTPException(status_code=400, detail=f"Unknown source '{source}' in '{key}'.")
    if return_bridged:
        return sprint_native, fourhundred_native, bridged_keys
    return sprint_native, fourhundred_native


def _reliability_warning(prediction, mae):
    """Flags predictions where the combined uncertainty is large relative to
    the result itself -- most often the case after bridging through an
    indirect distance. Two tiers:
      - MAE > 1%   : yellow warning, still a usable estimate.
      - MAE >= 1.5%: orange warning -- the true error is likely even larger
        than reported, and the result leans heavily on the specific athlete's
        pacing profile rather than a solid statistical relationship.
    Returns (message, level) where level is None / "warning" / "severe"."""
    if not prediction:
        return None, None
    ratio = mae / abs(prediction)
    if ratio >= 0.015:
        return (f"This prediction's margin of error (±{mae:.2f}s) is larger than usual because of how "
                f"different the given distances are. Treat it as a rough estimate. The true error is "
                f"probably even bigger than shown -- at this point the result depends too much on the "
                f"individual athlete's pacing profile for the comparison to mean much."), "severe"
    if ratio > 0.01:
        return (f"This prediction's margin of error (±{mae:.2f}s) is larger than usual because of how "
                f"different the given distances are. Treat it as a rough estimate."), "warning"
    return None, None


def predict_100_200_400(tagged_input: dict, tagged_target: str):
    if "::" not in tagged_target:
        raise HTTPException(status_code=400, detail="target must be tagged as 'sprint::X' or 'four_hundred::X'.")
    target_source, target_col = tagged_target.split("::", 1)
    if target_source not in ("sprint", "four_hundred", "bridge400"):
        raise HTTPException(status_code=400, detail=f"Unknown target source '{target_source}'.")

    sprint_native, fourhundred_native, bridged_keys = _untag_bridge(tagged_input, return_bridged=True)
    bridge = BRIDGES["400m"]
    adjustments = bridge["adjustments"]  # {"100m":0.98, "200m":1.19, "250m":1.08, "300m":0.83, "350m":0.44}
    adjustment_mae = bridge.get("adjustment_mae", {})

    if target_source == "bridge400":
        # full-effort time over a distance that only exists as a 400m split:
        # predict the 400m split, then convert it back to a standalone effort
        if target_col not in adjustments:
            raise HTTPException(status_code=400, detail=f"'{target_col}' cannot be bridged.")
        if target_col in fourhundred_native:
            raise HTTPException(status_code=400, detail="The target cannot also be one of the inputs.")
        pred, mae = _bridge_into_four_hundred(sprint_native, fourhundred_native, target_col, adjustments, adjustment_mae)
        pred, mae = pred - adjustments[target_col], mae + adjustment_mae.get(target_col, 0.0)
    elif target_source == "four_hundred":
        pred, mae = _bridge_into_four_hundred(sprint_native, fourhundred_native, target_col, adjustments, adjustment_mae)
    else:
        pred, mae = _bridge_into_sprint(sprint_native, fourhundred_native, target_col, adjustments)

    # full-effort inputs carry the uncertainty of their standalone<->split conversion
    mae += sum(adjustment_mae.get(k, 0.0) for k in bridged_keys)
    warning_msg, warning_level = _reliability_warning(pred, mae)
    return {
        "prediction": float(pred),
        "mean_absolute_error": float(mae),
        "warning": warning_msg,
        "warning_level": warning_level,
    }


def _bridge_into_four_hundred(sprint_native, fourhundred_native, target_col, adjustments, adjustment_mae):
    if target_col not in EVENT_CONFIG["400m"]["points"]:
        raise HTTPException(status_code=400, detail=f"'{target_col}' is not a valid 400m column.")

    sprint_native = dict(sprint_native)
    native_input = dict(fourhundred_native)
    extra_mae = 0.0

    # Old frontends tag the synthetic standalone 250/300/350m as "sprint::X", but those
    # are not real sprint-csv columns: move them to the 400m scale first (same fix as
    # _bridge_into_sprint). Sending them to the sprint engine caused the
    # "at least one array or dtype is required" crash with 2+ inputs.
    for fake_key in [k for k in sprint_native if k in adjustments and k not in SPRINT_REAL_COLUMNS_BRIDGEABLE]:
        native_input.setdefault(fake_key, sprint_native.pop(fake_key) + adjustments[fake_key])
        extra_mae += adjustment_mae.get(fake_key, 0.0)

    if sprint_native:
        direct_keys = [k for k in sprint_native if k in adjustments]
        if "200m" in sprint_native:
            # a real 200m is the best possible bridge point -- use it directly (asking the
            # sprint engine to "predict" 200m from inputs that include 200m used to crash)
            native_input.setdefault("200m", sprint_native["200m"] + adjustments["200m"])
            extra_mae += adjustment_mae.get("200m", 0.0)
        elif len(sprint_native) == 1 and direct_keys:
            # single distance that's already a validated bridge point -- direct hop
            k = direct_keys[0]
            native_input.setdefault(k, sprint_native[k] + adjustments[k])
            extra_mae += adjustment_mae.get(k, 0.0)
        else:
            # indirect distance(s) (e.g. "60m", or an interval, or several sprint
            # splits together): predict 200m from them first, using the existing
            # sprint engine (which already knows how to combine 100m-family and
            # 200m-family inputs), THEN bridge that 200m estimate forward.
            pred200_raw, pred200_adj, mae1 = train_and_predict_multiple_csvs(SPRINT_CSV_PATHS, "200m", sprint_native)
            if target_col == "200m":
                # the intermediate step already IS the answer -- no second hop needed
                return pred200_adj + adjustments["200m"], mae1 + adjustment_mae.get("200m", 0.0)
            native_input.setdefault("200m", pred200_adj + adjustments["200m"])
            extra_mae += mae1 + adjustment_mae.get("200m", 0.0)

    if not native_input:
        raise HTTPException(status_code=400, detail="No usable input provided.")
    if target_col in native_input:
        raise HTTPException(status_code=400, detail="The target cannot also be one of the inputs.")

    pred, mae = train_and_predict(EVENT_CONFIG["400m"]["csv_path"], native_input, target_col,
                                   xgb_params=EVENT_CONFIG["400m"]["xgb_params"])
    return pred, mae + extra_mae


SPRINT_REAL_COLUMNS_BRIDGEABLE = {"100m", "150m", "180m", "200m"}  # bridgeable distances
                                                     # that actually exist as real columns in
                                                     # a sprint csv (150m/180m are genuine
                                                     # columns of the 200m csv). Only
                                                     # 250m/300m/350m have no real backing
                                                     # anywhere in the sprint data.


def _bridge_into_sprint(sprint_native, fourhundred_native, target_col, adjustments):
    # The frontend's "bare" synthetic entries for 250/300/350m (there's no
    # standalone race at these distances, only a normalized estimate) get
    # tagged "sprint::250m" etc. -- but "250m"/"300m"/"350m" are NOT real
    # columns in either sprint csv, so they must never be handed to
    # train_and_predict_multiple_csvs as-is (that's exactly what caused the
    # "at least one array or dtype is required" crash). Reclassify any such
    # fake key here: it represents a standalone-scale value, so +adjustment
    # converts it to the 400m-native scale, same formula _bridge_into_four_hundred
    # already uses for these exact same tags.
    sprint_native = dict(sprint_native)
    fourhundred_native = dict(fourhundred_native)
    for fake_key in [k for k in sprint_native if k in adjustments and k not in SPRINT_REAL_COLUMNS_BRIDGEABLE]:
        fourhundred_native.setdefault(fake_key, sprint_native.pop(fake_key) + adjustments[fake_key])

    # If the TARGET itself is a bridge-only distance with no real backing
    # column in the sprint csvs (150/180/250/300/350 -- there has never been
    # a standalone race at any of these), we can't ask the sprint engine for
    # it at all. Instead: get its value on the 400m-native scale (either
    # directly, if 400m-side data was given, or via the usual 200m hop from
    # sprint-side data), then convert that single number back with -adjustment.
    if target_col in adjustments and target_col not in SPRINT_REAL_COLUMNS_BRIDGEABLE:
        combined_fourhundred_input = dict(fourhundred_native)
        extra_mae = 0.0
        if sprint_native:
            direct_keys = [k for k in sprint_native if k in adjustments]
            if len(sprint_native) == 1 and direct_keys:
                k = direct_keys[0]
                combined_fourhundred_input.setdefault(k, sprint_native[k] + adjustments[k])
            else:
                pred200_raw, pred200_adj, mae1 = train_and_predict_multiple_csvs(SPRINT_CSV_PATHS, "200m", sprint_native)
                combined_fourhundred_input.setdefault("200m", pred200_adj + adjustments["200m"])
                extra_mae += mae1
        if not combined_fourhundred_input:
            raise HTTPException(status_code=400, detail="No usable input provided.")
        if target_col in combined_fourhundred_input:
            raise HTTPException(status_code=400, detail="The target cannot also be one of the inputs.")
        pred, mae = train_and_predict(EVENT_CONFIG["400m"]["csv_path"], combined_fourhundred_input, target_col,
                                       xgb_params=EVENT_CONFIG["400m"]["xgb_params"])
        return pred - adjustments[target_col], mae + extra_mae

    # Otherwise the target is either a real sprint column (100m/200m/10-90/120/
    # 220/an interval) or not bridgeable at all -- existing logic applies.
    native_input = dict(sprint_native)
    extra_mae = 0.0

    if fourhundred_native:
        # a distance only counts as "direct" going this way if it's a real
        # sprint-side column too (100m/200m) -- 250/300/350 have no sprint
        # counterpart to land on at all, so they always need the 200m hop.
        direct_keys = [k for k in fourhundred_native if k in adjustments and k in ("100m", "200m")]
        if len(fourhundred_native) == 1 and direct_keys:
            k = direct_keys[0]
            native_input.setdefault(k, fourhundred_native[k] - adjustments[k])
        else:
            # indirect: use the 400m model to predict 200m from whatever 400m-side
            # data was given, then bridge that back into the sprint scale.
            pred200, mae1 = train_and_predict(EVENT_CONFIG["400m"]["csv_path"], fourhundred_native, "200m",
                                               xgb_params=EVENT_CONFIG["400m"]["xgb_params"])
            bridged200 = pred200 - adjustments["200m"]
            if target_col == "200m":
                return bridged200, mae1
            native_input.setdefault("200m", bridged200)
            extra_mae += mae1

    if not native_input:
        raise HTTPException(status_code=400, detail="No usable input provided.")
    if target_col in native_input:
        raise HTTPException(status_code=400, detail="The target cannot also be one of the inputs.")

    pred_raw, pred_adjusted, mae = train_and_predict_multiple_csvs(SPRINT_CSV_PATHS, target_col, native_input)
    return pred_adjusted, mae + extra_mae


# ---------------------------------------------------------------------------
# Short Hurdles bridge (60mH <-> 110mH/100mH). H1-H5 are shared between the
# two races (validated adjustment 0.0), so mixing individual hurdle splits
# already works via the plain within-event path in train_and_predict_event.
# What's NEW here: letting the two races' own FINAL TIMES ("60mH"/"110mH"/
# "100mH") connect to each other too, the same two-hop idea as the sprint<->
# 400m bridge -- predict a shared hurdle (H4) from whichever race the input
# belongs to, then predict the target from that shared hurdle in the other
# race's own model. MAEs are summed, same convention as the other bridge.
# ---------------------------------------------------------------------------
SHORT_HURDLE_BRIDGE_POINT = "H5"  # H5 is the LAST hurdle 60mH and 110mH/100mH
                                    # actually share (60mH only has 5 hurdles).
                                    # Validated empirically: H5->Official Time
                                    # MAE=0.131s vs H4->Official Time MAE=0.148s
                                    # (5-fold CV, mens_110h.csv, n~3860) -- being
                                    # later in the race, it carries more signal.


def _resolve_hurdle_event(keys, short_event, long_event):
    touches_short = "60mH" in keys
    # find every hurdle NUMBER mentioned anywhere in each key, including
    # intervals like "H8-H9" or "H4-H7" (not just single hurdles like "H8")
    hurdle_numbers = []
    for k in keys:
        hurdle_numbers.extend(int(n) for n in re.findall(r"H(\d+)", k))
    touches_long = any(k in ("110mH", "100mH") for k in keys) or any(n >= 6 for n in hurdle_numbers)
    if touches_short and touches_long:
        return None  # conflicting, caller must bridge
    return short_event if touches_short else long_event  # default: long (richer) if neither forces it


def _hurdle_col(key):
    return "Official Time" if key in ("60mH", "110mH", "100mH") else key


def predict_short_hurdles(sex: str, tagged_input: dict, tagged_target: str):
    short_event = "60h_m" if sex == "m" else "60h_w"
    long_event = "110h_m" if sex == "m" else "100h_w"

    all_keys = [tagged_target] + list(tagged_input.keys())
    direct_event = _resolve_hurdle_event(all_keys, short_event, long_event)

    if direct_event is not None:
        native_input = {_hurdle_col(k): v for k, v in tagged_input.items()}
        target_col = _hurdle_col(tagged_target)
        if target_col in native_input:
            raise HTTPException(status_code=400, detail="The target cannot also be one of the inputs.")
        if not native_input:
            raise HTTPException(status_code=400, detail="No usable input provided.")
        cfg = EVENT_CONFIG[direct_event]
        pred, mae = train_and_predict(cfg["csv_path"], native_input, target_col, xgb_params=cfg["xgb_params"])
        return pred, mae

    # Conflict: the input belongs to one race, the target needs the other.
    # Two-hop via the shared H4 checkpoint.
    input_event = _resolve_hurdle_event(list(tagged_input.keys()), short_event, long_event)
    target_event = _resolve_hurdle_event([tagged_target], short_event, long_event)
    if input_event is None or target_event is None:
        raise HTTPException(
            status_code=400,
            detail="These inputs mix data from both the 60m and the 110m/100m race directly -- "
                   "not sure which race to use. Try giving inputs from just one race at a time."
        )

    native_input_1 = {_hurdle_col(k): v for k, v in tagged_input.items()}
    if not native_input_1:
        raise HTTPException(status_code=400, detail="No usable input provided.")
    cfg1 = EVENT_CONFIG[input_event]

    if SHORT_HURDLE_BRIDGE_POINT in native_input_1:
        bridge_val, mae1 = native_input_1[SHORT_HURDLE_BRIDGE_POINT], 0.0
    else:
        bridge_val, mae1 = train_and_predict(cfg1["csv_path"], native_input_1, SHORT_HURDLE_BRIDGE_POINT,
                                              xgb_params=cfg1["xgb_params"])

    target_col = _hurdle_col(tagged_target)
    if target_col == SHORT_HURDLE_BRIDGE_POINT:
        return bridge_val, mae1

    cfg2 = EVENT_CONFIG[target_event]
    pred, mae2 = train_and_predict(cfg2["csv_path"], {SHORT_HURDLE_BRIDGE_POINT: bridge_val}, target_col,
                                    xgb_params=cfg2["xgb_params"])
    return pred, mae1 + mae2
