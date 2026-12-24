import os
import re
import math
from datetime import datetime
import pandas as pd
from typing import Optional, List
from fastapi import FastAPI, HTTPException, Depends, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.models import (
    RouteRequest,
    LoginRequest,
    RegisterRequest,
    SavedRouteRequest,
    RouteRecordCreate,
    RouteRecordUpdate,
    PricingRecordCreate,
    PricingRecordUpdate,
    WeatherRecordCreate,
    WeatherRecordUpdate,
    CustomsRecordCreate,
    CustomsRecordUpdate,
    UserProfileUpdateRequest,
    UserPasswordChangeRequest,
    AdminUserCreateRequest,
    AdminUserUpdateRequest,
    ShipmentBookingRequest,
    ShipmentCustomsAssessRequest,
    ShipmentStatusUpdateRequest,
    AdminShipmentReviseRequest,
    CustomerRevisionResponseRequest,
    DocumentReviewRequest,
    BookingHsCodeUpdateRequest,
    DeliveryReviewRequest,
)
from app.agents.route_agent import RouteAgent
from app.agents.weather_agent import WeatherAgent
from app.agents.customs_agent import CustomsAgent
from app.services.quotation_service import QuotationService
from app.services.document_storage import (
    MAX_PDF_UPLOAD_BYTES,
    MAX_PDF_UPLOAD_MB,
    validate_pdf_upload,
    save_protected_pdf,
    resolve_protected_pdf_path,
)
from app.data.ports import get_all_ports, get_port_by_name
from app.auth import (
    hash_password,
    verify_password,
    create_access_token,
    decode_access_token
)
from app.database import (
    init_db,
    get_user_by_email,
    get_user_by_id,
    create_user,
    update_last_login,
    list_all_users,
    admin_create_user,
    admin_update_user,
    toggle_user_status,
    delete_user,
    log_search,
    get_user_searches,
    get_recent_searches,
    save_route,
    get_saved_routes,
    delete_saved_route,
    get_platform_stats,
    get_admin_analytics,
    update_user_profile,
    update_user_password,
    split_full_name,
    create_booking,
    get_booking_by_id,
    get_user_bookings,
    get_all_bookings,
    get_tracking_history,
    add_tracking_event,
    get_stages_for_booking,
    get_valid_dispatch_stages,
    get_next_dispatch_milestone,
    build_structured_milestones,
    normalize_milestone_name,
    DIRECT_MILESTONES,
    TRANSSHIPMENT_MILESTONES,
    VALID_SHIPMENT_STAGES,
    approve_booking,
    reject_booking,
    get_pending_bookings,
    revise_booking_by_admin,
    respond_to_booking_revision,
    cancel_booking,
    delete_booking,
    save_user_quotation,
    get_user_quotations,
    delete_user_quotation,
    mark_user_quotations_backfilled,
    get_user_notifications,
    mark_user_notifications_read,
    create_contact_message,
    list_contact_messages,
    get_contact_message_detail,
    reply_contact_message,
    get_user_contact_messages,
    delete_contact_message,
    get_admin_user_full_details,
    VALID_DOCUMENT_TYPES,
    get_configurable_document_requirements,
    get_booking_documents,
    save_uploaded_shipment_document,
    get_document_by_id,
    review_shipment_document,
    admin_list_document_verifications,
    save_delivery_review,
    get_db_connection,
)

# Initialize database tables and seed default accounts
init_db()

app = FastAPI(
    title="Agentic Maritime Brokerage Platform",
    description="AI-powered maritime freight quotation and route intelligence platform",
    version="2.0.0"
)

# Configure CORS for frontend communication
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize Route Agent, Weather Agent, Customs Agent & Quotation Service

backend_dir = os.path.dirname(os.path.abspath(__file__))

route_agent = RouteAgent(backend_dir)

weather_agent = WeatherAgent(backend_dir)

customs_agent = CustomsAgent(backend_dir)

quotation_service = QuotationService()

_csv_mtimes = {}


def _sync_csv_agents_if_modified():
    """Reload CSV-backed agents automatically if any dataset file changes on disk."""
    targets = [
        ("routes", route_agent.dataset_path, lambda: (route_agent.reload_routes(), quotation_service.route_agent.reload_routes())),
        ("pricing", quotation_service.pricing_agent.dataset_path, lambda: quotation_service.pricing_agent.reload_pricing()),
        ("weather", weather_agent.dataset_path, lambda: weather_agent.reload_weather()),
        ("customs", customs_agent.dataset_path, lambda: customs_agent.reload_customs()),
    ]
    for key, path, reload_fn in targets:
        if path and os.path.exists(path):
            mtime = os.path.getmtime(path)
            if _csv_mtimes.get(key) is None:
                _csv_mtimes[key] = mtime
            elif _csv_mtimes[key] != mtime:
                reload_fn()
                _csv_mtimes[key] = mtime


_sync_csv_agents_if_modified()


@app.middleware("http")
async def csv_auto_reload_middleware(request: Request, call_next):
    _sync_csv_agents_if_modified()
    return await call_next(request)

# ==============================================================================
# AUTHENTICATION DEPENDENCIES (RBAC)
# ==============================================================================

def get_current_user(request: Request) -> dict:
    """Extract and verify JWT bearer token from request header."""
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token required. Please sign in."
        )

    token = auth_header.split(" ")[1]
    payload = decode_access_token(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired or invalid token. Please sign in again."
        )

    user = get_user_by_id(payload.get("sub"))
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account no longer exists."
        )

    user_status = (user.get("status") or "Active").strip().lower()
    if user_status in ["inactive", "deactivated"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been deactivated by the administrator. Please contact port administration (admin@gmail.com) to reactivate your account."
        )

    return user


def get_optional_user(request: Request) -> Optional[dict]:
    """Optionally extract user if Bearer token is provided, without failing if absent."""
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return None

    token = auth_header.split(" ")[1]
    payload = decode_access_token(token)
    if not payload:
        return None

    return get_user_by_id(payload.get("sub"))


def require_admin(user: dict = Depends(get_current_user)) -> dict:
    """Enforce administrator role for protected admin endpoints."""
    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: Administrator privileges required."
        )
    return user


# ==============================================================================
# PUBLIC & SYSTEM ENDPOINTS
# ==============================================================================

@app.get("/")
def home():
    """Preserved root endpoint for platform heartbeat."""
    return {
        "message": "Agentic Maritime Brokerage API is running",
        "project": "Maritime Freight Quotation Platform",
        "status": "Operational",
        "version": "2.0.0"
    }


@app.get("/ports")
def list_ports():
    """Return searchable global ports with UN/LOCODE, country and coordinates."""
    return {"ports": get_all_ports()}


@app.get("/routes/origins")
def get_route_origins():
    """Return all available origin ports in the route dataset."""
    return {"origins": route_agent.get_available_origins()}


@app.get("/routes/destinations")
def get_route_destinations(origin: str):
    """Return all available destination ports for a selected origin port."""
    destinations = route_agent.get_available_destinations(origin)
    return {"origin": origin, "destinations": destinations}


# ==============================================================================
# WEATHER INTELLIGENCE API
# ==============================================================================

@app.get("/api/weather/{route_id}")
def get_route_weather(route_id: str):
    """
    Get weather conditions and calculate weather risk
    for a particular shipping route.
    """

    result = weather_agent.assess_weather(route_id)

    if result.get("status") == "error":
        raise HTTPException(
            status_code=404,
            detail=result.get("message")
        )

    return {
        "status": "success",
        "message": "Weather assessment completed successfully.",
        "weather_assessment": result
    }
    
# ==============================================================================
# CUSTOMS INTELLIGENCE API
# ==============================================================================

@app.get("/api/customs/document-requirements")
def get_shipment_document_requirements(
    cargo_type: str = "",
    origin: str = "",
    destination: str = "",
    incoterm: str = "CIF",
    dispatch_status: str = "Pending Approval",
):
    """
    Return configurable shipment document requirements based on cargo type, corridor,
    Incoterm, and shipment stage. Note: Bill of Lading is treated as a later-stage document.
    """
    reqs = get_configurable_document_requirements(
        cargo_type=cargo_type,
        origin=origin,
        destination=destination,
        incoterm=incoterm,
        dispatch_status=dispatch_status,
    )
    return {
        "status": "success",
        "max_file_size_mb": MAX_PDF_UPLOAD_MB,
        "accepted_formats": ["application/pdf"],
        "hs_code_required_at_booking": False,
        "incoterm_required": True,
        "requirements": reqs,
    }


@app.get("/api/customs/{route_id}")
def get_route_customs(route_id: str):
    """
    Validate customs information and required documents
    for a particular shipping route.
    """

    result = customs_agent.assess_customs(route_id)

    if result.get("status") == "error":
        raise HTTPException(
            status_code=404,
            detail=result.get("message")
        )

    return {
        "status": "success",
        "message": "Customs assessment completed successfully.",
        "customs_assessment": result
    }


@app.post("/api/customs/assess-shipment")
def assess_shipment_customs(req: ShipmentCustomsAssessRequest):
    """
    Evaluate preliminary shipment-specific customs readiness using actual
    submitted cargo, HS code, Incoterm, invoice reference, weight, and documents.
    """
    doc_flags = {
        "commercial_invoice": req.commercial_invoice_status,
        "packing_list": req.packing_list_status,
        "certificate_of_origin": req.certificate_of_origin_status,
        "bill_of_lading": req.bill_of_lading_status,
    }
    assessment = customs_agent.assess_shipment(
        route_id=req.route_id or "",
        origin=req.origin or "",
        destination=req.destination or "",
        cargo_type=req.cargo_type or "",
        cargo_desc=req.cargo_desc or "",
        cargo_weight_kg=req.cargo_weight_kg,
        containers=req.containers or 1,
        hs_code=req.hs_code or "",
        incoterm=req.incoterm or "CIF",
        invoice_number=req.invoice_number or "",
        doc_flags=doc_flags,
        shipment_reference=req.shipment_reference or "",
        require_booking_fields=req.require_booking_fields,
    )
    return {
        "status": "success",
        "message": "Preliminary shipment customs assessment completed.",
        "customs_assessment": assessment,
    }


@app.get("/popular-routes")
def popular_routes():
    """Curated list of high-volume international shipping corridors inspired by SkyTech."""
    corridors = [
        {
            "id": "corridor-1",
            "origin": "Chennai",
            "origin_country": "India",
            "origin_code": "INMAA",
            "destination": "Rotterdam",
            "destination_country": "Netherlands",
            "destination_code": "NLRTM",
            "distance_nm": 6420,
            "transit_days": 19,
            "category": "East-West Gateway",
            "badge": "★ PRIMARY CORRIDOR",
            "estimated_freight_usd": 2180,
            "image": "/assets/container-ship-sea.jpg"
        },
        {
            "id": "corridor-2",
            "origin": "Mumbai",
            "origin_country": "India",
            "origin_code": "INBOM",
            "destination": "Singapore",
            "destination_country": "Singapore",
            "destination_code": "SGSIN",
            "distance_nm": 2410,
            "transit_days": 6,
            "category": "Strait of Malacca Express",
            "badge": "⚡ EXPRESS DIRECT",
            "estimated_freight_usd": 950,
            "image": "/assets/aerial-cargo.jpg"
        },
        {
            "id": "corridor-3",
            "origin": "Shanghai",
            "origin_country": "China",
            "origin_code": "CNSHA",
            "destination": "Los Angeles",
            "destination_country": "United States",
            "destination_code": "USLAX",
            "distance_nm": 5700,
            "transit_days": 12,
            "category": "Transpacific Mega-Route",
            "badge": "★ TOP TRADE LANE",
            "estimated_freight_usd": 2350,
            "image": "/assets/port-cranes.jpg"
        },
        {
            "id": "corridor-4",
            "origin": "Singapore",
            "origin_country": "Singapore",
            "origin_code": "SGSIN",
            "destination": "Hamburg",
            "destination_country": "Germany",
            "destination_code": "DEHAM",
            "distance_nm": 8390,
            "transit_days": 21,
            "category": "Asia-Europe Trunk",
            "badge": "🌿 ECO MARITIME",
            "estimated_freight_usd": 3100,
            "image": "/assets/hero-port.jpg"
        },
        {
            "id": "corridor-5",
            "origin": "Jebel Ali",
            "origin_country": "United Arab Emirates",
            "origin_code": "AEJEA",
            "destination": "Rotterdam",
            "destination_country": "Netherlands",
            "destination_code": "NLRTM",
            "distance_nm": 6180,
            "transit_days": 15,
            "category": "Middle East European Link",
            "badge": "⚡ HIGH FREQUENCY",
            "estimated_freight_usd": 2380,
            "image": "/assets/auth-login.jpg"
        },
        {
            "id": "corridor-6",
            "origin": "Colombo",
            "origin_country": "Sri Lanka",
            "origin_code": "LKCMB",
            "destination": "Chennai",
            "destination_country": "India",
            "destination_code": "INMAA",
            "distance_nm": 385,
            "transit_days": 2,
            "category": "Subcontinent Feeder",
            "badge": "★ REGIONAL HUB",
            "estimated_freight_usd": 450,
            "image": "/assets/colombo-chennai.jpg"
        }
    ]
    return {"popular_routes": corridors}


# ==============================================================================
# ROUTE INTELLIGENCE ENGINE (PRESERVED & ENHANCED)
# ==============================================================================

def _sanitize_public_pricing(pricing_dict: Optional[dict]) -> Optional[dict]:
    """Strip confidential internal cost, demand factor, and margin fields for non-admins."""
    if not pricing_dict:
        return pricing_dict
    return {
        "route_id": pricing_dict.get("route_id"),
        "base_freight_usd": pricing_dict.get("base_freight_usd"),
        "fuel_surcharge_usd": pricing_dict.get("fuel_surcharge_usd"),
        "port_charge_usd": pricing_dict.get("port_charge_usd"),
        "risk_surcharge_usd": pricing_dict.get("risk_surcharge_usd"),
        "demand_adjustment_usd": pricing_dict.get("demand_adjustment_usd"),
        "commercial_service_charge_usd": pricing_dict.get("commercial_service_charge_usd"),
    }


