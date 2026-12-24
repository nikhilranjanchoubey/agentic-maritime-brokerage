"""
Pydantic data schemas for Agentic Maritime Brokerage Platform.
"""

from typing import Optional, List
from pydantic import BaseModel, Field, EmailStr


class RouteRequest(BaseModel):
    """Preserved existing model schema for Route Intelligence API, with optional customs verification inputs."""
    origin: str
    destination: str
    cargo_type: str = "Standard Dry"
    containers: int = Field(default=1, ge=1)
    cargo_desc: Optional[str] = ""
    cargo_weight_kg: Optional[float] = None
    hs_code: Optional[str] = ""
    invoice_number: Optional[str] = ""
    incoterm: Optional[str] = "CIF"
    commercial_invoice_status: Optional[str] = None
    packing_list_status: Optional[str] = None
    certificate_of_origin_status: Optional[str] = None
    bill_of_lading_status: Optional[str] = None
    commercial_invoice_available: Optional[bool] = True
    packing_list_available: Optional[bool] = True
    certificate_of_origin_available: Optional[bool] = True
    bill_of_lading_available: Optional[bool] = False


class LoginRequest(BaseModel):
    email: str
    password: str


class RegisterRequest(BaseModel):
    email: str
    password: str
    full_name: Optional[str] = None
    first_name: Optional[str] = ""
    surname: Optional[str] = ""
    mobile_number: Optional[str] = ""
    address: Optional[str] = ""
    confirm_password: Optional[str] = None
    role: str = "user"  # Public registration is restricted to 'user'
    company: Optional[str] = ""


class UserProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    company: Optional[str] = None


class SavedRouteRequest(BaseModel):
    route_id: str
    origin: str
    destination: str
    route_type: str = "Standard"
    distance_nm: int
    transit_days: int
    base_freight_usd: float
    route_score: float
    notes: Optional[str] = ""


class RouteRecordCreate(BaseModel):
    origin: str
    destination: str
    distance_nm: int = Field(gt=0)
    transit_days: int = Field(gt=0)
    transshipments: int = Field(ge=0)
    route_type: str = "Standard"
    base_freight_usd: float = Field(gt=0)
    route_id: Optional[str] = None


class RouteRecordUpdate(BaseModel):
    origin: Optional[str] = None
    destination: Optional[str] = None
    distance_nm: Optional[int] = None
    transit_days: Optional[int] = None
    transshipments: Optional[int] = None
    route_type: Optional[str] = None
    base_freight_usd: Optional[float] = None


class PricingRecordCreate(BaseModel):
    route_id: str
    fuel_surcharge_usd: float = Field(ge=0)
    port_charge_usd: float = Field(ge=0)
    risk_surcharge_usd: float = Field(ge=0)
    demand_factor: float = Field(gt=0, default=1.0)
    target_margin_percent: float = Field(ge=0, lt=100, default=10.0)


class PricingRecordUpdate(BaseModel):
    fuel_surcharge_usd: Optional[float] = None
    port_charge_usd: Optional[float] = None
    risk_surcharge_usd: Optional[float] = None
    demand_factor: Optional[float] = None
    target_margin_percent: Optional[float] = None


class UserProfileUpdateRequest(BaseModel):
    first_name: Optional[str] = ""
    last_name: Optional[str] = ""
    full_name: Optional[str] = ""
    company: Optional[str] = ""
    phone: Optional[str] = ""
    address: Optional[str] = ""
    country: Optional[str] = ""


class UserPasswordChangeRequest(BaseModel):
    current_password: str
    new_password: str


class AdminUserCreateRequest(BaseModel):
    full_name: str
    email: str
    password: str
    role: str = "user"  # "user" or "admin"
    company: Optional[str] = ""
    status: Optional[str] = "Active"


class AdminUserUpdateRequest(BaseModel):
    full_name: str
    email: str
    role: str = "user"
    company: Optional[str] = ""
    status: Optional[str] = "Active"
    phone: Optional[str] = None
    address: Optional[str] = None
    country: Optional[str] = None


