# Percentile system configuration.
#
# Each entry is one CSV (one race database). "columns" is used only to
# validate incoming requests and to build the frontend's picker -- ANY column
# that exists in the csv is percentile-able, both cumulative marks (e.g.
# "250m", "H4", "Official Time") AND intervals (e.g. "50-100m", "H4-H7"),
# matching the original project vision: strengths/weaknesses can show up in
# a raw split just as much as in a cumulative time.
#
# IMPORTANT naming collision: "100m", "150m" etc. are column names that exist
# in MORE than one source (e.g. "150m" is a real column in both the 200m
# sprint data and the 400m data -- they are NOT the same thing, one is a
# flat-out split approaching top speed, the other is a controlled early-race
# split). The frontend must always show the source name alongside the column
# (e.g. "150m (split of 200m)"), never just the bare column name, whenever
# more than one source shares it.
PERCENTILE_SOURCES = {
    "100m": {
        "csv_path": "100m_splits_data.csv",
        "label": "100m (standalone sprint)",
        "short_label": "100m Sprint",
    },
    "200m": {
        "csv_path": "200m_splits_data.csv",
        "label": "200m (standalone sprint)",
        "short_label": "200m Sprint",
    },
    "400m": {
        "csv_path": "400m_combined.csv",
        "label": "400m",
        "short_label": "400m",
    },
    "400h_m": {
        "csv_path": "mens_400h.csv",
        "label": "400m Hurdles (Men's)",
        "short_label": "400H Men's",
    },
    "400h_w": {
        "csv_path": "womens_400h.csv",
        "label": "400m Hurdles (Women's)",
        "short_label": "400H Women's",
    },
    "110h_m": {
        "csv_path": "mens_110h.csv",
        "label": "110m Hurdles (Men's)",
        "short_label": "110H Men's",
    },
    "100h_w": {
        "csv_path": "womens_100h.csv",
        "label": "100m Hurdles (Women's)",
        "short_label": "100H Women's",
    },
    "60h_m": {
        "csv_path": "mens_60h.csv",
        "label": "60m Hurdles (Men's)",
        "short_label": "60H Men's",
    },
    "60h_w": {
        "csv_path": "womens_60h.csv",
        "label": "60m Hurdles (Women's)",
        "short_label": "60H Women's",
    },
}