def _sanitize_public_margin(margin_dict: Optional[dict]) -> Optional[dict]:
    """Strip confidential margin percentages and profit figures for non-admins."""
    if not margin_dict:
        return margin_dict
    return {
        "selling_price_per_container_usd": margin_dict.get("selling_price_per_container_usd"),
        "total_selling_price_usd": margin_dict.get("total_selling_price_usd"),
    }


@app.post("/analyze-route")
def analyze_route(request_body: RouteRequest, request: Request):
    """
    Main Route Intelligence & Quotation endpoint.
    Integrates Route Agent, Pricing Agent, and Margin Agent via QuotationService.
    Maintains 100% backward compatibility with existing contract.
    """
    if request_body.origin.strip().lower() == request_body.destination.strip().lower():
        raise HTTPException(
            status_code=400,
            detail="Origin port and destination port cannot be identical."
        )

    # Connect all three agents through QuotationService
    quote_result = quotation_service.generate_quotation(
        origin=request_body.origin,
        destination=request_body.destination,
        cargo_type=request_body.cargo_type,
        containers=request_body.containers
    )

    if quote_result.get("status") == "success":
        result = quote_result
    else:
        # Graceful fallback: check if route_agent has route when pricing is not found
        fallback = route_agent.analyze_route(
            request_body.origin,
            request_body.destination,
            request_body.cargo_type,
            request_body.containers
        )
        if fallback.get("status") == "success":
            result = fallback
            result["pricing"] = None
            result["margin"] = None
            result["quotation"] = {
                "price_per_container_usd": fallback["recommended_route"]["base_freight_usd"],
                "total_quotation_usd": fallback["recommended_route"]["total_freight_usd"],
                "currency": "USD"
            }
        else:
            return quote_result

    # Attach live Weather Risk & Shipper Customs Verification on recommended + alternative routes
    if result.get("status") == "success":
        doc_flags = {
            "commercial_invoice": request_body.commercial_invoice_status if request_body.commercial_invoice_status else bool(request_body.commercial_invoice_available if request_body.commercial_invoice_available is not None else True),
            "packing_list": request_body.packing_list_status if request_body.packing_list_status else bool(request_body.packing_list_available if request_body.packing_list_available is not None else True),
            "certificate_of_origin": request_body.certificate_of_origin_status if request_body.certificate_of_origin_status else bool(request_body.certificate_of_origin_available if request_body.certificate_of_origin_available is not None else True),
            "bill_of_lading": request_body.bill_of_lading_status if request_body.bill_of_lading_status else bool(request_body.bill_of_lading_available if request_body.bill_of_lading_available is not None else False),
        }
        rec = result.get("recommended_route") or {}
        rec_rid = str(rec.get("route_id") or "")
        if rec_rid:
            w_rec = weather_agent.assess_weather(rec_rid)
            if w_rec.get("status") == "success":
                rec["weather_risk"] = w_rec.get("risk_level", "MEDIUM")
                rec["weather_summary"] = {
                    "risk_level": w_rec.get("risk_level"),
                    "weather_condition": w_rec.get("weather_condition"),
                    "region": w_rec.get("region"),
                    "storm_probability": w_rec.get("storm_probability"),
                }
            c_rec = customs_agent.assess_shipment(
                route_id=rec_rid,
                origin=request_body.origin,
                destination=request_body.destination,
                cargo_type=request_body.cargo_type,
                cargo_desc=request_body.cargo_desc or "",
                cargo_weight_kg=request_body.cargo_weight_kg,
                containers=request_body.containers,
                hs_code=request_body.hs_code or "",
                invoice_number=request_body.invoice_number or "",
                incoterm=request_body.incoterm or "CIF",
                doc_flags=doc_flags,
                require_booking_fields=False,
            )
            result["customs_verification"] = c_rec
            rec["customs_status"] = c_rec.get("customs_status", "VALID")
        for alt in result.get("alternative_routes") or []:
            a_rid = str(alt.get("route_id") or "")
            if a_rid:
                w_alt = weather_agent.assess_weather(a_rid)
                if w_alt.get("status") == "success":
                    alt["weather_risk"] = w_alt.get("risk_level", "MEDIUM")
                    alt["weather_summary"] = {
                        "risk_level": w_alt.get("risk_level"),
                        "weather_condition": w_alt.get("weather_condition"),
                        "region": w_alt.get("region"),
                        "storm_probability": w_alt.get("storm_probability"),
                    }
                c_alt = customs_agent.assess_shipment(
                    route_id=a_rid,
                    origin=request_body.origin,
                    destination=request_body.destination,
                    cargo_type=request_body.cargo_type,
                    cargo_desc=request_body.cargo_desc or "",
                    cargo_weight_kg=request_body.cargo_weight_kg,
                    containers=request_body.containers,
                    hs_code=request_body.hs_code or "",
                    invoice_number=request_body.invoice_number or "",
                    incoterm=request_body.incoterm or "CIF",
                    doc_flags=doc_flags,
                    require_booking_fields=False,
                )
                alt["customs_status"] = c_alt.get("customs_status", "VALID")

    # If user is authenticated, log search to history
    user = get_optional_user(request)
    user_id = user["id"] if user else None
    user_email = user["email"] if user else None

    if result.get("status") == "success":
        log_search(
            origin=request_body.origin,
            destination=request_body.destination,
            cargo_type=request_body.cargo_type,
            containers=request_body.containers,
            result=result,
            user_id=user_id,
            user_email=user_email
        )
        if user_id and result.get("pricing") and result.get("quotation"):
            saved_qt = save_user_quotation(
                user_id=user_id,
                origin=request_body.origin,
                destination=request_body.destination,
                cargo_type=request_body.cargo_type,
                containers=request_body.containers,
                result=result
            )
            if saved_qt:
                result = dict(result)
                q_copy = dict(result["quotation"])
                q_copy["quotation_ref"] = saved_qt["quotation_ref"]
                result["quotation"] = q_copy

    # Restrict confidential margin, profit, and internal cost details to authorized administrators
    is_admin = bool(user and user.get("role") == "admin")
    if result.get("status") == "success" and not is_admin:
        result = dict(result)
        if result.get("margin"):
            result["margin"] = _sanitize_public_margin(result["margin"])
        if result.get("pricing"):
            result["pricing"] = _sanitize_public_pricing(result["pricing"])

        # Filter recommended route nested objects for non-admins
        if result.get("recommended_route"):
            rec = dict(result["recommended_route"])
            if rec.get("margin"):
                rec["margin"] = _sanitize_public_margin(rec["margin"])
            if rec.get("pricing"):
                rec["pricing"] = _sanitize_public_pricing(rec["pricing"])
            result["recommended_route"] = rec

        # Filter alternative routes for non-admins
        if result.get("alternative_routes"):
            filtered_alts = []
            for alt in result["alternative_routes"]:
                alt_copy = dict(alt)
                if alt_copy.get("margin"):
                    alt_copy["margin"] = _sanitize_public_margin(alt_copy["margin"])
                if alt_copy.get("pricing"):
                    alt_copy["pricing"] = _sanitize_public_pricing(alt_copy["pricing"])
                filtered_alts.append(alt_copy)
            result["alternative_routes"] = filtered_alts

    return result


# ==============================================================================
# AUTHENTICATION ENDPOINTS & VALIDATIONS
# ==============================================================================

def validate_mobile_number(mobile: Optional[str]) -> Optional[str]:
    """
    Validates mobile number against the strict rules:
    - Required: Cannot be empty
    - Digits only: Only 0-9 allowed
    - Length: Exactly 10 digits
    - Starting digit: Must start with 6, 7, 8, or 9
    - Cannot start with 0 or 1-5
    - No alphabets, special characters, spaces, or decimals
    """
    if not mobile or not str(mobile).strip():
        return "Mobile Number is required."
    clean = str(mobile).strip()
    if any(c.isspace() for c in clean):
        return "Mobile number cannot contain spaces."
    if "." in clean:
        return "Mobile number cannot contain decimal values."
    if any(c.isalpha() for c in clean):
        return "Mobile number cannot contain alphabets."
    if not clean.isdigit():
        return "Mobile number cannot contain special characters (digits 0–9 only)."
    if len(clean) != 10:
        return "Mobile number must be exactly 10 digits."
    if clean.startswith("0"):
        return "Mobile number cannot start with 0. Must start with 6, 7, 8, or 9."
    if clean[0] in "12345":
        return "Mobile number cannot start with 1–5. Must start with 6, 7, 8, or 9."
    if clean[0] not in "6789":
        return "Mobile number must start with 6, 7, 8, or 9."
    return None


def validate_email_address(email: Optional[str]) -> Optional[str]:
    """
    Validates email address against the strict rules:
    - Required: Cannot be empty
    - Must contain @: Exactly one @ symbol
    - Username required: Text before @ cannot be empty, max 64 chars
    - Domain required: Text after @ cannot be empty, max 254 chars total
    - Must contain domain extension (e.g. .com, .in, .org)
    - No spaces
    - No consecutive dots ('..') in username or domain
    - Cannot start or end with a dot
    - Valid domain: letters, numbers, hyphens, and dots (no start/end hyphens)
    - No consecutive @
    """
    if not email or not str(email).strip():
        return "Email ID is required."
    clean = str(email).strip()
    if len(clean) > 254:
        return "Email address cannot exceed 254 characters."
    if any(c.isspace() for c in clean):
        return "Email address cannot contain spaces."
    at_count = clean.count("@")
    if at_count == 0:
        return "Email must contain an '@' symbol."
    if at_count > 1:
        return "Email must contain exactly one '@' symbol (no consecutive or duplicate '@')."

    username, domain = clean.split("@")

    # Username rules
    if not username:
        return "Email username (before @) cannot be empty."
    if len(username) > 64:
        return "Email username cannot exceed 64 characters."
    if username.startswith("."):
        return "Email username cannot start with a dot."
    if username.endswith("."):
        return "Email username cannot end with a dot."
    if ".." in username:
        return "Email cannot contain consecutive dots ('..')."
    if not re.match(r"^[a-zA-Z0-9._%+-]+$", username):
        return "Email username contains invalid characters."

    # Domain rules
    if not domain:
        return "Email domain (after @) cannot be empty."
    if domain.startswith("."):
        return "Email domain cannot start with a dot."
    if domain.endswith("."):
        return "Email domain cannot end with a dot."
    if ".." in domain:
        return "Email domain cannot contain consecutive dots ('..')."

    domain_parts = domain.split(".")
    if len(domain_parts) < 2:
        return "Email domain must include a domain extension (e.g. .com, .in, .org)."
    ext = domain_parts[-1]
    if not ext or len(ext) < 2 or not ext.isalpha():
        return "Email domain extension must be valid letters (e.g. .com, .in, .org)."
    for part in domain_parts:
        if not part:
            return "Email domain cannot contain empty segments."
        if not re.match(r"^[a-zA-Z0-9-]+$", part):
            return "Email domain can only contain letters, numbers, hyphens, and dots."
        if part.startswith("-") or part.endswith("-"):
            return "Email domain parts cannot start or end with a hyphen."

    return None


def _serialize_user_profile(user: dict) -> dict:
    """Serialize user profile consistently across auth and profile endpoints."""
    fn_fallback, ln_fallback = split_full_name(user.get("full_name", ""))
    first_name = (user.get("first_name") or "").strip() or fn_fallback
    last_name = (user.get("last_name") if user.get("last_name") is not None else ln_fallback).strip()
    return {
        "id": user["id"],
        "email": user["email"],
        "first_name": first_name,
        "last_name": last_name,
        "full_name": user["full_name"],
        "role": user["role"],
        "company": user.get("company", "") or "",
        "phone": user.get("phone", "") or "",
        "address": user.get("address", "") or "",
        "country": user.get("country", "") or "",
        "status": user.get("status", "Active") or "Active",
        "created_at": user.get("created_at", ""),
        "last_login": user.get("last_login"),
    }