class ShipmentBookingRequest(BaseModel):
    route_id: str
    origin: str
    destination: str
    cargo_desc: str
    cargo_type: str = "Standard Dry"
    containers: int = Field(default=1, ge=1)
    cargo_weight_kg: Optional[float] = Field(default=None, gt=0)
    shipper_name: str
    contact_phone: str
    contact_email: Optional[str] = ""
    pickup_address: str
    delivery_address: str
    pickup_date: str
    transit_days: Optional[int] = 0
    distance_nm: Optional[int] = 0
    transshipments: Optional[int] = 0
    freight_usd: Optional[float] = 0.0
    intermediate_port: Optional[str] = ""
    hs_code: Optional[str] = ""
    invoice_number: Optional[str] = ""
    incoterm: str = "CIF"
    customs_docs_json: Optional[str] = "{}"
    customs_status: Optional[str] = "NEEDS REVIEW"
    weather_risk: Optional[str] = "LOW"


class DocumentReviewRequest(BaseModel):
    decision: str  # APPROVE | REJECT | REQUEST_CORRECTION | NOT_REQUIRED
    comment: Optional[str] = ""


class BookingHsCodeUpdateRequest(BaseModel):
    hs_code: Optional[str] = ""
    reason: Optional[str] = ""


class ShipmentCustomsAssessRequest(BaseModel):
    route_id: Optional[str] = ""
    origin: Optional[str] = ""
    destination: Optional[str] = ""
    cargo_type: Optional[str] = "Dry Container (General)"
    cargo_desc: Optional[str] = ""
    cargo_weight_kg: Optional[float] = None
    containers: int = Field(default=1, ge=1)
    hs_code: Optional[str] = ""
    incoterm: Optional[str] = "CIF"
    invoice_number: Optional[str] = ""
    commercial_invoice_status: Optional[str] = "Available"
    packing_list_status: Optional[str] = "Available"
    certificate_of_origin_status: Optional[str] = "Available"
    bill_of_lading_status: Optional[str] = "Pending"
    shipment_reference: Optional[str] = ""
    require_booking_fields: bool = True


class AdminShipmentReviseRequest(BaseModel):
    route_id: Optional[str] = None
    final_freight_usd: Optional[float] = Field(default=None, gt=0)
    target_margin_percent: Optional[float] = Field(default=None, ge=0, lt=99)
    remarks: Optional[str] = ""
    action: str = "send_for_review"


class CustomerRevisionResponseRequest(BaseModel):
    decision: str
    remarks: Optional[str] = ""


class ShipmentStatusUpdateRequest(BaseModel):
    status: str
    remarks: Optional[str] = ""
    timestamp: Optional[str] = None
    intermediate_port: Optional[str] = ""


class WeatherRecordCreate(BaseModel):
    weather_id: Optional[str] = None
    route_id: str
    region: str
    wind_speed_knots: float = Field(ge=0)
    wave_height_m: float = Field(ge=0)
    visibility_km: float = Field(ge=0)
    storm_probability: float = Field(ge=0, le=100)
    weather_condition: str = "Moderate"


class WeatherRecordUpdate(BaseModel):
    weather_id: Optional[str] = None
    region: Optional[str] = None
    wind_speed_knots: Optional[float] = Field(default=None, ge=0)
    wave_height_m: Optional[float] = Field(default=None, ge=0)
    visibility_km: Optional[float] = Field(default=None, ge=0)
    storm_probability: Optional[float] = Field(default=None, ge=0, le=100)
    weather_condition: Optional[str] = None


class CustomsRecordCreate(BaseModel):
    route_id: str
    cargo_type: str
    country_of_origin: str
    destination_country: str
    hs_code: str
    commercial_invoice: str = "Available"
    packing_list: str = "Available"
    certificate_of_origin: str = "Available"
    bill_of_lading: str = "Available"
    customs_status: str = "VALID"
    restricted_goods: str = "No"
    data_note: Optional[str] = "Verified commercial compliance record"


class CustomsRecordUpdate(BaseModel):
    cargo_type: Optional[str] = None
    country_of_origin: Optional[str] = None
    destination_country: Optional[str] = None
    hs_code: Optional[str] = None
    commercial_invoice: Optional[str] = None
    packing_list: Optional[str] = None
    certificate_of_origin: Optional[str] = None
    bill_of_lading: Optional[str] = None
    customs_status: Optional[str] = None
    restricted_goods: Optional[str] = None
    data_note: Optional[str] = None


class DeliveryReviewRequest(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    review: Optional[str] = Field("", max_length=600)
