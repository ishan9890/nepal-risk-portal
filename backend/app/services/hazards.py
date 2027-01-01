from typing import Literal, get_args

HazardType = Literal["flood", "landslide", "earthquake", "fire", "storm", "road_blocked", "other"]
Severity = Literal["low", "moderate", "high", "critical"]

HAZARD_TYPES: tuple[str, ...] = get_args(HazardType)
SEVERITIES: tuple[str, ...] = get_args(Severity)
