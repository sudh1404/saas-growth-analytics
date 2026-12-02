"""
Time-based train / validation / test split for the churn model, with a purge gap.

Each snapshot is a customer at a month-end cutoff T. Its label (churned_next_3m) looks at (T, T + 3 months],
so a snapshot's information is only "complete" 3 months after its cutoff. If the last training cutoff were
directly followed by the first validation cutoff, the training labels would describe the same months the
validation set is supposed to be "future" for. That is label leakage across the split boundary.

To prevent it, consecutive sets are separated by a purge gap of at least HORIZON_MONTHS:

    last_cutoff(train) + 3 months  <=  first_cutoff(validation)
    last_cutoff(validation) + 3 months  <=  first_cutoff(test)

Snapshots that fall inside a gap are dropped (never used for training or evaluation).
The test labels end on 2025-12-31, the last day of data.
"""
from dataclasses import dataclass

import pandas as pd

HORIZON_MONTHS = 3          # label window length
PURGE_MONTHS = 3            # minimum gap between the last cutoff of one set and the first cutoff of the next


@dataclass(frozen=True)
class Window:
    name: str
    first: pd.Timestamp
    last: pd.Timestamp


WINDOWS = (
    Window("train", pd.Timestamp("2024-06-30"), pd.Timestamp("2024-12-31")),
    Window("validation", pd.Timestamp("2025-03-31"), pd.Timestamp("2025-05-31")),
    Window("test", pd.Timestamp("2025-08-31"), pd.Timestamp("2025-09-30")),
)
DATA_END = pd.Timestamp("2025-12-31")


def label_end(cutoff: pd.Timestamp) -> pd.Timestamp:
    """Last day the label of a snapshot taken at `cutoff` can observe."""
    return cutoff + pd.offsets.MonthEnd(HORIZON_MONTHS)


def check_windows(windows=WINDOWS) -> None:
    """Raise if the windows overlap, violate the purge gap, or have labels that run past the data."""
    for a, b in zip(windows, windows[1:]):
        if not a.last < b.first:
            raise ValueError(f"{a.name} and {b.name} overlap")
        if a.last + pd.offsets.MonthEnd(PURGE_MONTHS) > b.first:
            raise ValueError(f"purge gap between {a.name} and {b.name} is shorter than {PURGE_MONTHS} months")
        if label_end(a.last) > b.first:
            raise ValueError(f"{a.name} labels observe dates inside {b.name}")
    if label_end(windows[-1].last) > DATA_END:
        raise ValueError("test labels run past the end of the data")


def assign_split(cutoffs: pd.Series, windows=WINDOWS) -> pd.Series:
    """Map each cutoff to 'train' / 'validation' / 'test', or 'purged' if it falls in a gap."""
    check_windows(windows)
    cutoffs = pd.to_datetime(cutoffs)
    out = pd.Series("purged", index=cutoffs.index, dtype="object")
    for w in windows:
        out[(cutoffs >= w.first) & (cutoffs <= w.last)] = w.name
    return out


def describe(windows=WINDOWS) -> dict:
    return {w.name: {"first_cutoff": f"{w.first:%Y-%m-%d}", "last_cutoff": f"{w.last:%Y-%m-%d}",
                     "labels_observed_until": f"{label_end(w.last):%Y-%m-%d}"} for w in windows}
