import pandas as pd
import os


class WeatherAgent:

    def __init__(self, project_root="."):
        # Locate weather.csv across different working directories
        possible_paths = [
            os.path.join(project_root, "app", "data", "weather.csv"),
            os.path.join(os.path.dirname(__file__), "..", "data", "weather.csv"),
            os.path.join("backend", "app", "data", "weather.csv"),
            os.path.join(".", "app", "data", "weather.csv")
        ]

        self.dataset_path = None

        for path in possible_paths:
            if os.path.exists(path):
                self.dataset_path = os.path.abspath(path)
                break

        if not self.dataset_path:
            self.dataset_path = os.path.abspath(
                os.path.join(
                    os.path.dirname(__file__),
                    "..",
                    "data",
                    "weather.csv"
                )
            )

        self.reload_weather()

    def reload_weather(self):
        """Load weather information from weather.csv."""

        if os.path.exists(self.dataset_path):
            self.weather = pd.read_csv(
                self.dataset_path,
                sep=None,
                engine="python"
            )

            self.weather.columns = self.weather.columns.str.strip()

            if "route_id" in self.weather.columns:
                self.weather["route_id"] = (
                    self.weather["route_id"].astype(str).str.strip()
                )

        else:
            self.weather = pd.DataFrame()

    def calculate_risk(self, weather_data):
        """Calculate weather risk points using four weather factors."""

        risk_points = 0

        # 1. Wind speed score
        wind = float(weather_data["wind_speed_knots"])

        if wind >= 35:
            wind_score = 3
        elif wind >= 25:
            wind_score = 2
        else:
            wind_score = 1

        risk_points += wind_score

        # 2. Wave height score
        wave = float(weather_data["wave_height_m"])

        if wave >= 4.5:
            wave_score = 3
        elif wave >= 3.0:
            wave_score = 2
        else:
            wave_score = 1

        risk_points += wave_score

        # 3. Visibility score
        visibility = float(weather_data["visibility_km"])

        if visibility < 8:
            visibility_score = 3
        elif visibility < 12:
            visibility_score = 2
        else:
            visibility_score = 1

        risk_points += visibility_score

        # 4. Storm probability score
        storm = float(weather_data["storm_probability"])

        if storm >= 40:
            storm_score = 3
        elif storm >= 20:
            storm_score = 2
        else:
            storm_score = 1

        risk_points += storm_score

        # Final weather risk level
        if risk_points >= 10:
            risk_level = "HIGH"
            recommendation = "Avoid route if possible due to severe weather risk."

        elif risk_points >= 7:
            risk_level = "MEDIUM"
            recommendation = "Monitor weather conditions."

        else:
            risk_level = "LOW"
            recommendation = "Weather conditions are relatively safe."

        return {
            "risk_points": risk_points,
            "risk_level": risk_level,
            "wind_score": wind_score,
            "wave_score": wave_score,
            "visibility_score": visibility_score,
            "storm_score": storm_score,
            "recommendation": recommendation
        }

    def assess_weather(self, route_id):
        """Assess weather conditions for a particular route."""

        route_id = str(route_id).strip()

        if self.weather.empty:
            return {
                "status": "error",
                "message": "Weather dataset is empty or unavailable."
            }

        matching_weather = self.weather[
            self.weather["route_id"].str.upper() == route_id.upper()
        ]

        if matching_weather.empty:
            return {
                "status": "error",
                "message": f"No weather information found for route {route_id}."
            }

        weather_data = matching_weather.iloc[0]

        risk_result = self.calculate_risk(weather_data)

        return {
            "status": "success",
            "weather_id": str(weather_data["weather_id"]),
            "route_id": route_id,
            "region": str(weather_data["region"]),
            "wind_speed_knots": float(weather_data["wind_speed_knots"]),
            "wave_height_m": float(weather_data["wave_height_m"]),
            "visibility_km": float(weather_data["visibility_km"]),
            "storm_probability": float(weather_data["storm_probability"]),
            "weather_condition": str(weather_data["weather_condition"]),
            **risk_result
        }