@app.post("/auth/register")
def register(req: RegisterRequest):
    """Register a new shipper account with secure password hashing and profile validation."""
    email_clean = req.email.strip().lower() if req.email else ""
    email_err = validate_email_address(email_clean)
    if email_err:
        raise HTTPException(status_code=400, detail=email_err)

    # Determine first name, surname, and full name
    first = req.first_name.strip() if req.first_name else ""
    last = req.surname.strip() if req.surname else ""
    
    if req.full_name and req.full_name.strip() and (not first or not last):
        parts = req.full_name.strip().split(" ", 1)
        first = first or parts[0]
        last = last or (parts[1] if len(parts) > 1 else parts[0])

    if not first or not last:
        raise HTTPException(status_code=400, detail="First Name and Surname are required.")

    # Validate names have NO digits/numbers and contain valid letters only
    if re.search(r"\d", first) or not re.match(r"^[a-zA-Z\s'-]+$", first):
        raise HTTPException(status_code=400, detail="First Name must contain letters only (no numbers or digits allowed).")
    if re.search(r"\d", last) or not re.match(r"^[a-zA-Z\s'-]+$", last):
        raise HTTPException(status_code=400, detail="Surname must contain letters only (no numbers or digits allowed).")

    name = f"{first} {last}".strip()

    # Validate mobile number: must be exactly 10 digits starting with 6, 7, 8, or 9
    phone_raw = req.mobile_number.strip() if req.mobile_number else ""
    mobile_err = validate_mobile_number(phone_raw)
    if mobile_err:
        raise HTTPException(status_code=400, detail=mobile_err)

    # Validate password length: minimum 6 characters
    if len(req.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters in length.")

    # Validate confirm password
    if req.confirm_password is not None and req.confirm_password != req.password:
        raise HTTPException(status_code=400, detail="Password and confirm password do not match.")

    existing = get_user_by_email(email_clean)
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email address already exists.")

    pwd_hash, salt = hash_password(req.password)
    # Strictly enforce 'user' role for public shipper registration
    new_user = create_user(
        email=email_clean,
        password_hash=pwd_hash,
        salt=salt,
        full_name=name,
        role="user",
        company=req.company or "",
        phone=phone_raw,
        address=req.address or "",
        first_name=first,
        last_name=last
    )

    token = create_access_token({
        "sub": new_user["id"],
        "email": new_user["email"],
        "role": new_user["role"],
        "name": new_user["full_name"]
    })

    return {
        "status": "success",
        "message": "Shipper account created successfully.",
        "token": token,
        "user": _serialize_user_profile(new_user)
    }


@app.post("/auth/login")
def login(req: LoginRequest):
    """Authenticate user with email and password, returning JWT access token."""
    email_clean = req.email.strip().lower()
    user = get_user_by_email(email_clean)
    if not user:
        raise HTTPException(
            status_code=404,
            detail="No user account found with this email address. Please check your credentials or register a new account."
        )

    # Check if user account is deactivated
    user_status = (user.get("status") or "Active").strip().lower()
    if user_status in ["inactive", "deactivated"]:
        raise HTTPException(
            status_code=403,
            detail="Your account has been deactivated by the administrator. Please contact port administration (admin@gmail.com) to reactivate your account."
        )

    if not verify_password(req.password, user["password_hash"], user["salt"]):
        raise HTTPException(status_code=401, detail="Invalid email address or password.")

    update_last_login(user["id"])

    token = create_access_token({
        "sub": user["id"],
        "email": user["email"],
        "role": user["role"],
        "name": user["full_name"]
    })

    return {
        "status": "success",
        "message": f"Welcome back, {user['full_name']}!",
        "token": token,
        "user": _serialize_user_profile(user)
    }


@app.get("/auth/me")
def get_profile(user: dict = Depends(get_current_user)):
    """Return current authenticated user profile."""
    return {
        "user": _serialize_user_profile(user)
    }


# ==============================================================================
# USER DASHBOARD ENDPOINTS
# ==============================================================================

@app.get("/user/dashboard")
def user_dashboard(user: dict = Depends(get_current_user)):
    """Comprehensive user dashboard analytics, recent searches, and saved routes."""
    searches = get_user_searches(user["id"], limit=10)
    saved = get_saved_routes(user["id"])

    total_containers = sum(s.get("containers", 0) for s in searches)
    total_freight_quoted = sum(s.get("total_freight_usd", 0.0) or 0.0 for s in searches)

    return {
        "user": _serialize_user_profile(user),
        "stats": {
            "total_searches": len(searches),
            "saved_routes_count": len(saved),
            "total_containers_quoted": total_containers,
            "total_freight_quoted": round(total_freight_quoted, 2)
        },
        "recent_searches": searches,
        "saved_routes": saved
    }


@app.put("/user/profile")
def update_profile(req: UserProfileUpdateRequest, user: dict = Depends(get_current_user)):
    """Update authenticated user's profile information (Shipper or Admin)."""
    first = (req.first_name or "").strip()
    last = (req.last_name or "").strip()
    if not first and req.full_name and req.full_name.strip():
        first, parsed_last = split_full_name(req.full_name)
        if not last:
            last = parsed_last

    if not first:
        raise HTTPException(status_code=400, detail="First Name is required.")
    if re.search(r"\d", first) or not re.match(r"^[a-zA-Z\s'-]+$", first):
        raise HTTPException(status_code=400, detail="First Name must contain letters only (no numbers allowed).")
    if last and (re.search(r"\d", last) or not re.match(r"^[a-zA-Z\s'-]+$", last)):
        raise HTTPException(status_code=400, detail="Last Name must contain letters only (no numbers allowed).")

    phone_clean = (req.phone or "").strip()
    if phone_clean:
        phone_err = validate_mobile_number(phone_clean)
        if phone_err:
            raise HTTPException(status_code=400, detail=phone_err)

    combined_full = f"{first} {last}".strip()
    updated = update_user_profile(
        user_id=user["id"],
        full_name=combined_full,
        company=req.company or "",
        phone=phone_clean,
        address=req.address or "",
        country=req.country or "",
        first_name=first,
        last_name=last
    )
    if not updated:
        raise HTTPException(status_code=400, detail="Failed to update profile.")
    return {
        "status": "success",
        "message": "Profile updated successfully.",
        "user": _serialize_user_profile(updated)
    }


@app.post("/user/change-password")
def change_password(req: UserPasswordChangeRequest, user: dict = Depends(get_current_user)):
    """Verify current password and update to new password."""
    db_user = get_user_by_id(user["id"])
    if not db_user:
        raise HTTPException(status_code=404, detail="User not found.")
    
    if not verify_password(req.current_password, db_user["password_hash"], db_user["salt"]):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    
    if len(req.new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")
    
    new_hash, new_salt = hash_password(req.new_password)
    update_user_password(user["id"], new_hash, new_salt)
    return {"status": "success", "message": "Password updated successfully."}


@app.get("/user/searches")
def user_searches(user: dict = Depends(get_current_user)):
    """All searches performed by user."""
    return {"searches": get_user_searches(user["id"], limit=50)}


@app.get("/user/saved-routes")
def list_user_saved_routes(user: dict = Depends(get_current_user)):
    """User bookmarked route recommendations."""
    return {"saved_routes": get_saved_routes(user["id"])}


@app.post("/user/saved-routes")
def create_saved_route(req: SavedRouteRequest, user: dict = Depends(get_current_user)):
    """Save a recommended route to user's saved list."""
    saved = save_route(user["id"], req.model_dump())
    return {"status": "success", "message": "Route saved successfully.", "saved_route": saved}


@app.delete("/user/saved-routes/{saved_id}")
def remove_saved_route(saved_id: int, user: dict = Depends(get_current_user)):
    """Remove a saved route from user's bookmarks."""
    deleted = delete_saved_route(user["id"], saved_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Saved route not found or unauthorized.")
    return {"status": "success", "message": "Saved route removed successfully."}


@app.get("/user/quotations")
def list_user_quotations(user: dict = Depends(get_current_user)):
    """
    Return customer-facing freight quotations aligned 1-to-1 with the user's bookings.
    Each quotation carries the exact Admin approval timestamp ('approved_at') as its PDF issue date.
    """
    bookings = get_user_bookings(user["id"])
    routes_df = route_agent.routes
    quotations = []

    def _to_utc_iso(ts: Optional[str]) -> Optional[str]:
        if not ts:
            return None
        s = str(ts).strip()
        if not s:
            return None
        if "T" not in s and " " in s:
            s = s.replace(" ", "T", 1)
        if not s.endswith("Z") and "+" not in s:
            s = f"{s}Z"
        return s

    for b in bookings:
        b_id = b["booking_id"]
        r_id = str(b.get("route_id") or "").strip()
        cont = max(1, int(b.get("containers") or 1))
        freight_total = float(b.get("freight_usd") or 0.0)
        b_status = (b.get("booking_status") or "Pending").strip()

        # Lookup route metadata
        route_type = "Standard"
        base_freight = round(freight_total / cont, 2)
        if not routes_df.empty and r_id:
            match = routes_df[routes_df["route_id"].astype(str).str.strip().str.upper() == r_id.upper()]
            if not match.empty:
                row0 = match.iloc[0]
                route_type = str(row0.get("route_type") or "Standard")
                base_freight = float(row0.get("base_freight_usd") or base_freight)

        # Calculate public surcharge breakdown via PricingAgent + MarginAgent
        fuel_usd = 0.0
        port_usd = 0.0
        risk_usd = 0.0
        csc_usd = 0.0
        per_teu_price = round(freight_total / cont, 2)

        pr = quotation_service.pricing_agent.calculate_cost(route_id=r_id, base_freight=base_freight)
        if pr.get("status") == "success":
            mr = quotation_service.margin_agent.calculate_margin(
                cost_per_container=pr["demand_adjusted_cost_usd"],
                target_margin_percent=pr["target_margin_percent"],
            )
            if mr.get("status") == "success":
                expected_total = round(mr["selling_price_per_container_usd"] * cont, 2)
                if abs(freight_total - expected_total) <= 1.0:
                    fuel_usd = float(pr["fuel_surcharge_usd"])
                    port_usd = float(pr["port_charge_usd"])
                    risk_usd = float(pr["risk_surcharge_usd"])
                    demand_adj = round(pr["demand_adjusted_cost_usd"] - pr["operating_cost_usd"], 2)
                    csc_usd = round(demand_adj + mr["profit_per_container_usd"], 2)
                else:
                    # Legacy booking recorded at base freight before itemized CSC rollout
                    base_freight = per_teu_price
            else:
                base_freight = per_teu_price
        else:
            base_freight = per_teu_price

        # Exact Admin approval timestamp from tracking timeline
        approved_at = None
        if b_status.lower() == "approved":
            events = get_tracking_history(b_id)
            for ev in events:
                ev_status = (ev.get("status") or "").strip().lower()
                if ev_status in ("booking confirmed", "booking approved", "approved"):
                    approved_at = _to_utc_iso(ev.get("timestamp") or ev.get("created_at"))
                    break
            if not approved_at:
                approved_at = _to_utc_iso(b.get("updated_at") or b.get("created_at"))

        quotations.append({
            "id": b.get("id"),
            "quotation_ref": f"QT-{b_id.replace('BK-', '')}",
            "booking_id": b_id,
            "booking_status": b_status,
            "route_id": r_id,
            "origin": b.get("origin", ""),
            "destination": b.get("destination", ""),
            "route_type": route_type,
            "cargo_type": b.get("cargo_type", "Standard Dry"),
            "containers": cont,
            "transit_days": int(b.get("transit_days") or 0),
            "distance_nm": int(b.get("distance_nm") or 0),
            "transshipments": int(b.get("transshipments") or 0),
            "intermediate_port": b.get("intermediate_port", "") or "",
            "hs_code": b.get("hs_code", "") or "",
            "invoice_number": b.get("invoice_number", "") or "",
            "incoterm": b.get("incoterm", "CIF") or "CIF",
            "customs_status": b.get("customs_status", "VALID") or "VALID",
            "weather_risk": b.get("weather_risk", "LOW") or "LOW",
            "revised_by_admin": bool(b.get("revised_by_admin")),
            "admin_review_notes": b.get("admin_review_notes", "") or "",
            "base_freight_usd": round(base_freight, 2),
            "fuel_surcharge_usd": round(fuel_usd, 2),
            "port_charge_usd": round(port_usd, 2),
            "risk_surcharge_usd": round(risk_usd, 2),
            "commercial_service_charge_usd": round(csc_usd, 2),
            "price_per_container_usd": per_teu_price,
            "total_quotation_usd": round(freight_total, 2),
            "created_at": _to_utc_iso(b.get("created_at")),
            "approved_at": approved_at,
        })

    return {"quotations": quotations, "total": len(quotations)}


@app.delete("/user/quotations/{quotation_id}")
def remove_user_quotation(quotation_id: int, user: dict = Depends(get_current_user)):
    """Delete a saved quotation belonging to the authenticated user."""
    deleted = delete_user_quotation(user["id"], quotation_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Quotation not found or unauthorized.")
    return {"status": "success", "message": "Quotation removed successfully."}


@app.get("/user/notifications")
def list_user_notifications(user: dict = Depends(get_current_user)):
    """Return chronological booking & shipment milestone notifications for the user."""
    return get_user_notifications(user["id"], limit=60)


@app.post("/user/notifications/read")
def read_user_notifications(payload: Optional[dict] = None, user: dict = Depends(get_current_user)):
    """Mark specified or all notifications as read for the authenticated user."""
    event_keys = (payload or {}).get("event_keys")
    remaining = mark_user_notifications_read(user["id"], event_keys=event_keys)
    return {"status": "success", "unread_count": remaining}


# ==============================================================================
# SHIPMENT BOOKING & TRACKING ENDPOINTS
# ==============================================================================

@app.post("/shipments/book")
def book_shipment(req: ShipmentBookingRequest, user: dict = Depends(get_current_user)):
    """
    Book a selected route for shipping.
    Creates booking record and initial 'Order Placed' tracking timeline event.
    """
    if not req.cargo_desc.strip():
        raise HTTPException(status_code=400, detail="Please provide a cargo description.")
    if not req.shipper_name.strip():
        raise HTTPException(status_code=400, detail="Please provide the shipper or booking contact name.")
    if not req.contact_phone.strip():
        raise HTTPException(status_code=400, detail="Please provide a contact phone number.")
    if not req.pickup_address.strip():
        raise HTTPException(status_code=400, detail="Please provide the cargo pickup address.")
    if not req.delivery_address.strip():
        raise HTTPException(status_code=400, detail="Please provide the cargo delivery address.")
    if not req.pickup_date.strip():
        raise HTTPException(status_code=400, detail="Please provide the expected pickup date.")
    if req.contact_email and req.contact_email.strip():
        email_err = validate_email_address(req.contact_email.strip())
        if email_err:
            raise HTTPException(status_code=400, detail=email_err)

    import json as _json

    payload = req.model_dump()
    if not (payload.get("contact_email") or "").strip():
        payload["contact_email"] = user.get("email", "")
    r_id = str(req.route_id or "").strip().upper()
    cont = max(1, int(req.containers or 1))

    # Assess live Weather Risk from WeatherAgent
    w_res = weather_agent.assess_weather(r_id)
    if w_res.get("status") == "success":
        payload["weather_risk"] = w_res.get("risk_level", "MEDIUM")

    # Validate Incoterm (required) and optional HS Code (never fabricated)
    clean_incoterm = str(req.incoterm or "").strip().upper()
    if clean_incoterm not in ("CIF", "FOB", "EXW", "DDP"):
        raise HTTPException(status_code=400, detail="Incoterm is required and must be CIF, FOB, EXW, or DDP.")
    payload["incoterm"] = clean_incoterm

    clean_hs = str(req.hs_code or "").strip()
    if clean_hs:
        hs_digits = re.sub(r"[^0-9]", "", clean_hs)
        if not re.match(r"^[0-9.\-\s]+$", clean_hs) or not (4 <= len(hs_digits) <= 10) or hs_digits == "0" * len(hs_digits):
            raise HTTPException(status_code=400, detail="If provided, HS Code must contain 4 to 10 digits (e.g. 8542.31).")
    payload["hs_code"] = clean_hs

    # Assess shipper customs verification via CustomsAgent (no auto-approval)
    try:
        doc_flags = _json.loads(req.customs_docs_json or "{}")
    except Exception:
        doc_flags = {}
    if not isinstance(doc_flags, dict) or not doc_flags:
        doc_flags = {
            "commercial_invoice": "Pending",
            "packing_list": "Pending",
            "certificate_of_origin": "Pending",
            "bill_of_lading": "Pending",
        }
    c_res = customs_agent.assess_shipment(
        route_id=r_id,
        origin=req.origin,
        destination=req.destination,
        cargo_type=req.cargo_type,
        cargo_desc=req.cargo_desc,
        cargo_weight_kg=req.cargo_weight_kg,
        containers=cont,
        hs_code=clean_hs,
        invoice_number=req.invoice_number or "",
        incoterm=clean_incoterm,
        doc_flags=doc_flags,
        require_booking_fields=True,
    )
    payload["customs_status"] = c_res.get("customs_status", "NEEDS REVIEW") if c_res.get("status") == "success" else "NEEDS REVIEW"
    payload["document_verification_status"] = "PENDING_UPLOAD"

    # Snapshot baseline operating cost & profit economics
    routes_df = route_agent.routes
    r_match = routes_df[routes_df["route_id"].astype(str).str.strip().str.upper() == r_id]
    if not r_match.empty:
        base_f = float(r_match.iloc[0].get("base_freight_usd") or 0.0)
        p_res = quotation_service.pricing_agent.calculate_cost(route_id=r_id, base_freight=base_f)
        if p_res.get("status") == "success":
            total_op_cost = round(float(p_res["demand_adjusted_cost_usd"]) * cont, 2)
            billed_total = float(req.freight_usd or 0.0)
            if billed_total > 0:
                payload["operating_cost_usd"] = total_op_cost
                payload["profit_usd"] = round(billed_total - total_op_cost, 2)
                payload["margin_percent"] = round(((billed_total - total_op_cost) / billed_total) * 100.0, 2)

    booking = create_booking(payload, user["id"], user["email"])
    if not booking:
        raise HTTPException(status_code=500, detail="Failed to save shipment booking in database.")

    return {
        "status": "success",
        "message": "Shipment booked successfully.",
        "booking": booking,
        "customs_assessment": c_res,
    }


@app.post("/shipments/{booking_id}/revision-response")
def shipper_revision_response(
    booking_id: str,
    req: CustomerRevisionResponseRequest,
    user: dict = Depends(get_current_user)
):
    """Shipper endpoint: Accept or decline an admin-proposed route & price revision."""
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")
    if user.get("role") != "admin" and booking["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access forbidden: You cannot update another user's booking.")
    if (booking.get("booking_status") or "").strip() != "Revision Proposed":
        raise HTTPException(status_code=400, detail="This booking does not have an active revision proposal pending.")

    dec = (req.decision or "").strip().lower()
    if dec not in ("accept", "decline"):
        raise HTTPException(status_code=400, detail="Decision must be 'accept' or 'decline'.")

    customer_name = user.get("full_name") or booking.get("shipper_name") or "Shipper"
    updated = respond_to_booking_revision(
        booking_id=booking_id,
        decision=dec,
        customer_name=customer_name,
        remarks=req.remarks or "",
    )
    if not updated:
        raise HTTPException(status_code=500, detail="Failed to record revision response.")

    return {
        "status": "success",
        "message": (
            f"Revised quotation for {booking_id} accepted and forwarded for final approval."
            if dec == "accept"
            else f"Revised quotation for {booking_id} declined and booking cancelled."
        ),
        "booking": updated,
    }


@app.get("/shipments/my-bookings")
def my_shipments(user: dict = Depends(get_current_user)):
    """Retrieve all shipment bookings belonging to the authenticated user."""
    bookings = get_user_bookings(user["id"])
    return {"bookings": bookings, "total": len(bookings)}


@app.get("/shipments/{booking_id}")
def get_shipment_details(booking_id: str, user: dict = Depends(get_current_user)):
    """
    Retrieve shipment details and complete tracking timeline.
    Security: Users can only view their own bookings; admins can view any booking.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    if user.get("role") != "admin" and booking["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access forbidden: You cannot view another user's booking.")

    timeline = get_tracking_history(booking_id)
    stages = get_stages_for_booking(booking)
    milestones = build_structured_milestones(booking, timeline)

    return {
        "booking": booking,
        "timeline": timeline,
        "stages": stages,
        "milestones": milestones
    }


@app.delete("/shipments/{booking_id}")
@app.post("/shipments/{booking_id}/cancel")
def delete_user_shipment(
    booking_id: str,
    payload: Optional[dict] = None,
    user: dict = Depends(get_current_user)
):
    """User endpoint: Cancel own shipment booking with a mandatory cancellation reason."""
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")
    if user.get("role") != "admin" and booking["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access forbidden: You cannot cancel another user's booking.")

    if booking.get("booking_status") == "Cancelled":
        raise HTTPException(status_code=400, detail="Shipment has already been cancelled.")
    if booking.get("booking_status") == "Rejected":
        raise HTTPException(status_code=400, detail="Rejected shipment bookings cannot be cancelled.")
    if (
        booking.get("current_status") in ["In Transit", "Delivered", "Shipment Released & Delivered"]
        or booking.get("dispatch_status") in ["Delivered", "Shipment Released & Delivered"]
    ):
        raise HTTPException(status_code=400, detail="Cannot cancel consignment once ocean transit or delivery has commenced.")

    reason = (payload or {}).get("reason", "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="Cancellation reason is required.")

    canceller = user.get("full_name") or "Shipper"
    cancelled = cancel_booking(
        booking_id,
        cancelled_by=canceller,
        reason=reason,
        is_admin=(user.get("role") == "admin")
    )
    if not cancelled:
        raise HTTPException(status_code=500, detail="Failed to cancel shipment booking.")
    return {
        "status": "success",
        "message": f"Consignment '{booking_id}' has been cancelled successfully.",
        "booking_id": booking_id,
        "booking": cancelled
    }



# ==============================================================================
# ADMINISTRATOR DASHBOARD & DATASET MANAGEMENT
# ==============================================================================

@app.get("/admin/stats")
def admin_stats(admin: dict = Depends(require_admin)):
    """Platform statistics and health monitoring for administrators."""
    stats = get_platform_stats(total_routes_count=len(route_agent.routes))
    stats["active_ports"] = len(get_all_ports())
    return stats


@app.get("/admin/analytics")
def admin_analytics(range: str = "7d", admin: dict = Depends(require_admin)):
    """Executive commercial & operational analytics (revenue, profit, 7d/30d/all trends, top lanes, cargo mix)."""
    pricing_df = quotation_service.pricing_agent.pricing
    route_margin_map = {}
    if pricing_df is not None and not pricing_df.empty and "route_id" in pricing_df.columns:
        for _, p_row in pricing_df.iterrows():
            rid = str(p_row["route_id"]).strip()
            try:
                route_margin_map[rid] = float(p_row.get("target_margin_percent", 12.0))
            except (TypeError, ValueError):
                route_margin_map[rid] = 12.0
    return get_admin_analytics(route_margin_map=route_margin_map, range_key=range)


@app.get("/admin/users")
def admin_users(admin: dict = Depends(require_admin)):
    """List all registered users."""
    users = list_all_users()
    return {"users": users, "total": len(users)}


@app.get("/admin/users/{user_id}/details")
def admin_user_full_details(user_id: int, admin: dict = Depends(require_admin)):
    """Admin endpoint: Return personal details, quotation history, bookings/tracking timeline, and inquiries for a user."""
    detail = get_admin_user_full_details(user_id)
    if not detail:
        raise HTTPException(status_code=404, detail="User account not found.")
    return detail


@app.post("/admin/users")
def admin_add_user(req: AdminUserCreateRequest, admin: dict = Depends(require_admin)):
    """Admin endpoint to create a new user or administrator."""
    clean_email = req.email.strip().lower()
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Please provide a valid email address.")
    if len(req.password) < 6:
        raise HTTPException(status_code=400, detail="Password must contain at least 6 characters.")
    
    existing = get_user_by_email(clean_email)
    if existing:
        raise HTTPException(status_code=400, detail=f"User with email '{clean_email}' already exists.")
    
    role = req.role.strip().lower()
    if role not in ["user", "admin"]:
        role = "user"

    pwd_hash, salt = hash_password(req.password)
    new_user = admin_create_user(
        email=clean_email,
        password_hash=pwd_hash,
        salt=salt,
        full_name=req.full_name.strip(),
        role=role,
        company=req.company or "",
        status=req.status or "Active"
    )
    return {
        "status": "success",
        "message": f"Account for {new_user['full_name']} created successfully.",
        "user": {
            "id": new_user["id"],
            "email": new_user["email"],
            "full_name": new_user["full_name"],
            "role": new_user["role"],
            "company": new_user["company"],
            "status": new_user.get("status", "Active")
        }
    }


@app.put("/admin/users/{user_id}")
def admin_modify_user(user_id: int, req: AdminUserUpdateRequest, admin: dict = Depends(require_admin)):
    """Admin endpoint to update user details."""
    target = get_user_by_id(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User account not found.")
    
    clean_email = req.email.strip().lower()
    if clean_email != target["email"].lower():
        existing = get_user_by_email(clean_email)
        if existing and existing["id"] != user_id:
            raise HTTPException(status_code=400, detail=f"Email '{clean_email}' is already in use.")

    role = req.role.strip().lower()
    if role not in ["user", "admin"]:
        role = target["role"]

    updated = admin_update_user(
        user_id=user_id,
        full_name=req.full_name.strip(),
        email=clean_email,
        role=role,
        company=req.company or "",
        status=req.status or "Active",
        phone=req.phone,
        address=req.address,
        country=req.country,
    )
    return {
        "status": "success",
        "message": "User updated successfully.",
        "user": {
            "id": updated["id"],
            "email": updated["email"],
            "full_name": updated["full_name"],
            "role": updated["role"],
            "company": updated["company"],
            "phone": updated.get("phone", ""),
            "address": updated.get("address", ""),
            "country": updated.get("country", ""),
            "status": updated.get("status", "Active"),
            "created_at": updated.get("created_at"),
            "last_login": updated.get("last_login"),
        }
    }


@app.put("/admin/users/{user_id}/status")
def admin_toggle_user_status(user_id: int, admin: dict = Depends(require_admin)):
    """Admin endpoint to toggle user between Active and Deactivated."""
    if admin["id"] == user_id:
        raise HTTPException(status_code=400, detail="Cannot deactivate your own administrator account.")
    
    target = get_user_by_id(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User account not found.")
    if target.get("role") == "admin":
        raise HTTPException(status_code=400, detail="Cannot deactivate an administrator account.")

    updated = toggle_user_status(user_id)
    if not updated:
        raise HTTPException(status_code=404, detail="User account not found.")
    return {
        "status": "success",
        "message": f"User status changed to {updated['status']}.",
        "user": {
            "id": updated["id"],
            "email": updated["email"],
            "full_name": updated["full_name"],
            "status": updated.get("status", "Active")
        }
    }


@app.delete("/admin/users/{user_id}")
def admin_remove_user(user_id: int, admin: dict = Depends(require_admin)):
    """Admin endpoint to delete a user account."""
    if admin["id"] == user_id:
        raise HTTPException(status_code=400, detail="Cannot delete your own administrator account.")
    
    target = get_user_by_id(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User account not found.")
    if target.get("role") == "admin":
        raise HTTPException(status_code=400, detail="Cannot delete an administrator account.")

    deleted = delete_user(user_id)
    if not deleted:
        raise HTTPException(status_code=500, detail="Failed to delete user account.")
    return {
        "status": "success",
        "message": f"User {target['email']} has been deleted."
    }


@app.get("/admin/activity")
def admin_activity(admin: dict = Depends(require_admin)):
    """Recent search and platform activity stream."""
    searches = get_recent_searches(limit=30)
    return {"activity": searches}


@app.get("/admin/routes")
def admin_list_routes(
    page: int = 1,
    limit: int = 20,
    search: Optional[str] = None,
    route_type: Optional[str] = None,
    admin: dict = Depends(require_admin)
):
    """
    Search and paginated listing of routes in routes.csv.
    """
    df = route_agent.routes.copy()

    if search:
        s = search.strip().lower()
        df = df[
            df["origin"].str.lower().str.contains(s)
            | df["destination"].str.lower().str.contains(s)
            | df["route_id"].str.lower().str.contains(s)
        ]

    if route_type and route_type != "All":
        df = df[df["route_type"].str.lower() == route_type.strip().lower()]

    total_records = len(df)
    total_pages = max(1, math.ceil(total_records / limit))
    start_idx = (page - 1) * limit
    end_idx = start_idx + limit

    sliced = df.iloc[start_idx:end_idx].to_dict(orient="records")

    return {
        "page": page,
        "limit": limit,
        "total_records": total_records,
        "total_pages": total_pages,
        "routes": sliced
    }


@app.post("/admin/routes")
def admin_add_route(req: RouteRecordCreate, admin: dict = Depends(require_admin)):
    """Add a new route record to routes.csv and reload Route Agent."""
    df = route_agent.routes.copy()

    route_id = req.route_id or f"R{len(df) + 1:03d}"
    if route_id in df["route_id"].values:
        raise HTTPException(status_code=400, detail=f"Route ID {route_id} already exists.")

    new_row = {
        "route_id": route_id,
        "origin": req.origin.strip(),
        "destination": req.destination.strip(),
        "distance_nm": int(req.distance_nm),
        "transit_days": int(req.transit_days),
        "transshipments": int(req.transshipments),
        "route_type": req.route_type.strip(),
        "base_freight_usd": float(req.base_freight_usd)
    }

    df_new = pd.concat([df, pd.DataFrame([new_row])], ignore_index=True)
    df_new.to_csv(route_agent.dataset_path, sep="\t", index=False)
    route_agent.reload_routes()

    return {
        "status": "success",
        "message": f"Route {route_id} added successfully.",
        "route": new_row
    }


@app.put("/admin/routes/{route_id}")
def admin_update_route(route_id: str, req: RouteRecordUpdate, admin: dict = Depends(require_admin)):
    """Update an existing route in routes.csv."""
    df = route_agent.routes.copy()
    mask = df["route_id"].astype(str).str.lower() == route_id.strip().lower()

    if not mask.any():
        raise HTTPException(status_code=404, detail=f"Route {route_id} not found.")

    idx = df[mask].index[0]
    if req.origin is not None and req.origin.strip():
        df.at[idx, "origin"] = req.origin.strip()
    if req.destination is not None and req.destination.strip():
        df.at[idx, "destination"] = req.destination.strip()
    if req.distance_nm is not None:
        df.at[idx, "distance_nm"] = int(req.distance_nm)
    if req.transit_days is not None:
        df.at[idx, "transit_days"] = int(req.transit_days)
    if req.transshipments is not None:
        df.at[idx, "transshipments"] = int(req.transshipments)
    if req.route_type is not None:
        df.at[idx, "route_type"] = req.route_type.strip()
    if req.base_freight_usd is not None:
        df.at[idx, "base_freight_usd"] = float(req.base_freight_usd)

    df.to_csv(route_agent.dataset_path, sep="\t", index=False)
    route_agent.reload_routes()

    updated = df.iloc[idx].to_dict()
    return {
        "status": "success",
        "message": f"Route {route_id} updated successfully.",
        "route": updated
    }


@app.delete("/admin/routes/{route_id}")
def admin_delete_route(route_id: str, admin: dict = Depends(require_admin)):
    """Delete a route from routes.csv after administrator confirmation."""
    df = route_agent.routes.copy()
    mask = df["route_id"].astype(str).str.lower() == route_id.strip().lower()

    if not mask.any():
        raise HTTPException(status_code=404, detail=f"Route {route_id} not found.")

    df_new = df[~mask]
    df_new.to_csv(route_agent.dataset_path, sep="\t", index=False)
    route_agent.reload_routes()

    return {
        "status": "success",
        "message": f"Route {route_id} deleted successfully.",
        "remaining_routes": len(df_new)
    }


# ==============================================================================
# ADMINISTRATOR PRICING MANAGEMENT ENDPOINTS (pricing.csv)
# ==============================================================================

@app.get("/admin/pricing")
def admin_list_pricing(
    page: int = 1,
    limit: int = 20,
    search: Optional[str] = None,
    admin: dict = Depends(require_admin)
):
    """
    Search and paginated listing of pricing records in pricing.csv.
    """
    df = quotation_service.pricing_agent.pricing.copy()

    if search:
        s = search.strip().lower()
        df = df[df["route_id"].astype(str).str.lower().str.contains(s)]

    total_records = len(df)
    total_pages = max(1, math.ceil(total_records / limit))
    start_idx = (page - 1) * limit
    end_idx = start_idx + limit

    sliced = df.iloc[start_idx:end_idx].to_dict(orient="records")

    return {
        "page": page,
        "limit": limit,
        "total_records": total_records,
        "total_pages": total_pages,
        "pricing": sliced
    }


@app.post("/admin/pricing")
def admin_add_pricing(req: PricingRecordCreate, admin: dict = Depends(require_admin)):
    """Add a new pricing record to pricing.csv and reload Pricing Agent."""
    df = quotation_service.pricing_agent.pricing.copy()

    route_id = req.route_id.strip().upper()

    # Validate that the route exists in routes.csv
    valid_routes = route_agent.routes["route_id"].astype(str).str.strip().str.upper().values
    if route_id not in valid_routes:
        raise HTTPException(
            status_code=400,
            detail=f"Route ID '{route_id}' does not exist in routes.csv. Pricing can only be configured for existing shipping routes."
        )

    if route_id.lower() in df["route_id"].astype(str).str.lower().values:
        raise HTTPException(status_code=400, detail=f"Pricing record for Route ID '{route_id}' already exists.")

    new_row = {
        "route_id": route_id,
        "fuel_surcharge_usd": float(req.fuel_surcharge_usd),
        "port_charge_usd": float(req.port_charge_usd),
        "risk_surcharge_usd": float(req.risk_surcharge_usd),
        "demand_factor": float(req.demand_factor),
        "target_margin_percent": float(req.target_margin_percent)
    }

    df_new = pd.concat([df, pd.DataFrame([new_row])], ignore_index=True)
    df_new.to_csv(quotation_service.pricing_agent.dataset_path, index=False)
    quotation_service.pricing_agent.reload_pricing()

    return {
        "status": "success",
        "message": f"Pricing record for Route {route_id} added successfully.",
        "pricing": new_row
    }


@app.put("/admin/pricing/{route_id}")
def admin_update_pricing(route_id: str, req: PricingRecordUpdate, admin: dict = Depends(require_admin)):
    """Update an existing pricing record in pricing.csv."""
    df = quotation_service.pricing_agent.pricing.copy()
    mask = df["route_id"].astype(str).str.lower() == route_id.strip().lower()

    if not mask.any():
        raise HTTPException(status_code=404, detail=f"Pricing record for Route {route_id} not found.")

    idx = df[mask].index[0]
    if req.fuel_surcharge_usd is not None:
        df.at[idx, "fuel_surcharge_usd"] = float(req.fuel_surcharge_usd)
    if req.port_charge_usd is not None:
        df.at[idx, "port_charge_usd"] = float(req.port_charge_usd)
    if req.risk_surcharge_usd is not None:
        df.at[idx, "risk_surcharge_usd"] = float(req.risk_surcharge_usd)
    if req.demand_factor is not None:
        df.at[idx, "demand_factor"] = float(req.demand_factor)
    if req.target_margin_percent is not None:
        df.at[idx, "target_margin_percent"] = float(req.target_margin_percent)

    df.to_csv(quotation_service.pricing_agent.dataset_path, index=False)
    quotation_service.pricing_agent.reload_pricing()

    updated = df.iloc[idx].to_dict()
    return {
        "status": "success",
        "message": f"Pricing record for Route {route_id} updated successfully.",
        "pricing": updated
    }


@app.delete("/admin/pricing/{route_id}")
def admin_delete_pricing(route_id: str, admin: dict = Depends(require_admin)):
    """Delete a pricing record from pricing.csv."""
    df = quotation_service.pricing_agent.pricing.copy()
    mask = df["route_id"].astype(str).str.lower() == route_id.strip().lower()

    if not mask.any():
        raise HTTPException(status_code=404, detail=f"Pricing record for Route {route_id} not found.")

    df_new = df[~mask]
    df_new.to_csv(quotation_service.pricing_agent.dataset_path, index=False)
    quotation_service.pricing_agent.reload_pricing()

    return {
        "status": "success",
        "message": f"Pricing record for Route {route_id} deleted successfully.",
        "remaining_records": len(df_new)
    }


# ==============================================================================
# ADMINISTRATOR WEATHER & CUSTOMS DATASET MANAGEMENT (weather.csv & customs.csv)
# ==============================================================================

@app.get("/admin/weather")
def admin_list_weather(
    page: int = 1,
    limit: int = 15,
    search: Optional[str] = None,
    risk_level: Optional[str] = None,
    admin: dict = Depends(require_admin)
):
    """Search and paginated listing of weather records in weather.csv."""
    df = weather_agent.weather.copy()
    if df.empty:
        return {"page": page, "limit": limit, "total_records": 0, "total_pages": 1, "weather": []}

    records = []
    for _, row in df.iterrows():
        rec = row.to_dict()
        risk_info = weather_agent.calculate_risk(rec)
        rec["risk_level"] = risk_info["risk_level"]
        rec["risk_points"] = risk_info["risk_points"]
        rec["recommendation"] = risk_info["recommendation"]
        records.append(rec)

    if search:
        s = search.strip().lower()
        records = [
            r for r in records
            if s in str(r.get("route_id", "")).lower()
            or s in str(r.get("weather_id", "")).lower()
            or s in str(r.get("region", "")).lower()
            or s in str(r.get("weather_condition", "")).lower()
        ]

    if risk_level and risk_level != "All":
        rl = risk_level.strip().upper()
        records = [r for r in records if str(r.get("risk_level", "")).upper() == rl]

    total_records = len(records)
    total_pages = max(1, math.ceil(total_records / limit))
    start_idx = (page - 1) * limit
    end_idx = start_idx + limit

    return {
        "page": page,
        "limit": limit,
        "total_records": total_records,
        "total_pages": total_pages,
        "weather": records[start_idx:end_idx]
    }


@app.post("/admin/weather")
def admin_add_weather(req: WeatherRecordCreate, admin: dict = Depends(require_admin)):
    """Add a new weather record to weather.csv and reload Weather Agent."""
    df = weather_agent.weather.copy()
    route_id = req.route_id.strip().upper()

    valid_routes = route_agent.routes["route_id"].astype(str).str.strip().str.upper().values
    if route_id not in valid_routes:
        raise HTTPException(
            status_code=400,
            detail=f"Route ID '{route_id}' does not exist in routes.csv."
        )

    if not df.empty and route_id.lower() in df["route_id"].astype(str).str.lower().values:
        raise HTTPException(status_code=400, detail=f"Weather record for Route ID '{route_id}' already exists.")

    weather_id = (req.weather_id or "").strip().upper() or f"W{len(df) + 1:03d}"
    new_row = {
        "weather_id": weather_id,
        "route_id": route_id,
        "region": req.region.strip(),
        "wind_speed_knots": float(req.wind_speed_knots),
        "wave_height_m": float(req.wave_height_m),
        "visibility_km": float(req.visibility_km),
        "storm_probability": float(req.storm_probability),
        "weather_condition": req.weather_condition.strip()
    }

    df_new = pd.concat([df, pd.DataFrame([new_row])], ignore_index=True)
    df_new.to_csv(weather_agent.dataset_path, index=False)
    weather_agent.reload_weather()

    return {
        "status": "success",
        "message": f"Weather record for Route {route_id} added successfully.",
        "weather": new_row
    }


@app.put("/admin/weather/{route_id}")
def admin_update_weather(route_id: str, req: WeatherRecordUpdate, admin: dict = Depends(require_admin)):
    """Update an existing weather record in weather.csv."""
    df = weather_agent.weather.copy()
    mask = df["route_id"].astype(str).str.lower() == route_id.strip().lower()
    if not mask.any():
        raise HTTPException(status_code=404, detail=f"Weather record for Route {route_id} not found.")

    idx = df[mask].index[0]
    if req.weather_id is not None and req.weather_id.strip():
        df.at[idx, "weather_id"] = req.weather_id.strip().upper()
    if req.region is not None and req.region.strip():
        df.at[idx, "region"] = req.region.strip()
    if req.wind_speed_knots is not None:
        df.at[idx, "wind_speed_knots"] = float(req.wind_speed_knots)
    if req.wave_height_m is not None:
        df.at[idx, "wave_height_m"] = float(req.wave_height_m)
    if req.visibility_km is not None:
        df.at[idx, "visibility_km"] = float(req.visibility_km)
    if req.storm_probability is not None:
        df.at[idx, "storm_probability"] = float(req.storm_probability)
    if req.weather_condition is not None and req.weather_condition.strip():
        df.at[idx, "weather_condition"] = req.weather_condition.strip()

    df.to_csv(weather_agent.dataset_path, index=False)
    weather_agent.reload_weather()

    return {
        "status": "success",
        "message": f"Weather record for Route {route_id} updated successfully.",
        "weather": df.iloc[idx].to_dict()
    }


@app.delete("/admin/weather/{route_id}")
def admin_delete_weather(route_id: str, admin: dict = Depends(require_admin)):
    """Delete a weather record from weather.csv."""
    df = weather_agent.weather.copy()
    mask = df["route_id"].astype(str).str.lower() == route_id.strip().lower()
    if not mask.any():
        raise HTTPException(status_code=404, detail=f"Weather record for Route {route_id} not found.")

    df_new = df[~mask]
    df_new.to_csv(weather_agent.dataset_path, index=False)
    weather_agent.reload_weather()

    return {
        "status": "success",
        "message": f"Weather record for Route {route_id} deleted successfully.",
        "remaining_records": len(df_new)
    }


@app.get("/admin/customs")
def admin_list_customs(
    page: int = 1,
    limit: int = 15,
    search: Optional[str] = None,
    customs_status: Optional[str] = None,
    admin: dict = Depends(require_admin)
):
    """Search and paginated listing of customs compliance records in customs.csv."""
    df = customs_agent.customs.copy()
    if df.empty:
        return {"page": page, "limit": limit, "total_records": 0, "total_pages": 1, "customs": []}

    records = []
    for _, row in df.iterrows():
        rec = row.to_dict()
        rec["hs_code"] = str(rec.get("hs_code", ""))
        assessed = customs_agent.assess_customs(str(rec.get("route_id", "")))
        rec["computed_status"] = assessed.get("customs_status", str(rec.get("customs_status", "VALID")))
        rec["missing_documents"] = assessed.get("missing_documents", [])
        records.append(rec)

    if search:
        s = search.strip().lower()
        records = [
            r for r in records
            if s in str(r.get("route_id", "")).lower()
            or s in str(r.get("cargo_type", "")).lower()
            or s in str(r.get("country_of_origin", "")).lower()
            or s in str(r.get("destination_country", "")).lower()
            or s in str(r.get("hs_code", "")).lower()
        ]

    if customs_status and customs_status != "All":
        cs = customs_status.strip().upper()
        records = [r for r in records if str(r.get("computed_status", "")).upper() == cs]

    total_records = len(records)
    total_pages = max(1, math.ceil(total_records / limit))
    start_idx = (page - 1) * limit
    end_idx = start_idx + limit

    return {
        "page": page,
        "limit": limit,
        "total_records": total_records,
        "total_pages": total_pages,
        "customs": records[start_idx:end_idx]
    }


@app.post("/admin/customs")
def admin_add_customs(req: CustomsRecordCreate, admin: dict = Depends(require_admin)):
    """Add a new customs compliance record to customs.csv and reload Customs Agent."""
    df = customs_agent.customs.copy()
    route_id = req.route_id.strip().upper()

    valid_routes = route_agent.routes["route_id"].astype(str).str.strip().str.upper().values
    if route_id not in valid_routes:
        raise HTTPException(
            status_code=400,
            detail=f"Route ID '{route_id}' does not exist in routes.csv."
        )

    if not df.empty and route_id.lower() in df["route_id"].astype(str).str.lower().values:
        raise HTTPException(status_code=400, detail=f"Customs record for Route ID '{route_id}' already exists.")

    new_row = {
        "route_id": route_id,
        "cargo_type": req.cargo_type.strip(),
        "country_of_origin": req.country_of_origin.strip(),
        "destination_country": req.destination_country.strip(),
        "hs_code": req.hs_code.strip(),
        "commercial_invoice": req.commercial_invoice.strip(),
        "packing_list": req.packing_list.strip(),
        "certificate_of_origin": req.certificate_of_origin.strip(),
        "bill_of_lading": req.bill_of_lading.strip(),
        "customs_status": req.customs_status.strip().upper(),
        "restricted_goods": req.restricted_goods.strip(),
        "data_note": (req.data_note or "Verified commercial compliance record").strip()
    }

    df_new = pd.concat([df, pd.DataFrame([new_row])], ignore_index=True)
    df_new.to_csv(customs_agent.dataset_path, index=False)
    customs_agent.reload_customs()

    return {
        "status": "success",
        "message": f"Customs record for Route {route_id} added successfully.",
        "customs": new_row
    }


@app.put("/admin/customs/{route_id}")
def admin_update_customs(route_id: str, req: CustomsRecordUpdate, admin: dict = Depends(require_admin)):
    """Update an existing customs record in customs.csv."""
    df = customs_agent.customs.copy()
    mask = df["route_id"].astype(str).str.lower() == route_id.strip().lower()
    if not mask.any():
        raise HTTPException(status_code=404, detail=f"Customs record for Route {route_id} not found.")

    idx = df[mask].index[0]
    for field in [
        "cargo_type",
        "country_of_origin",
        "destination_country",
        "hs_code",
        "commercial_invoice",
        "packing_list",
        "certificate_of_origin",
        "bill_of_lading",
        "restricted_goods",
        "data_note",
    ]:
        val = getattr(req, field, None)
        if val is not None and str(val).strip():
            df.at[idx, field] = str(val).strip()

    if req.customs_status is not None and req.customs_status.strip():
        df.at[idx, "customs_status"] = req.customs_status.strip().upper()

    df.to_csv(customs_agent.dataset_path, index=False)
    customs_agent.reload_customs()

    updated = df.iloc[idx].to_dict()
    updated["hs_code"] = str(updated.get("hs_code", ""))
    return {
        "status": "success",
        "message": f"Customs record for Route {route_id} updated successfully.",
        "customs": updated
    }


@app.delete("/admin/customs/{route_id}")
def admin_delete_customs(route_id: str, admin: dict = Depends(require_admin)):
    """Delete a customs record from customs.csv."""
    df = customs_agent.customs.copy()
    mask = df["route_id"].astype(str).str.lower() == route_id.strip().lower()
    if not mask.any():
        raise HTTPException(status_code=404, detail=f"Customs record for Route {route_id} not found.")

    df_new = df[~mask]
    df_new.to_csv(customs_agent.dataset_path, index=False)
    customs_agent.reload_customs()

    return {
        "status": "success",
        "message": f"Customs record for Route {route_id} deleted successfully.",
        "remaining_records": len(df_new)
    }


# ==============================================================================
# ADMINISTRATOR SHIPMENT MANAGEMENT ENDPOINTS
# ==============================================================================

@app.get("/admin/shipments")
def admin_list_shipments(
    search: Optional[str] = None,
    status: Optional[str] = None,
    booking_status: Optional[str] = None,
    dispatch_status: Optional[str] = None,
    admin: dict = Depends(require_admin)
):
    """
    Administrator endpoint: View all bookings across the platform.
    Supports search by Booking ID, shipper name, or port, and dedicated filtering by booking_status and dispatch_status.
    """
    bookings = get_all_bookings(
        search=search,
        booking_status=booking_status,
        dispatch_status=dispatch_status,
        status_filter=status
    )
    return {
        "bookings": bookings,
        "total": len(bookings)
    }


@app.get("/admin/shipments/pending")
def admin_pending_shipments(admin: dict = Depends(require_admin)):
    """
    Administrator endpoint: View pending shipment requests queue for Operational Dashboard.
    """
    pending = get_pending_bookings()
    return {
        "pending_shipments": pending,
        "total": len(pending)
    }


@app.get("/admin/shipments/{booking_id}/breakdown")
def admin_shipment_breakdown(booking_id: str, admin: dict = Depends(require_admin)):
    """
    Administrator endpoint: Retrieve full commercial pricing, margin economics,
    weather risk, and customs compliance breakdown for a shipment booking.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    route_id = str(booking.get("route_id") or "").strip().upper()
    containers = max(1, int(booking.get("containers") or 1))

    # Lookup route parameters from routes.csv
    route_df = route_agent.routes
    matched_route = route_df[route_df["route_id"].astype(str).str.strip().str.upper() == route_id]
    route_info = matched_route.iloc[0].to_dict() if not matched_route.empty else None

    pricing_obj = None
    margin_obj = None
    quotation_obj = {
        "price_per_container_usd": round(float(booking.get("freight_usd") or 0.0) / containers, 2),
        "total_quotation_usd": round(float(booking.get("freight_usd") or 0.0), 2),
        "currency": "USD"
    }

    if route_info:
        base_freight = float(route_info.get("base_freight_usd") or 0.0)
        p_res = quotation_service.pricing_agent.calculate_cost(route_id=route_id, base_freight=base_freight)
        if p_res.get("status") == "success":
            cost_per_cont = p_res["demand_adjusted_cost_usd"]
            target_margin = p_res["target_margin_percent"]
            m_res = quotation_service.margin_agent.calculate_margin(
                cost_per_container=cost_per_cont,
                target_margin_percent=target_margin
            )
            if m_res.get("status") == "success":
                demand_adj = round(cost_per_cont - p_res["operating_cost_usd"], 2)
                margin_amt = m_res["profit_per_container_usd"]
                pricing_obj = {
                    "route_id": route_id,
                    "base_freight_usd": base_freight,
                    "fuel_surcharge_usd": p_res["fuel_surcharge_usd"],
                    "port_charge_usd": p_res["port_charge_usd"],
                    "risk_surcharge_usd": p_res["risk_surcharge_usd"],
                    "operating_cost_usd": p_res["operating_cost_usd"],
                    "demand_factor": p_res["demand_factor"],
                    "demand_adjustment_usd": demand_adj,
                    "margin_amount_usd": margin_amt,
                    "commercial_service_charge_usd": round(demand_adj + margin_amt, 2),
                    "demand_adjusted_cost_usd": cost_per_cont,
                    "total_operating_cost_usd": round(p_res["operating_cost_usd"] * containers, 2),
                    "total_demand_adjusted_cost_usd": round(cost_per_cont * containers, 2),
                }
                margin_obj = {
                    "target_margin_percent": m_res["target_margin_percent"],
                    "selling_price_per_container_usd": m_res["selling_price_per_container_usd"],
                    "profit_per_container_usd": margin_amt,
                    "actual_margin_percent": m_res["actual_margin_percent"],
                    "total_selling_price_usd": round(m_res["selling_price_per_container_usd"] * containers, 2),
                    "total_profit_usd": round(margin_amt * containers, 2),
                }
                quotation_obj = {
                    "price_per_container_usd": m_res["selling_price_per_container_usd"],
                    "total_quotation_usd": round(m_res["selling_price_per_container_usd"] * containers, 2),
                    "currency": "USD"
                }

    weather_info = weather_agent.assess_weather(route_id)

    import json as _json
    try:
        saved_docs = _json.loads(booking.get("customs_docs_json") or "{}")
    except Exception:
        saved_docs = None

    if bool(booking.get("uses_pdf_verification")):
        customs_info = customs_agent.assess_shipment(
            route_id=route_id,
            origin=booking.get("origin") or "",
            destination=booking.get("destination") or "",
            cargo_type=booking.get("cargo_type") or "",
            cargo_desc=booking.get("cargo_desc") or "",
            cargo_weight_kg=booking.get("cargo_weight_kg"),
            containers=containers,
            hs_code=booking.get("hs_code") or "",
            invoice_number=booking.get("invoice_number") or "",
            incoterm=booking.get("incoterm") or "CIF",
            doc_flags=saved_docs if isinstance(saved_docs, dict) else None,
            shipment_reference=booking.get("booking_id") or booking_id,
            require_booking_fields=True,
        )
    else:
        customs_info = None

    # Apply administrator-adjusted price/profit if modified on booking
    billed_total = float(booking.get("freight_usd") or 0.0)
    if margin_obj and billed_total > 0:
        eff_total_cost = (
            float(booking["operating_cost_usd"])
            if booking.get("operating_cost_usd") is not None
            else float(pricing_obj.get("total_demand_adjusted_cost_usd") or 0.0)
        )
        eff_profit = (
            float(booking["profit_usd"])
            if booking.get("profit_usd") is not None
            else round(billed_total - eff_total_cost, 2)
        )
        eff_margin_pct = (
            float(booking["margin_percent"])
            if booking.get("margin_percent") is not None
            else (round((eff_profit / billed_total) * 100.0, 2) if billed_total > 0 else margin_obj["actual_margin_percent"])
        )
        if abs(billed_total - float(quotation_obj["total_quotation_usd"])) > 0.05 or booking.get("revised_by_admin"):
            per_teu_billed = round(billed_total / containers, 2)
            per_teu_profit = round(eff_profit / containers, 2)
            quotation_obj = {
                "price_per_container_usd": per_teu_billed,
                "total_quotation_usd": round(billed_total, 2),
                "currency": "USD"
            }
            margin_obj = {
                **margin_obj,
                "target_margin_percent": eff_margin_pct,
                "actual_margin_percent": eff_margin_pct,
                "selling_price_per_container_usd": per_teu_billed,
                "profit_per_container_usd": per_teu_profit,
                "total_selling_price_usd": round(billed_total, 2),
                "total_profit_usd": round(eff_profit, 2),
            }

    return {
        "status": "success",
        "booking": booking,
        "route": route_info,
        "pricing": pricing_obj,
        "margin": margin_obj,
        "quotation": quotation_obj,
        "weather": weather_info,
        "customs": customs_info,
    }


@app.get("/admin/shipments/{booking_id}/review-options")
def admin_shipment_review_options(booking_id: str, admin: dict = Depends(require_admin)):
    """
    Administrator endpoint: Return all 3 routes available on the booking's trade lane
    along with baseline operating costs, default pricing, profit, and live Weather & Customs intelligence,
    allowing Admin to re-route High Weather Risk bookings or customize pricing/profit.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    origin = (booking.get("origin") or "").strip()
    destination = (booking.get("destination") or "").strip()
    containers = max(1, int(booking.get("containers") or 1))
    curr_rid = str(booking.get("route_id") or "").strip().upper()

    quote_res = quotation_service.generate_quotation(
        origin=origin,
        destination=destination,
        cargo_type=booking.get("cargo_type") or "Standard Dry",
        containers=containers,
    )

    options = []
    if quote_res.get("status") == "success":
        candidates = [quote_res.get("recommended_route")] + list(quote_res.get("alternative_routes") or [])
        for idx, cand in enumerate(candidates):
            if not cand:
                continue
            rid = str(cand.get("route_id") or "").strip().upper()
            w_info = weather_agent.assess_weather(rid)
            c_pricing = cand.get("pricing") or {}
            c_margin = cand.get("margin") or {}
            c_quote = cand.get("quotation") or {}
            op_cost_total = float(c_pricing.get("total_demand_adjusted_cost_usd") or c_pricing.get("total_operating_cost_usd") or 0.0)
            if op_cost_total <= 0 and c_pricing.get("operating_cost_usd"):
                op_cost_total = round(float(c_pricing["operating_cost_usd"]) * containers, 2)

            options.append({
                "rank": idx + 1,
                "is_recommended": idx == 0,
                "is_current_booking_route": rid == curr_rid,
                "route_id": rid,
                "route_type": cand.get("route_type", "Standard"),
                "transit_days": int(cand.get("transit_days") or 0),
                "distance_nm": int(cand.get("distance_nm") or 0),
                "transshipments": int(cand.get("transshipments") or 0),
                "intermediate_port": cand.get("intermediate_port", "") or "",
                "base_freight_usd": float(cand.get("base_freight_usd") or 0.0),
                "operating_cost_per_teu_usd": float(c_pricing.get("demand_adjusted_cost_usd") or c_pricing.get("operating_cost_usd") or 0.0),
                "total_operating_cost_usd": round(op_cost_total, 2),
                "default_total_quotation_usd": float(c_quote.get("total_quotation_usd") or round(float(cand.get("base_freight_usd") or 0.0) * containers, 2)),
                "default_margin_percent": float(c_margin.get("target_margin_percent") or 15.0),
                "default_profit_usd": float(c_margin.get("total_profit_usd") or 0.0),
                "pricing": c_pricing,
                "margin": c_margin,
                "quotation": c_quote,
                "weather_risk": w_info.get("risk_level", "MEDIUM") if w_info.get("status") == "success" else "UNKNOWN",
                "weather_condition": w_info.get("weather_condition", "Moderate") if w_info.get("status") == "success" else "",
                "weather_recommendation": w_info.get("recommendation", "") if w_info.get("status") == "success" else "",
                "wind_speed_knots": w_info.get("wind_speed_knots") if w_info.get("status") == "success" else None,
                "wave_height_m": w_info.get("wave_height_m") if w_info.get("status") == "success" else None,
                "storm_probability": w_info.get("storm_probability") if w_info.get("status") == "success" else None,
            })

    return {
        "status": "success",
        "booking": booking,
        "route_options": options,
    }


@app.post("/admin/shipments/{booking_id}/revise")
def admin_revise_shipment(
    booking_id: str,
    req: AdminShipmentReviseRequest,
    admin: dict = Depends(require_admin),
):
    """
    Administrator endpoint: Review a booking, optionally change the route (e.g. away from High Weather Risk),
    modify final freight price & profit margin, and either send to customer for review or approve immediately.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    if booking.get("booking_status") not in ("Pending", "Revision Proposed"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot revise booking in '{booking.get('booking_status')}' status."
        )

    containers = max(1, int(booking.get("containers") or 1))
    target_rid = (req.route_id or booking.get("route_id") or "").strip().upper()

    routes_df = route_agent.routes
    matched = routes_df[routes_df["route_id"].astype(str).str.strip().str.upper() == target_rid]
    if matched.empty:
        raise HTTPException(status_code=404, detail=f"Route ID '{target_rid}' not found in routes dataset.")

    r_row = matched.iloc[0].to_dict()
    if (
        str(r_row.get("origin", "")).strip().lower() != str(booking.get("origin", "")).strip().lower()
        or str(r_row.get("destination", "")).strip().lower() != str(booking.get("destination", "")).strip().lower()
    ):
        raise HTTPException(
            status_code=400,
            detail=f"Selected route {target_rid} corridor does not match booking trade lane ({booking.get('origin')} -> {booking.get('destination')})."
        )

    base_freight = float(r_row.get("base_freight_usd") or 0.0)
    p_res = quotation_service.pricing_agent.calculate_cost(route_id=target_rid, base_freight=base_freight)
    if p_res.get("status") == "success":
        total_op_cost = round(float(p_res["demand_adjusted_cost_usd"]) * containers, 2)
        default_margin_pct = float(p_res.get("target_margin_percent") or 15.0)
    else:
        total_op_cost = round(base_freight * containers, 2)
        default_margin_pct = 15.0

    if req.final_freight_usd is not None:
        final_freight = round(float(req.final_freight_usd), 2)
        final_profit = round(final_freight - total_op_cost, 2)
        final_margin = round((final_profit / final_freight) * 100.0, 2) if final_freight > 0 else 0.0
    elif req.target_margin_percent is not None:
        m_pct = float(req.target_margin_percent)
        m_res = quotation_service.margin_agent.calculate_margin(
            cost_per_container=(total_op_cost / containers),
            target_margin_percent=m_pct,
        )
        if m_res.get("status") == "success":
            final_freight = round(float(m_res["selling_price_per_container_usd"]) * containers, 2)
            final_profit = round(final_freight - total_op_cost, 2)
            final_margin = round((final_profit / final_freight) * 100.0, 2) if final_freight > 0 else m_pct
        else:
            final_freight = round(total_op_cost / max(0.01, (1.0 - m_pct / 100.0)), 2)
            final_profit = round(final_freight - total_op_cost, 2)
            final_margin = m_pct
    else:
        # Keep existing price unless route changed without custom price -> default route price
        if target_rid != str(booking.get("route_id") or "").strip().upper():
            m_res = quotation_service.margin_agent.calculate_margin(
                cost_per_container=(total_op_cost / containers),
                target_margin_percent=default_margin_pct,
            )
            final_freight = round(float(m_res["selling_price_per_container_usd"]) * containers, 2) if m_res.get("status") == "success" else round(float(booking.get("freight_usd") or 0.0), 2)
        else:
            final_freight = round(float(booking.get("freight_usd") or 0.0), 2)
        final_profit = round(final_freight - total_op_cost, 2)
        final_margin = round((final_profit / final_freight) * 100.0, 2) if final_freight > 0 else 0.0

    w_res = weather_agent.assess_weather(target_rid)
    new_w_risk = w_res.get("risk_level", "MEDIUM") if w_res.get("status") == "success" else (booking.get("weather_risk") or "MEDIUM")

    import json as _json
    try:
        saved_docs = _json.loads(booking.get("customs_docs_json") or "{}")
    except Exception:
        saved_docs = None
    c_res = customs_agent.assess_shipment(
        route_id=target_rid,
        origin=booking.get("origin") or "",
        destination=booking.get("destination") or "",
        cargo_type=booking.get("cargo_type") or "",
        cargo_desc=booking.get("cargo_desc") or "",
        cargo_weight_kg=booking.get("cargo_weight_kg"),
        containers=containers,
        hs_code=booking.get("hs_code") or "",
        invoice_number=booking.get("invoice_number") or "",
        incoterm=booking.get("incoterm") or "CIF",
        doc_flags=saved_docs if isinstance(saved_docs, dict) else None,
        shipment_reference=booking.get("booking_id") or booking_id,
        require_booking_fields=True,
    )
    new_c_status = c_res.get("customs_status", "VALID") if c_res.get("status") == "success" else (booking.get("customs_status") or "VALID")

    inter_port = ""
    if int(r_row.get("transshipments") or 0) > 0:
        inter_port = booking.get("intermediate_port") or "Colombo"

    new_route_payload = {
        "route_id": target_rid,
        "transit_days": int(r_row.get("transit_days") or 0),
        "distance_nm": int(r_row.get("distance_nm") or 0),
        "transshipments": int(r_row.get("transshipments") or 0),
        "intermediate_port": inter_port,
    }

    admin_name = admin.get("full_name", "Admin")
    updated = revise_booking_by_admin(
        booking_id=booking_id,
        admin_name=admin_name,
        new_route=new_route_payload,
        new_freight_usd=final_freight,
        new_operating_cost_usd=total_op_cost,
        new_profit_usd=final_profit,
        new_margin_percent=final_margin,
        new_weather_risk=new_w_risk,
        new_customs_status=new_c_status,
        remarks=req.remarks or "",
        action=req.action,
    )
    if not updated:
        raise HTTPException(status_code=500, detail="Failed to apply booking revision.")

    return {
        "status": "success",
        "message": (
            f"Booking {booking_id} revised and approved."
            if (req.action or "").strip().lower() == "approve_now"
            else f"Revised quotation for {booking_id} sent for customer review."
        ),
        "booking": updated,
    }


@app.post("/admin/shipments/{booking_id}/approve")
def admin_approve_shipment(booking_id: str, admin: dict = Depends(require_admin)):
    """
    Administrator endpoint: Approve a pending shipment booking.
    Transitions status to 'Approved' and sets dispatch status to 'Approved - Ready for Dispatch'.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    if booking.get("booking_status") not in ("Pending", "Revision Proposed"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot approve booking: current status is '{booking.get('booking_status')}'. Only 'Pending' or 'Revision Proposed' bookings can be approved."
        )

    admin_name = admin.get("full_name", "Admin")
    updated = approve_booking(booking_id, admin_name=admin_name)
    if not updated:
        raise HTTPException(status_code=500, detail="Failed to approve booking.")

    return {
        "status": "success",
        "message": f"Shipment {booking_id} has been approved successfully.",
        "booking": updated
    }


@app.post("/admin/shipments/{booking_id}/reject")
def admin_reject_shipment(
    booking_id: str,
    payload: Optional[dict] = None,
    admin: dict = Depends(require_admin)
):
    """
    Administrator endpoint: Reject a pending shipment booking with mandatory reason.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    if booking.get("booking_status") not in ("Pending", "Revision Proposed"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot reject booking: current status is '{booking.get('booking_status')}'. Only 'Pending' or 'Revision Proposed' bookings can be rejected."
        )

    reason = (payload or {}).get("reason", "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="Rejection reason is required.")

    admin_name = admin.get("full_name", "Admin")
    updated = reject_booking(booking_id, admin_name=admin_name, reason=reason)
    if not updated:
        raise HTTPException(status_code=500, detail="Failed to reject booking.")

    return {
        "status": "success",
        "message": f"Shipment {booking_id} has been rejected.",
        "booking": updated
    }


@app.post("/admin/shipments/{booking_id}/update-status")
def admin_update_shipment_status(
    booking_id: str,
    req: ShipmentStatusUpdateRequest,
    admin: dict = Depends(require_admin)
):
    """
    Administrator endpoint: Update shipment stage, record status event, and remarks.
    Only authorized administrators can update shipment progress.
    Strictly restricts updates:
    - Only Approved shipments can advance.
    - Advance only to the next valid milestone in exact sequence.
    - Prevents skipping milestones.
    - Prevents moving backwards.
    - Prevents further updates after Delivered.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    valid_stages = get_valid_dispatch_stages(booking)
    clean_status = req.status.strip()
    norm_status = normalize_milestone_name(clean_status)

    if norm_status not in valid_stages:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid dispatch milestone '{clean_status}'. Must be one of: {', '.join(valid_stages)}."
        )

    if booking.get("booking_status") != "Approved":
        raise HTTPException(
            status_code=400,
            detail=f"Cannot update dispatch for booking in '{booking.get('booking_status')}' status. Booking must be Approved first."
        )

    curr_disp = normalize_milestone_name(booking.get("dispatch_status") or "Booking Confirmed")
    if curr_disp in ["Shipment Released & Delivered", "Shipment Delivered to Final Destination", "Delivered"]:
        raise HTTPException(
            status_code=400,
            detail="Shipment has already been Delivered to final destination. No further dispatch updates are permitted."
        )

    if booking.get("booking_status") == "Cancelled" or "cancelled" in curr_disp.lower():
        raise HTTPException(
            status_code=400,
            detail="Cannot update dispatch for a cancelled shipment."
        )

    expected_next = get_next_dispatch_milestone(curr_disp, booking)
    if not expected_next:
        raise HTTPException(
            status_code=400,
            detail="Shipment has completed all dispatch stages."
        )

    if norm_status != expected_next and norm_status != curr_disp:
        raise HTTPException(
            status_code=400,
            detail=f"Milestone progression is restricted to sequential order: Current milestone is '{curr_disp}'. The next valid milestone is '{expected_next}'. Skipping milestones or moving backwards is strictly prohibited."
        )

    admin_name = admin.get("full_name") or "Administrator"
    server_time = datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
    user_remark = req.remarks.strip() if req.remarks else ""
    remark_type = "admin" if user_remark else "system"

    updated = add_tracking_event(
        booking_id=booking_id,
        status=clean_status,
        remarks=user_remark,
        updated_by=admin_name if user_remark else "System",
        timestamp=server_time,
        intermediate_port="",
        remark_type=remark_type
    )

    if not updated:
        raise HTTPException(status_code=500, detail="Failed to update shipment status.")

    timeline = get_tracking_history(booking_id)

    return {
        "status": "success",
        "message": f"Shipment {booking_id} status updated to '{clean_status}'.",
        "booking": updated,
        "timeline": timeline
    }


@app.post("/admin/shipments/{booking_id}/cancel")
def admin_cancel_shipment(
    booking_id: str,
    payload: Optional[dict] = None,
    admin: dict = Depends(require_admin)
):
    """
    Administrator endpoint: Cancel an approved shipment booking with mandatory reason.
    Records administrator name and timestamp, adds cancellation event to tracking timeline,
    and prevents further dispatch updates.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    if booking.get("dispatch_status") in ["Delivered", "Shipment Released & Delivered"]:
        raise HTTPException(status_code=400, detail="Cannot cancel shipment that has already been Delivered.")

    if booking.get("booking_status") == "Cancelled":
        raise HTTPException(status_code=400, detail="Shipment has already been cancelled.")

    reason = (payload or {}).get("reason", "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="Cancellation reason is required.")

    admin_name = admin.get("full_name") or "Administrator"
    cancelled = cancel_booking(booking_id, cancelled_by=admin_name, reason=reason, is_admin=True)
    if not cancelled:
        raise HTTPException(status_code=500, detail="Failed to cancel shipment.")

    return {
        "status": "success",
        "message": f"Shipment {booking_id} has been cancelled by Administrator.",
        "booking": cancelled
    }


@app.delete("/admin/shipments/{booking_id}")
def admin_delete_shipment(booking_id: str, admin: dict = Depends(require_admin)):
    """
    Administrator endpoint: Permanently delete a shipment booking and its timeline events.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    success = delete_booking(booking_id)
    if not success:
        raise HTTPException(status_code=500, detail="Failed to delete shipment booking.")

    return {
        "status": "success",
        "message": f"Shipment {booking_id} has been permanently deleted.",
        "booking_id": booking_id
    }


class ContactInquiryRequest(BaseModel):
    full_name: str
    email: str
    subject: str = "Track a shipment"
    message: str


class AdminContactReplyRequest(BaseModel):
    reply: str


@app.post("/contact")
def submit_contact_inquiry(payload: ContactInquiryRequest, request: Request):
    """Persist a customer freight/support inquiry and return ticket confirmation."""
    full_name = payload.full_name.strip()
    email = payload.email.strip()
    subject = payload.subject.strip() or "Other"
    message = payload.message.strip()

    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Please enter your full name.")
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if len(message) < 5:
        raise HTTPException(status_code=400, detail="Please enter a message (at least 5 characters).")

    user = get_optional_user(request)
    saved = create_contact_message(
        full_name=full_name,
        email=email,
        subject=subject,
        message=message,
        user_id=user["id"] if user else None,
    )
    return {
        "status": "success",
        "message": "Your message has been sent to our freight operations desk. We usually reply within an hour.",
        "inquiry": saved,
    }


@app.get("/user/inquiries")
def list_my_inquiries(user: dict = Depends(get_current_user)):
    """Return customer support inquiries & admin replies for the logged-in user."""
    inquiries = get_user_contact_messages(user["id"], user.get("email", ""))
    return {"inquiries": inquiries, "total": len(inquiries)}


@app.get("/admin/inquiries")
def admin_list_inquiries(status: Optional[str] = None, admin: dict = Depends(require_admin)):
    """Admin endpoint: List customer inquiries and open ticket count."""
    data = list_contact_messages(status_filter=status)
    return data


@app.get("/admin/inquiries/{ticket_ref}")
def admin_inquiry_detail(ticket_ref: str, admin: dict = Depends(require_admin)):
    """Admin endpoint: View full inquiry, sender user profile, and all sender quotations."""
    detail = get_contact_message_detail(ticket_ref)
    if not detail:
        raise HTTPException(status_code=404, detail=f"Inquiry '{ticket_ref}' not found.")
    return detail


@app.post("/admin/inquiries/{ticket_ref}/reply")
def admin_reply_to_inquiry(
    ticket_ref: str,
    payload: AdminContactReplyRequest,
    admin: dict = Depends(require_admin),
):
    """Admin endpoint: Reply to a customer inquiry and trigger user notification."""
    clean_reply = (payload.reply or "").strip()
    if len(clean_reply) < 2:
        raise HTTPException(status_code=400, detail="Please write a reply message.")
    admin_name = admin.get("full_name") or "Admin"
    updated = reply_contact_message(ticket_ref, clean_reply, admin_name=admin_name)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Inquiry '{ticket_ref}' not found.")
    return {
        "status": "success",
        "message": f"Reply sent for inquiry {updated['ticket_ref']}.",
        "inquiry": updated,
    }


@app.delete("/admin/inquiries/{ticket_ref}")
def admin_delete_inquiry(ticket_ref: str, admin: dict = Depends(require_admin)):
    """Admin endpoint: Permanently remove a customer inquiry from the Admin Dashboard."""
    deleted = delete_contact_message(ticket_ref)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Inquiry '{ticket_ref}' not found.")
    return {
        "status": "success",
        "message": f"Inquiry {ticket_ref.strip().upper()} removed.",
    }



# ==============================================================================
# SHIPMENT PDF DOCUMENT UPLOAD, PRELIMINARY SCREENING & ADMIN VERIFICATION
# ==============================================================================

async def _extract_uploaded_pdf_from_request(request: Request) -> tuple[bytes, str, str]:
    """
    Parse uploaded PDF file cleanly using exact binary boundary slicing on multipart/form-data
    (no python-multipart required and never alters binary PDF bytes or CRLF offsets).
    """
    cl_header = request.headers.get("content-length")
    if cl_header:
        try:
            if int(cl_header) > MAX_PDF_UPLOAD_BYTES + 262144:
                raise HTTPException(
                    status_code=413,
                    detail=f"File too large. Maximum allowed PDF size is {MAX_PDF_UPLOAD_MB} MB.",
                )
        except ValueError:
            pass

    ct = request.headers.get("content-type", "")
    body = await request.body()
    if len(body) > MAX_PDF_UPLOAD_BYTES + 262144:
        raise HTTPException(
            status_code=413,
            detail=f"File too large. Maximum allowed PDF size is {MAX_PDF_UPLOAD_MB} MB.",
        )

    if "multipart/form-data" in ct.lower():
        m_bound = re.search(r'boundary=(?:"([^"]+)"|([^;\s]+))', ct, flags=re.IGNORECASE)
        if m_bound:
            boundary_str = (m_bound.group(1) or m_bound.group(2) or "").strip()
            delimiter = b"--" + boundary_str.encode("latin-1")
            parts = body.split(delimiter)
            for part in parts[1:]:
                if part.startswith(b"--"):
                    break
                if part.startswith(b"\r\n"):
                    part = part[2:]
                elif part.startswith(b"\n"):
                    part = part[1:]
                header_end = part.find(b"\r\n\r\n")
                sep_len = 4
                if header_end == -1:
                    header_end = part.find(b"\n\n")
                    sep_len = 2
                if header_end == -1:
                    continue
                header_bytes = part[:header_end]
                payload = part[header_end + sep_len :]
                if payload.endswith(b"\r\n"):
                    payload = payload[:-2]
                elif payload.endswith(b"\n"):
                    payload = payload[:-1]

                headers_text = header_bytes.decode("utf-8", errors="replace")
                if 'filename=' in headers_text.lower() or 'name="file"' in headers_text.lower():
                    fn_match = re.search(r'filename\*=UTF-8\'\'([^\r\n;"]+)', headers_text, flags=re.IGNORECASE)
                    if fn_match:
                        from urllib.parse import unquote
                        fname = unquote(fn_match.group(1).strip())
                    else:
                        fn_match2 = re.search(r'filename="([^"]*)"|filename=([^\r\n;]+)', headers_text, flags=re.IGNORECASE)
                        fname = ((fn_match2.group(1) if fn_match2 and fn_match2.group(1) is not None else (fn_match2.group(2) if fn_match2 else "")) or "document.pdf").strip()
                    ct_match = re.search(r'Content-Type:\s*([^\r\n;]+)', headers_text, flags=re.IGNORECASE)
                    part_ct = ct_match.group(1).strip() if ct_match else "application/pdf"
                    return payload, fname, part_ct

    raise HTTPException(status_code=400, detail="Missing PDF file in multipart/form-data upload.")


@app.get("/shipments/{booking_id}/documents")
def list_shipment_documents(booking_id: str, user: dict = Depends(get_current_user)):
    """
    Retrieve latest uploaded documents, full version history, Customs Agent preliminary
    screening summary, and 5-stage progress tracker for a booking.
    Access: Booking owner or administrator only.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")
    if user.get("role") != "admin" and booking["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access forbidden: You cannot view documents for another user's booking.")

    bundle = get_booking_documents(booking_id)
    agent_screening = customs_agent.screen_booking_documents(
        booking=booking,
        latest_docs=bundle.get("latest", []),
        requirements=bundle.get("requirements", {}),
    )
    return {
        "status": "success",
        "booking_id": booking["booking_id"],
        "booking_status": booking.get("booking_status"),
        "hs_code": booking.get("hs_code") or "",
        "incoterm": booking.get("incoterm") or "CIF",
        "max_file_size_mb": MAX_PDF_UPLOAD_MB,
        "documents": bundle.get("latest", []),
        "history_by_type": bundle.get("history_by_type", {}),
        "requirements": bundle.get("requirements", {}),
        "summary": bundle.get("summary", {}),
        "customs_agent_screening": agent_screening,
    }


@app.post("/shipments/{booking_id}/documents/{document_type}")
async def upload_shipment_document(
    booking_id: str,
    document_type: str,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """
    Securely upload or replace a shipment PDF document (Commercial Invoice, Packing List,
    Certificate of Origin, or Bill of Lading). Validates PDF signature/integrity, stores
    outside web root under a UUID filename, runs Customs Agent text extraction & screening,
    and preserves previous document versions.
    """
    clean_type = str(document_type or "").strip().lower()
    if clean_type not in VALID_DOCUMENT_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported document type '{document_type}'. Must be one of: {', '.join(VALID_DOCUMENT_TYPES)}.",
        )

    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")
    if user.get("role") != "admin" and booking["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access forbidden: You cannot upload documents to another user's booking.")
    if (booking.get("booking_status") or "").strip().lower() in ("cancelled", "rejected"):
        raise HTTPException(status_code=400, detail=f"Cannot upload documents for a {booking.get('booking_status')} booking.")

    file_bytes, orig_filename, part_mime = await _extract_uploaded_pdf_from_request(request)

    try:
        val_meta = validate_pdf_upload(file_bytes, orig_filename, part_mime)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    stored_filename, stored_relpath = save_protected_pdf(
        booking_id=booking["booking_id"],
        document_type=clean_type,
        file_bytes=file_bytes,
    )

    # Execute post-upload Customs Agent screening (never auto-approves!)
    screening = customs_agent.screen_uploaded_document(
        document_type=clean_type,
        file_bytes=file_bytes,
        validation_meta=val_meta,
        booking=booking,
    )

    saved_doc = save_uploaded_shipment_document(
        booking_id=booking["booking_id"],
        user_id=booking["user_id"],
        document_type=clean_type,
        stored_filename=stored_filename,
        stored_relpath=stored_relpath,
        original_filename=val_meta["original_filename"],
        file_size_bytes=val_meta["file_size_bytes"],
        sha256_hash=val_meta["sha256_hash"],
        screening_status=screening["screening_status"],
        screening_result=screening,
        uploaded_by_name=user.get("full_name") or booking.get("shipper_name") or "Shipper",
    )

    bundle = get_booking_documents(booking["booking_id"])
    return {
        "status": "success",
        "message": f"{saved_doc['label']} PDF (v{saved_doc['version']}) uploaded and screened.",
        "document": saved_doc,
        "summary": bundle.get("summary", {}),
    }


@app.get("/documents/{document_id}/download")
def download_or_preview_shipment_document(
    document_id: int,
    inline: bool = False,
    user: dict = Depends(get_current_user),
):
    """
    Authenticated download or inline preview for protected shipment PDFs.
    Strictly enforces booking owner or administrator permission (403 otherwise).
    """
    doc = get_document_by_id(document_id)
    if not doc or not doc.get("stored_relpath"):
        raise HTTPException(status_code=404, detail="Uploaded PDF document not found.")

    booking = get_booking_by_id(doc["booking_id"])
    if not booking:
        raise HTTPException(status_code=404, detail="Associated booking not found.")

    if user.get("role") != "admin" and booking["user_id"] != user["id"] and doc["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access forbidden: You are not authorized to access this document.")

    try:
        full_path = resolve_protected_pdf_path(doc["stored_relpath"])
    except ValueError:
        raise HTTPException(status_code=403, detail="Invalid protected storage reference.")

    if not os.path.isfile(full_path):
        raise HTTPException(status_code=404, detail="Document file is missing from protected storage.")

    with open(full_path, "rb") as fh:
        pdf_bytes = fh.read()

    safe_dl_name = re.sub(r'["\\\r\n]', "_", doc.get("original_filename") or f"{doc['booking_id']}_{doc['document_type']}_v{doc['version']}.pdf")
    disp_mode = "inline" if inline else "attachment"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'{disp_mode}; filename="{safe_dl_name}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
    )


@app.patch("/shipments/{booking_id}/hs-code")
def update_booking_hs_code(
    booking_id: str,
    req: BookingHsCodeUpdateRequest,
    user: dict = Depends(get_current_user),
):
    """Allow booking owner (after request) or administrator to supply or revise optional HS Code."""
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")
    if user.get("role") != "admin" and booking["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access forbidden: You cannot update another user's booking.")
    if (booking.get("booking_status") or "").strip().lower() in ("cancelled", "rejected"):
        raise HTTPException(status_code=400, detail=f"Cannot update HS Code for a {booking.get('booking_status')} booking.")

    clean_hs = str(req.hs_code or "").strip()
    if clean_hs:
        hs_digits = re.sub(r"[^0-9]", "", clean_hs)
        if not re.match(r"^[0-9.\-\s]+$", clean_hs) or not (4 <= len(hs_digits) <= 10) or hs_digits == "0" * len(hs_digits):
            raise HTTPException(status_code=400, detail="HS Code must contain 4 to 10 digits (e.g. 8542.31).")

    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(
        "UPDATE bookings SET hs_code = ?, updated_at = ? WHERE UPPER(booking_id) = ?",
        (clean_hs, now_iso, booking["booking_id"].upper()),
    )
    actor = user.get("full_name") or ("Administrator" if user.get("role") == "admin" else "Shipper")
    if clean_hs:
        evt_title = "HS Code Updated"
        evt_msg = f"HS Code '{clean_hs}' recorded by {actor}."
    else:
        evt_title = "HS Code Requested by Administrator"
        evt_msg = f"{actor} requested an HS tariff classification code for customs verification." + (f" Note: {req.reason.strip()}" if req.reason and req.reason.strip() else "")
    cursor.execute("""
        INSERT INTO shipment_tracking_events (
            booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
        )
        VALUES (?, ?, ?, '', ?, ?, ?, ?)
    """, (booking["booking_id"], evt_title, evt_msg, actor, now_iso, now_iso, "admin" if user.get("role") == "admin" else "shipper"))
    conn.commit()
    conn.close()

    return {
        "status": "success",
        "message": evt_msg,
        "booking": get_booking_by_id(booking["booking_id"]),
    }


@app.get("/admin/document-verifications")
def admin_get_document_verifications(
    status: str = "ALL",
    search: str = "",
    admin: dict = Depends(require_admin),
):
    """Administrator endpoint: List bookings and document verification states."""
    items = admin_list_document_verifications(filter_status=status, search=search)
    return {"verifications": items, "total": len(items)}


@app.get("/admin/document-verifications/{booking_id}")
def admin_get_booking_document_dossier(booking_id: str, admin: dict = Depends(require_admin)):
    """
    Administrator endpoint: Full dossier for Booking & Document Verification workspace,
    keeping Customs Agent screening strictly separated from Administrator decisions.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    if (booking.get("booking_status") or "").strip().lower() in ("cancelled", "rejected"):
        timeline = get_tracking_history(booking_id)
        term_evt = next(
            (e for e in reversed(timeline) if any(k in (e.get("status") or "").lower() for k in ("reject", "cancel"))),
            None,
        )
        raw_rem = (term_evt.get("remarks") or "").strip() if term_evt else ""
        reason_match = re.search(r"Reason:\s*(.+)$", raw_rem, flags=re.IGNORECASE)
        closure_reason = reason_match.group(1).strip() if reason_match else raw_rem
        booking["closure_reason"] = closure_reason

    bundle = get_booking_documents(booking_id)
    screening = customs_agent.screen_booking_documents(
        booking=booking,
        latest_docs=bundle.get("latest", []),
        requirements=bundle.get("requirements", {}),
    )
    return {
        "status": "success",
        "booking": booking,
        "documents": bundle.get("latest", []),
        "history_by_type": bundle.get("history_by_type", {}),
        "requirements": bundle.get("requirements", {}),
        "summary": bundle.get("summary", {}),
        "customs_agent_screening": screening,
    }


@app.post("/admin/documents/{document_id}/review")
def admin_review_shipment_document(
    document_id: int,
    req: DocumentReviewRequest,
    admin: dict = Depends(require_admin),
):
    """
    Administrator endpoint: Approve, Reject (mandatory comment), Request Correction, or Mark Not Required
    for a shipment document slot. Maintains reviewer identity & timestamp without modifying booking approval.
    """
    doc = get_document_by_id(document_id)
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document record #{document_id} not found.")

    booking = get_booking_by_id(doc["booking_id"])
    if booking and (booking.get("booking_status") or "").strip().lower() in ("cancelled", "rejected"):
        raise HTTPException(status_code=400, detail=f"Cannot review documents for a {booking.get('booking_status')} booking.")

    dec = str(req.decision or "").strip().upper()
    if dec in ("APPROVE", "ADMIN_APPROVED") and int(doc.get("version") or 0) <= 0:
        raise HTTPException(status_code=400, detail="Cannot approve a document that has not been uploaded yet. Use 'Not Required' instead.")

    try:
        updated = review_shipment_document(
            document_id=document_id,
            decision=dec,
            comment=req.comment or "",
            reviewer_id=int(admin["id"]),
            reviewer_name=admin.get("full_name") or "Administrator",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if not updated:
        raise HTTPException(status_code=400, detail="Unsupported review decision. Use APPROVE, REJECT, REQUEST_CORRECTION, or NOT_REQUIRED.")

    bundle = get_booking_documents(updated["booking_id"])
    status_label_map = {
        "ADMIN_APPROVED": "approved",
        "REJECTED": "rejected — correction requested",
        "NOT_REQUIRED": "marked Not Required",
    }
    friendly_state = status_label_map.get(updated["admin_status"], updated["admin_status"].lower())
    return {
        "status": "success",
        "message": f"{updated['label']} {friendly_state}.",
        "document": updated,
        "summary": bundle.get("summary", {}),
    }


@app.post("/shipments/{booking_id}/delivery-review")
def submit_shipment_delivery_review(
    booking_id: str,
    req: DeliveryReviewRequest,
    user: dict = Depends(get_current_user),
):
    """Customer endpoint: Submit post-delivery star rating & feedback once all milestones are completed."""
    if user.get("role") == "admin":
        raise HTTPException(status_code=403, detail="Only customer accounts can rate shipment delivery.")
    try:
        updated = save_delivery_review(
            booking_id=booking_id,
            user_id=int(user["id"]),
            rating=req.rating,
            review=req.review or "",
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {
        "status": "success",
        "message": "Thank you for rating your shipment delivery!",
        "booking": updated,
    }
