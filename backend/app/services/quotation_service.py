from app.agents.route_agent import RouteAgent
from app.agents.pricing_agent import PricingAgent
from app.agents.margin_agent import MarginAgent


class QuotationService:

    def __init__(self):
        self.route_agent = RouteAgent()
        self.pricing_agent = PricingAgent()
        self.margin_agent = MarginAgent()

    def generate_quotation(
        self,
        origin,
        destination,
        cargo_type="Standard Dry",
        containers=1
    ):
        try:
            num_containers = int(containers)
            if num_containers < 1:
                return {
                    "status": "error",
                    "message": "Container quantity must be at least 1."
                }
        except (ValueError, TypeError):
            return {
                "status": "error",
                "message": "Invalid container quantity."
            }

        # Step 1: Ask Route Agent to find the best route
        route_result = self.route_agent.analyze_route(
            origin=origin,
            destination=destination,
            cargo_type=cargo_type,
            containers=num_containers
        )

        # Stop if route is not found
        if route_result.get("status") != "success":
            return route_result

        recommended_route = route_result["recommended_route"]
        route_id = str(recommended_route["route_id"])
        base_freight_usd = float(recommended_route["base_freight_usd"])

        # Step 2: Ask Pricing Agent to calculate operating & demand-adjusted cost
        pricing_result = self.pricing_agent.calculate_cost(
            route_id=route_id,
            base_freight=base_freight_usd
        )

        if pricing_result.get("status") != "success":
            return {
                "status": "error",
                "message": pricing_result.get(
                    "message",
                    f"No pricing data found for route {route_id}"
                )
            }

        # Step 3: Ask Margin Agent to calculate selling price and margins
        cost_per_container = pricing_result["demand_adjusted_cost_usd"]
        target_margin_percent = pricing_result["target_margin_percent"]

        margin_result = self.margin_agent.calculate_margin(
            cost_per_container=cost_per_container,
            target_margin_percent=target_margin_percent
        )

        if margin_result.get("status") != "success":
            return {
                "status": "error",
                "message": margin_result.get("message", "Margin calculation failed.")
            }

        # Step 4: Calculate totals without double-counting container quantity
        selling_price_per_container = margin_result["selling_price_per_container_usd"]
        profit_per_container = margin_result["profit_per_container_usd"]

        total_cost = round(cost_per_container * num_containers, 2)
        total_selling_price = round(selling_price_per_container * num_containers, 2)
        total_profit = round(profit_per_container * num_containers, 2)

        return {
            "status": "success",
            "origin": origin,
            "destination": destination,
            "cargo_type": cargo_type,
            "containers": num_containers,
            "recommended_route": recommended_route,
            "alternative_routes": route_result.get("alternative_routes", []),
            "pricing": {
                "route_id": route_id,
                "base_freight_usd": base_freight_usd,
                "fuel_surcharge_usd": pricing_result["fuel_surcharge_usd"],
                "port_charge_usd": pricing_result["port_charge_usd"],
                "risk_surcharge_usd": pricing_result["risk_surcharge_usd"],
                "operating_cost_usd": pricing_result["operating_cost_usd"],
                "demand_factor": pricing_result["demand_factor"],
                "demand_adjusted_cost_usd": cost_per_container,
                "total_operating_cost_usd": total_cost
            },
            "margin": {
                "target_margin_percent": margin_result["target_margin_percent"],
                "selling_price_per_container_usd": selling_price_per_container,
                "profit_per_container_usd": profit_per_container,
                "actual_margin_percent": margin_result["actual_margin_percent"],
                "total_selling_price_usd": total_selling_price,
                "total_profit_usd": total_profit
            },
            "quotation": {
                "price_per_container_usd": selling_price_per_container,
                "total_quotation_usd": total_selling_price,
                "currency": "USD"
            }
        }
