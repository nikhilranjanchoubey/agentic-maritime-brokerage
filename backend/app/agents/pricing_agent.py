import pandas as pd
import os
from pathlib import Path


class PricingAgent:

    def __init__(self, project_root="."):
        possible_paths = [
            os.path.join(project_root, "app", "data", "pricing.csv"),
            os.path.join(os.path.dirname(__file__), "..", "data", "pricing.csv"),
            os.path.join("backend", "app", "data", "pricing.csv"),
            os.path.join(".", "app", "data", "pricing.csv"),
        ]

        self.dataset_path = None
        for p in possible_paths:
            if os.path.exists(p):
                self.dataset_path = os.path.abspath(p)
                break

        if not self.dataset_path:
            self.dataset_path = os.path.abspath(
                Path(__file__).resolve().parent.parent / "data" / "pricing.csv"
            )

        self.reload_pricing()

    def reload_pricing(self):
        """Reload pricing dataset from disk with clean string formatting."""
        if os.path.exists(self.dataset_path):
            self.pricing = pd.read_csv(self.dataset_path)
            if "route_id" in self.pricing.columns:
                self.pricing["route_id"] = self.pricing["route_id"].astype(str).str.strip()
        else:
            self.pricing = pd.DataFrame(columns=[
                "route_id", "fuel_surcharge_usd", "port_charge_usd",
                "risk_surcharge_usd", "demand_factor", "target_margin_percent"
            ])

    def calculate_cost(self, route_id, base_freight):

        pricing_data = self.pricing[
            self.pricing["route_id"] == route_id
        ]

        if pricing_data.empty:
            return {
                "status": "not_found",
                "message": f"No pricing data found for route {route_id}"
            }

        pricing = pricing_data.iloc[0]

        fuel_surcharge = float(
            pricing["fuel_surcharge_usd"]
        )

        port_charge = float(
            pricing["port_charge_usd"]
        )

        risk_surcharge = float(
            pricing["risk_surcharge_usd"]
        )

        demand_factor = float(
            pricing["demand_factor"]
        )

        target_margin = float(
            pricing["target_margin_percent"]
        )

        operating_cost = (
            base_freight
            + fuel_surcharge
            + port_charge
            + risk_surcharge
        )

        demand_adjusted_cost = (
            operating_cost * demand_factor
        )

        demand_adjustment = round(demand_adjusted_cost - operating_cost, 2)

        return {
            "status": "success",
            "route_id": route_id,
            "base_freight_usd": base_freight,
            "fuel_surcharge_usd": fuel_surcharge,
            "port_charge_usd": port_charge,
            "risk_surcharge_usd": risk_surcharge,
            "demand_factor": demand_factor,
            "demand_adjustment_usd": demand_adjustment,
            "operating_cost_usd": round(
                operating_cost, 2
            ),
            "demand_adjusted_cost_usd": round(
                demand_adjusted_cost, 2
            ),
            "target_margin_percent": target_margin
        }