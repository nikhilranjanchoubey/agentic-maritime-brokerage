import os
import re
import math
from datetime import datetime
import pandas as pd
from typing import Optional, List
from fastapi import FastAPI, HTTPException, Depends, Request, status
from fastapi.middleware.cors import CORSMiddleware

from app.models import (
    RouteRequest,
    LoginRequest,
    RegisterRequest,
    SavedRouteRequest,
    RouteRecordCreate,
    RouteRecordUpdate,
    PricingRecordCreate,
    PricingRecordUpdate,
    UserProfileUpdateRequest,
    UserPasswordChangeRequest,
    AdminUserCreateRequest,
    AdminUserUpdateRequest,
    ShipmentBookingRequest,
    ShipmentStatusUpdateRequest
)
from app.agents.route_agent import RouteAgent
from app.services.quotation_service import QuotationService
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
    cancel_booking,
    delete_booking,
    save_user_quotation,
    get_user_quotations,
    delete_user_quotation,
    mark_user_quotations_backfilled,
    get_user_notifications,
    mark_user_notifications_read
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

# Initialize Route Agent & Quotation Service
route_agent = RouteAgent(os.path.dirname(os.path.abspath(__file__)))
quotation_service = QuotationService()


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

    booking = create_booking(req.model_dump(), user["id"], user["email"])
    if not booking:
        raise HTTPException(status_code=500, detail="Failed to save shipment booking in database.")

    return {
        "status": "success",
        "message": "Shipment booked successfully.",
        "booking": booking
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
        status=req.status or "Active"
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
            "status": updated.get("status", "Active")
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


@app.post("/admin/shipments/{booking_id}/approve")
def admin_approve_shipment(booking_id: str, admin: dict = Depends(require_admin)):
    """
    Administrator endpoint: Approve a pending shipment booking.
    Transitions status to 'Approved' and sets dispatch status to 'Approved - Ready for Dispatch'.
    """
    booking = get_booking_by_id(booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail=f"Booking '{booking_id}' not found.")

    if booking.get("booking_status") != "Pending":
        raise HTTPException(
            status_code=400,
            detail=f"Cannot approve booking: current status is '{booking.get('booking_status')}'. Only 'Pending' bookings can be approved."
        )

    admin_name = admin.get("full_name", "Port Administrator")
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

    if booking.get("booking_status") != "Pending":
        raise HTTPException(
            status_code=400,
            detail=f"Cannot reject booking: current status is '{booking.get('booking_status')}'. Only 'Pending' bookings can be rejected."
        )

    reason = (payload or {}).get("reason", "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="Rejection reason is required.")

    admin_name = admin.get("full_name", "Port Administrator")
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

