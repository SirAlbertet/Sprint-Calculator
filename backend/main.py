from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from services import train_and_predict_multiple_csvs, train_and_predict_event, compute_percentile, predict_100_200_400, predict_short_hurdles, _reliability_warning
import warnings
import traceback

warnings.filterwarnings("ignore")

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,  # "*" + credentials=True is invalid per the CORS
                              # spec -- browsers silently reject it with a bare
                              # "Failed to fetch". This API has no login/cookies,
                              # so credentials were never actually needed.
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def catch_all_exceptions(request: Request, exc: Exception):
    """
    Without this, an unhandled crash anywhere below (a bug, bad input causing
    a numpy/sklearn error, etc.) produces a raw response with NO CORS headers
    -- browsers then report a confusing generic "blocked by CORS policy" /
    "Failed to fetch" instead of showing the real error. This guarantees every
    response, crash or not, always carries the CORS headers and a readable
    JSON body with the actual Python error.
    """
    print("UNHANDLED EXCEPTION:", "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)))
    return JSONResponse(
        status_code=500,
        content={"detail": f"Internal error: {exc}"},
        headers={"Access-Control-Allow-Origin": "*"},
    )

class PredictionInput(BaseModel):
    input: dict
    target_column: str
    csv_paths: list

@app.post("/predict_multiple_csvs/")
async def predict_multiple_csvs(input_data: PredictionInput):
    prediction, adjusted_prediction, mae = train_and_predict_multiple_csvs(
        input_data.csv_paths,
        input_data.target_column,
        input_data.input
    )

    valid_keys = [key for key in input_data.input.keys() if '-' not in key]
    last_entry = max(valid_keys, key=lambda x: int(x.replace('m', ''))) if valid_keys else '0'

    return {
        "prediction": float(prediction),
        "adjusted_prediction": float(adjusted_prediction),
        "mean_absolute_error": float(mae),
        "last_entry": last_entry
    }


class EventPredictionInput(BaseModel):
    event: str
    input: dict
    target_column: str

@app.post("/predict_event/")
async def predict_event(input_data: EventPredictionInput):
    prediction, mae = train_and_predict_event(
        input_data.event,
        input_data.input,
        input_data.target_column,
    )
    warning_msg, warning_level = _reliability_warning(prediction, mae)
    return {
        "event": input_data.event,
        "target_column": input_data.target_column,
        "prediction": float(prediction),
        "mean_absolute_error": float(mae),
        "warning": warning_msg,
        "warning_level": warning_level,
    }


from percentile_config import PERCENTILE_SOURCES
import pandas as pd

class PercentileInput(BaseModel):
    source: str
    column: str
    value: float

@app.post("/percentile/")
async def percentile(input_data: PercentileInput):
    return compute_percentile(input_data.source, input_data.column, input_data.value)

RACE_NAME_LABEL = {
    "60h_m": "60mH", "60h_w": "60mH", "110h_m": "110mH", "100h_w": "100mH",
    "400h_m": "400mH", "400h_w": "400mH",
}
EXCLUDED_COLUMNS_PER_SOURCE = {
    "400h_m": {"H5-200m", "200m-H6"},
    "400h_w": {"H5-200m", "200m-H6"},
}

@app.get("/percentile_sources/")
async def percentile_sources():
    def clean(c):
        # "50m*" / "100m*" are literal 200m-csv column names -- strip the
        # asterisk only for disambiguation/label purposes so they read as
        # normal splits instead of a confusing raw "*".
        return c[:-1] if c.endswith('*') else c

    column_owners = {}
    per_source_columns = {}
    for key, cfg in PERCENTILE_SOURCES.items():
        cols = list(pd.read_csv(cfg["csv_path"], nrows=0).columns)
        excluded = EXCLUDED_COLUMNS_PER_SOURCE.get(key, set())
        cols = [c for c in cols if c not in excluded and 'Run-In' not in c]
        per_source_columns[key] = cols
        for c in cols:
            column_owners.setdefault(clean(c), []).append(key)

    result = {}
    for key, cfg in PERCENTILE_SOURCES.items():
        entries = []
        for c in per_source_columns[key]:
            if c == "Official Time" and key in RACE_NAME_LABEL:
                label = RACE_NAME_LABEL[key]
            else:
                # No more "(100m Sprint)" style suffixes: once you've already
                # picked a Race in the dropdown, re-stamping every single split
                # with that same race's name is just noise, not disambiguation.
                label = clean(c)
            entries.append({"column": c, "label": label})
        # race-name entry (was "Official Time") goes first
        entries.sort(key=lambda e: 0 if e["label"] == RACE_NAME_LABEL.get(key) else 1)
        result[key] = {"source_label": cfg["label"], "columns": entries}
    return result


class Bridge400Input(BaseModel):
    input: dict   # e.g. {"sprint::60m": 8.5, "four_hundred::300m": 32.0}
    target: str   # e.g. "four_hundred::300-350m" or "sprint::200m"

@app.post("/predict_sprint_400/")
async def predict_sprint_400(input_data: Bridge400Input):
    return predict_100_200_400(input_data.input, input_data.target)


class ShortHurdlesInput(BaseModel):
    sex: str      # "m" or "w"
    input: dict   # e.g. {"60mH": 7.77} or {"H1": 2.44, "H3": 4.42}
    target: str   # e.g. "110mH" or "H7"

@app.post("/predict_short_hurdles/")
async def predict_short_hurdles_endpoint(input_data: ShortHurdlesInput):
    prediction, mae = predict_short_hurdles(input_data.sex, input_data.input, input_data.target)
    warning_msg, warning_level = _reliability_warning(prediction, mae)
    return {"prediction": float(prediction), "mean_absolute_error": float(mae),
            "warning": warning_msg, "warning_level": warning_level}
