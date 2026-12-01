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

        total_operating_cost = round(
            pricing_result["operating_cost_usd"] * num_containers, 2
        )
        total_demand_adjusted_cost = round(cost_per_container * num_containers, 2)
        total_selling_price = round(selling_price_per_container * num_containers, 2)
        total_profit = round(profit_per_container * num_containers, 2)
        demand_adjustment = round(cost_per_container - pricing_result["operating_cost_usd"], 2)

        # Directly use Margin Agent's profit per container as the internal margin amount
        margin_amount_usd = profit_per_container
        
        # Combined customer-facing Commercial Service Charge = Market Demand Surcharge + Margin Amount
        commercial_service_charge_usd = round(demand_adjustment + margin_amount_usd, 2)

        pricing_obj = {
            "route_id": route_id,
            "base_freight_usd": base_freight_usd,
            "fuel_surcharge_usd": pricing_result["fuel_surcharge_usd"],
            "port_charge_usd": pricing_result["port_charge_usd"],
            "risk_surcharge_usd": pricing_result["risk_surcharge_usd"],
            "operating_cost_usd": pricing_result["operating_cost_usd"],
            "demand_factor": pricing_result["demand_factor"],
            "demand_adjustment_usd": demand_adjustment,
            "margin_amount_usd": margin_amount_usd,
            "commercial_service_charge_usd": commercial_service_charge_usd,
            "demand_adjusted_cost_usd": cost_per_container,
            "total_operating_cost_usd": total_operating_cost,
            "total_demand_adjusted_cost_usd": total_demand_adjusted_cost,
        }

        margin_obj = {
            "target_margin_percent": margin_result["target_margin_percent"],
            "selling_price_per_container_usd": selling_price_per_container,
            "profit_per_container_usd": profit_per_container,
            "margin_amount_usd": margin_amount_usd,
            "actual_margin_percent": margin_result["actual_margin_percent"],
            "total_selling_price_usd": total_selling_price,
            "total_profit_usd": total_profit,
        }

        quotation_obj = {
            "price_per_container_usd": selling_price_per_container,
            "total_quotation_usd": total_selling_price,
            "currency": "USD",
        }

        # Attach complete quotation directly to recommended route
        recommended_route["pricing"] = pricing_obj
        recommended_route["margin"] = margin_obj
        recommended_route["quotation"] = quotation_obj

        # Calculate complete commercial quotations for alternative routes too
        quoted_alternatives = []
        raw_alternatives = route_result.get("alternative_routes", [])
        for alt in raw_alternatives:
            alt_dict = dict(alt)
            alt_id = str(alt.get("route_id"))
            alt_base = float(alt.get("base_freight_usd", 0.0))
            alt_pricing = self.pricing_agent.calculate_cost(route_id=alt_id, base_freight=alt_base)
            if alt_pricing.get("status") == "success":
                alt_cost = alt_pricing["demand_adjusted_cost_usd"]
                alt_target_margin = alt_pricing["target_margin_percent"]
                alt_margin = self.margin_agent.calculate_margin(
                    cost_per_container=alt_cost,
                    target_margin_percent=alt_target_margin
                )
                if alt_margin.get("status") == "success":
                    alt_price_per_cont = alt_margin["selling_price_per_container_usd"]
                    alt_profit_per_cont = alt_margin["profit_per_container_usd"]
                    alt_total_operating_cost = round(
                        alt_pricing["operating_cost_usd"] * num_containers, 2
                    )
                    alt_total_demand_adjusted_cost = round(
                        alt_cost * num_containers, 2
                    )
                    alt_total_price = round(alt_price_per_cont * num_containers, 2)
                    alt_total_profit = round(alt_profit_per_cont * num_containers, 2)
                    alt_demand_adj = round(alt_cost - alt_pricing["operating_cost_usd"], 2)

                    # Directly use Margin Agent's profit per container as the internal margin amount
                    alt_margin_amount = alt_profit_per_cont
                    # Combined customer-facing Commercial Service Charge = Market Demand Surcharge + Margin Amount
                    alt_service_charge = round(alt_demand_adj + alt_margin_amount, 2)

                    alt_dict["quotation"] = {
                        "price_per_container_usd": alt_price_per_cont,
                        "total_quotation_usd": alt_total_price,
                        "currency": "USD"
                    }
                    alt_dict["pricing"] = {
                        "route_id": alt_id,
                        "base_freight_usd": alt_base,
                        "fuel_surcharge_usd": alt_pricing["fuel_surcharge_usd"],
                        "port_charge_usd": alt_pricing["port_charge_usd"],
                        "risk_surcharge_usd": alt_pricing["risk_surcharge_usd"],
                        "demand_factor": alt_pricing["demand_factor"],
                        "demand_adjustment_usd": alt_demand_adj,
                        "margin_amount_usd": alt_margin_amount,
                        "commercial_service_charge_usd": alt_service_charge,
                        "operating_cost_usd": alt_pricing["operating_cost_usd"],
                        "demand_adjusted_cost_usd": alt_cost,
                        "total_operating_cost_usd": alt_total_operating_cost,
                        "total_demand_adjusted_cost_usd": alt_total_demand_adjusted_cost,
                    }
                    alt_dict["margin"] = {
                        "selling_price_per_container_usd": alt_price_per_cont,
                        "total_selling_price_usd": alt_total_price,
                        "target_margin_percent": alt_margin["target_margin_percent"],
                        "actual_margin_percent": alt_margin["actual_margin_percent"],
                        "profit_per_container_usd": alt_profit_per_cont,
                        "margin_amount_usd": alt_margin_amount,
                        "total_profit_usd": alt_total_profit
                    }
            quoted_alternatives.append(alt_dict)

        return {
            "status": "success",
            "origin": origin,
            "destination": destination,
            "cargo_type": cargo_type,
            "containers": num_containers,
            "recommended_route": recommended_route,
            "alternative_routes": quoted_alternatives,
            "reason": route_result.get(
                "reason",
                "Route recommended based on weighted transit (40%), distance (25%) and transshipment (35%) scores."
            ),
            "pricing": pricing_obj,
            "margin": margin_obj,
            "quotation": quotation_obj
        }
