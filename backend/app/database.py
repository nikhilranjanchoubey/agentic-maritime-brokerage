"""
SQLite Database Layer for Agentic Maritime Brokerage Platform.
Stores users, search history, saved routes, and platform activity.
"""

import os
import sqlite3
import random
import uuid
from datetime import datetime
from typing import Optional, List, Dict, Any
from app.auth import hash_password

DB_PATH = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "data", "maritime.db")
)


def get_db_connection():
    """Get a connection to the SQLite database with row factory."""
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def migrate_legacy_milestones(conn):
    """
    Safely migrates legacy status strings in SQLite database to the unified 7-stage milestone names.
    Preserves all timestamps, remarks, IDs, and financial records. Idempotent.
    """
    cursor = conn.cursor()
    migrations = [
        # Stage 3: Cargo Received at Origin Terminal (Gate-In)
        ("Cargo Received at Port", "Cargo Received at Origin Terminal (Gate-In)"),
        ("Cargo Received at Origin Port", "Cargo Received at Origin Terminal (Gate-In)"),
        ("Cargo Received", "Cargo Received at Origin Terminal (Gate-In)"),
        ("Container Received at Origin Terminal (Gate-In)", "Cargo Received at Origin Terminal (Gate-In)"),
        ("Gate-In", "Cargo Received at Origin Terminal (Gate-In)"),
        # Stage 4: Loaded & Vessel Departed from Origin Port
        ("Loaded onto Vessel", "Loaded & Vessel Departed from Origin Port"),
        ("Container Loaded onto Vessel", "Loaded & Vessel Departed from Origin Port"),
        ("Container Loaded", "Loaded & Vessel Departed from Origin Port"),
        ("In Transit", "Loaded & Vessel Departed from Origin Port"),
        ("In Ocean Transit", "Loaded & Vessel Departed from Origin Port"),
        ("Departed Origin", "Loaded & Vessel Departed from Origin Port"),
        ("Vessel Departed from Origin Port", "Loaded & Vessel Departed from Origin Port"),
        # Stage 6: Arrived at Destination Port & Discharged
        ("Arrived at Destination Port", "Arrived at Destination Port & Discharged"),
        ("Vessel Arrived at Destination Port", "Arrived at Destination Port & Discharged"),
        ("Vessel Arrived", "Arrived at Destination Port & Discharged"),
        ("Container Discharged at Destination Terminal", "Arrived at Destination Port & Discharged"),
        ("Container Discharged", "Arrived at Destination Port & Discharged"),
        ("Discharged at Terminal", "Arrived at Destination Port & Discharged"),
        # Stage 7: Shipment Released & Delivered
        ("Gate-Out", "Shipment Released & Delivered"),
        ("Released from Terminal", "Shipment Released & Delivered"),
        ("Container Released from Destination Terminal (Gate-Out)", "Shipment Released & Delivered"),
        ("Delivered", "Shipment Released & Delivered"),
        ("Delivered to Consignee", "Shipment Released & Delivered"),
        ("Shipment Delivered to Final Destination", "Shipment Released & Delivered"),
    ]
    for old_val, new_val in migrations:
        cursor.execute("UPDATE bookings SET dispatch_status = ? WHERE LOWER(dispatch_status) = ?", (new_val, old_val.lower()))
        cursor.execute("UPDATE bookings SET current_status = ? WHERE LOWER(current_status) = ?", (new_val, old_val.lower()))
        cursor.execute("UPDATE shipment_tracking_events SET status = ? WHERE LOWER(status) = ?", (new_val, old_val.lower()))

    # Ensure transshipment bookings have a realistic, professional intermediate port name (not empty or redundant)
    cursor.execute("""
        UPDATE bookings
        SET intermediate_port = 'Singapore Port'
        WHERE transshipments > 0
          AND (intermediate_port IS NULL OR TRIM(intermediate_port) = '' OR LOWER(intermediate_port) LIKE '%transshipment%')
          AND (LOWER(origin) LIKE '%auckland%' OR LOWER(destination) LIKE '%auckland%')
    """)
    cursor.execute("""
        UPDATE bookings
        SET intermediate_port = 'Colombo Port'
        WHERE transshipments > 0
          AND (intermediate_port IS NULL OR TRIM(intermediate_port) = '' OR LOWER(intermediate_port) LIKE '%transshipment%')
    """)
    conn.commit()


def split_full_name(full_name: str) -> tuple[str, str]:
    """Split a full name into (first_name, last_name)."""
    parts = (full_name or "").strip().split(None, 1)
    if not parts:
        return ("", "")
    return (parts[0], parts[1] if len(parts) > 1 else "")


def init_db():
    """Initialize SQLite tables and seed default administrator and demo user accounts."""
    conn = get_db_connection()
    cursor = conn.cursor()

    # Users table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            salt TEXT NOT NULL,
            full_name TEXT NOT NULL,
            first_name TEXT DEFAULT '',
            last_name TEXT DEFAULT '',
            role TEXT NOT NULL DEFAULT 'user',
            company TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'Active',
            phone TEXT DEFAULT '',
            address TEXT DEFAULT '',
            country TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            last_login TEXT
        )
    """)

    # Ensure profile and status columns exist if table was previously created
    for col, col_type in [
        ("first_name", "TEXT DEFAULT ''"),
        ("last_name", "TEXT DEFAULT ''"),
        ("status", "TEXT DEFAULT 'Active'"),
        ("phone", "TEXT DEFAULT ''"),
        ("address", "TEXT DEFAULT ''"),
        ("country", "TEXT DEFAULT ''")
    ]:
        try:
            cursor.execute(f"ALTER TABLE users ADD COLUMN {col} {col_type}")
        except Exception:
            pass

    # Backfill first_name / last_name for existing rows if empty
    cursor.execute("SELECT id, full_name, first_name, last_name FROM users")
    for row in cursor.fetchall():
        if not (row["first_name"] or "").strip() and (row["full_name"] or "").strip():
            fn, ln = split_full_name(row["full_name"])
            cursor.execute(
                "UPDATE users SET first_name = ?, last_name = ? WHERE id = ?",
                (fn, ln, row["id"])
            )

    # Ensure booking_status and dispatch_status exist in bookings table
    for col, col_type in [
        ("booking_status", "TEXT DEFAULT 'Pending'"),
        ("dispatch_status", "TEXT DEFAULT 'Pending Approval'")
    ]:
        try:
            cursor.execute(f"ALTER TABLE bookings ADD COLUMN {col} {col_type}")
        except Exception:
            pass

    # Ensure remark_type exists in shipment_tracking_events table
    try:
        cursor.execute("ALTER TABLE shipment_tracking_events ADD COLUMN remark_type TEXT DEFAULT 'system'")
    except Exception:
        pass

    # Shipment Searches History
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS shipment_searches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            user_email TEXT,
            origin TEXT NOT NULL,
            destination TEXT NOT NULL,
            cargo_type TEXT NOT NULL,
            containers INTEGER NOT NULL,
            best_route_id TEXT,
            best_route_type TEXT,
            transit_days INTEGER,
            distance_nm INTEGER,
            transshipments INTEGER,
            base_freight_usd REAL,
            total_freight_usd REAL,
            route_score REAL,
            created_at TEXT NOT NULL
        )
    """)

    # Saved Routes for Users
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS saved_routes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            route_id TEXT NOT NULL,
            origin TEXT NOT NULL,
            destination TEXT NOT NULL,
            route_type TEXT NOT NULL,
            distance_nm INTEGER NOT NULL,
            transit_days INTEGER NOT NULL,
            base_freight_usd REAL NOT NULL,
            route_score REAL NOT NULL,
            notes TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)

    # Shipment Bookings Table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS bookings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            booking_id TEXT UNIQUE NOT NULL,
            user_id INTEGER NOT NULL,
            user_email TEXT NOT NULL,
            route_id TEXT NOT NULL,
            origin TEXT NOT NULL,
            destination TEXT NOT NULL,
            cargo_desc TEXT NOT NULL,
            cargo_type TEXT NOT NULL,
            containers INTEGER NOT NULL,
            shipper_name TEXT NOT NULL,
            contact_phone TEXT NOT NULL,
            pickup_address TEXT NOT NULL,
            delivery_address TEXT NOT NULL,
            pickup_date TEXT NOT NULL,
            current_status TEXT NOT NULL DEFAULT 'Order Placed',
            transit_days INTEGER DEFAULT 0,
            distance_nm INTEGER DEFAULT 0,
            transshipments INTEGER DEFAULT 0,
            freight_usd REAL DEFAULT 0.0,
            intermediate_port TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)

    # Shipment Tracking Events Table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS shipment_tracking_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            booking_id TEXT NOT NULL,
            status TEXT NOT NULL,
            remarks TEXT DEFAULT '',
            intermediate_port TEXT DEFAULT '',
            updated_by TEXT DEFAULT 'System',
            timestamp TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE CASCADE
        )
    """)

    conn.commit()

    # Seed Default Accounts if they don't already exist
    seed_accounts = [
        {
            "email": "admin@gmail.com",
            "password": "admin123",
            "full_name": "Admin",
            "role": "admin",
            "company": "",
            "phone": "9876543210",
            "address": "Bengaluru"
        },
        {
            "email": "nikhil@gmail.com",
            "password": "nikhil123",
            "full_name": "Nikhil",
            "role": "user",
            "company": "",
            "phone": "9876123450",
            "address": "Jaipur"
        }
    ]

    for acc in seed_accounts:
        cursor.execute("SELECT id FROM users WHERE LOWER(email) = ?", (acc["email"].lower(),))
        existing = cursor.fetchone()
        if not existing:
            pwd_hash, salt = hash_password(acc["password"])
            now = datetime.utcnow().isoformat()
            fn, ln = split_full_name(acc["full_name"])
            cursor.execute("""
                INSERT INTO users (email, password_hash, salt, full_name, first_name, last_name, role, company, phone, address, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (acc["email"].lower(), pwd_hash, salt, acc["full_name"], fn, ln, acc["role"], acc.get("company", ""), acc.get("phone", ""), acc.get("address", ""), now))

    # Safely migrate legacy status values to professional milestone names
    migrate_legacy_milestones(conn)

    conn.commit()
    conn.close()


# ==============================================================================
# USER OPERATIONS
# ==============================================================================

def get_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    clean_email = email.strip().lower()
    cursor.execute("SELECT * FROM users WHERE LOWER(email) = ?", (clean_email,))
    row = cursor.fetchone()
    
    # Interchangeability fallback between @maritime.local and @maritime.com
    if not row:
        if clean_email.endswith("@maritime.local"):
            alt = clean_email.replace("@maritime.local", "@maritime.com")
            cursor.execute("SELECT * FROM users WHERE LOWER(email) = ?", (alt,))
            row = cursor.fetchone()
        elif clean_email.endswith("@maritime.com"):
            alt = clean_email.replace("@maritime.com", "@maritime.local")
            cursor.execute("SELECT * FROM users WHERE LOWER(email) = ?", (alt,))
            row = cursor.fetchone()

    conn.close()
    return dict(row) if row else None


def get_user_by_id(user_id: int) -> Optional[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE id = ?", (user_id,))
    row = cursor.fetchone()
    conn.close()
    return dict(row) if row else None


def create_user(
    email: str,
    password_hash: str,
    salt: str,
    full_name: str,
    role: str = "user",
    company: str = "",
    phone: str = "",
    address: str = "",
    first_name: Optional[str] = None,
    last_name: Optional[str] = None
) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()
    fn, ln = split_full_name(full_name)
    first_clean = (first_name if first_name is not None else fn).strip()
    last_clean = (last_name if last_name is not None else ln).strip()
    # Ensure consecutive sequential IDs starting from MAX(id) + 1 (e.g. 3, 4, 5...)
    cursor.execute("SELECT COALESCE(MAX(id), 0) + 1 FROM users")
    next_id = cursor.fetchone()[0]
    cursor.execute("""
        INSERT INTO users (id, email, password_hash, salt, full_name, first_name, last_name, role, company, phone, address, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (next_id, email.strip().lower(), password_hash, salt, full_name.strip(), first_clean, last_clean, role, company.strip(), phone.strip(), address.strip(), now))
    cursor.execute("UPDATE sqlite_sequence SET seq = ? WHERE name = 'users'", (next_id,))
    conn.commit()
    conn.close()
    return get_user_by_id(next_id)


def delete_user(user_id: int) -> bool:
    """Permanently delete a user account and resync the sequential user sequence."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM saved_routes WHERE user_id = ?", (user_id,))
    cursor.execute("DELETE FROM shipment_searches WHERE user_id = ? OR user_email IN (SELECT email FROM users WHERE id = ?)", (user_id, user_id))
    cursor.execute("DELETE FROM bookings WHERE user_id = ?", (user_id,))
    cursor.execute("DELETE FROM users WHERE id = ?", (user_id,))
    deleted = cursor.rowcount > 0
    cursor.execute("UPDATE sqlite_sequence SET seq = (SELECT COALESCE(MAX(id), 0) FROM users) WHERE name = 'users'")
    conn.commit()
    conn.close()
    return deleted


def update_last_login(user_id: int):
    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()
    cursor.execute("UPDATE users SET last_login = ? WHERE id = ?", (now, user_id))
    conn.commit()
    conn.close()


def update_user_profile(
    user_id: int,
    full_name: str,
    company: str = "",
    phone: str = "",
    address: str = "",
    country: str = "",
    first_name: Optional[str] = None,
    last_name: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    fn, ln = split_full_name(full_name)
    first_clean = (first_name if first_name is not None else fn).strip()
    last_clean = (last_name if last_name is not None else ln).strip()
    combined_full = f"{first_clean} {last_clean}".strip() or full_name.strip()
    cursor.execute("""
        UPDATE users
        SET full_name = ?, first_name = ?, last_name = ?, company = ?, phone = ?, address = ?, country = ?
        WHERE id = ?
    """, (combined_full, first_clean, last_clean, company.strip(), phone.strip(), address.strip(), country.strip(), user_id))
    conn.commit()
    conn.close()
    return get_user_by_id(user_id)


def update_user_password(user_id: int, new_password_hash: str, new_salt: str) -> bool:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        UPDATE users
        SET password_hash = ?, salt = ?
        WHERE id = ?
    """, (new_password_hash, new_salt, user_id))
    affected = cursor.rowcount
    conn.commit()
    conn.close()
    return affected > 0


def list_all_users() -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT id, email, full_name, first_name, last_name, role, company, status, phone, address, country, created_at, last_login
        FROM users ORDER BY id ASC
    """)
    rows = cursor.fetchall()
    conn.close()
    return [dict(r) for r in rows]


def admin_create_user(
    email: str,
    password_hash: str,
    salt: str,
    full_name: str,
    role: str = "user",
    company: str = "",
    status: str = "Active"
) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()
    fn, ln = split_full_name(full_name)
    # Ensure consecutive sequential IDs: 3, 4, 5...
    cursor.execute("SELECT COALESCE(MAX(id), 0) + 1 FROM users")
    next_id = cursor.fetchone()[0]
    cursor.execute("""
        INSERT INTO users (id, email, password_hash, salt, full_name, first_name, last_name, role, company, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (next_id, email.strip().lower(), password_hash, salt, full_name.strip(), fn, ln, role.strip().lower(), company.strip(), status.strip(), now))
    cursor.execute("UPDATE sqlite_sequence SET seq = ? WHERE name = 'users'", (next_id,))
    conn.commit()
    conn.close()
    return get_user_by_id(next_id)


def admin_update_user(
    user_id: int,
    full_name: str,
    email: str,
    role: str,
    company: str = "",
    status: str = "Active"
) -> Optional[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    fn, ln = split_full_name(full_name)
    cursor.execute("""
        UPDATE users
        SET full_name = ?, first_name = ?, last_name = ?, email = ?, role = ?, company = ?, status = ?
        WHERE id = ?
    """, (full_name.strip(), fn, ln, email.strip().lower(), role.strip().lower(), company.strip(), status.strip(), user_id))
    conn.commit()
    conn.close()
    return get_user_by_id(user_id)


def toggle_user_status(user_id: int) -> Optional[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT status FROM users WHERE id = ?", (user_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        return None
    current_status = (row["status"] or "Active").strip()
    new_status = "Active" if current_status.lower() in ["inactive", "deactivated"] else "Deactivated"
    cursor.execute("UPDATE users SET status = ? WHERE id = ?", (new_status, user_id))
    conn.commit()
    conn.close()
    return get_user_by_id(user_id)


# ==============================================================================
# SEARCH HISTORY & ACTIVITY
# ==============================================================================

def log_search(
    origin: str,
    destination: str,
    cargo_type: str,
    containers: int,
    result: Dict[str, Any],
    user_id: Optional[int] = None,
    user_email: Optional[str] = None
):
    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()
    rec = result.get("recommended_route", {})
    
    cursor.execute("""
        INSERT INTO shipment_searches (
            user_id, user_email, origin, destination, cargo_type, containers,
            best_route_id, best_route_type, transit_days, distance_nm,
            transshipments, base_freight_usd, total_freight_usd, route_score, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        user_id,
        user_email,
        origin,
        destination,
        cargo_type,
        containers,
        rec.get("route_id"),
        rec.get("route_type"),
        rec.get("transit_days"),
        rec.get("distance_nm"),
        rec.get("transshipments"),
        rec.get("base_freight_usd"),
        rec.get("total_freight_usd"),
        rec.get("route_score"),
        now
    ))
    conn.commit()
    conn.close()


def get_user_searches(user_id: int, limit: int = 50) -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM shipment_searches
        WHERE user_id = ?
        ORDER BY id DESC LIMIT ?
    """, (user_id, limit))
    rows = cursor.fetchall()
    conn.close()
    return [dict(r) for r in rows]


def get_recent_searches(limit: int = 20) -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM shipment_searches
        ORDER BY id DESC LIMIT ?
    """, (limit,))
    rows = cursor.fetchall()
    conn.close()
    return [dict(r) for r in rows]


# ==============================================================================
# SAVED ROUTES
# ==============================================================================

def save_route(user_id: int, route_data: Dict[str, Any]) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()
    cursor.execute("""
        INSERT INTO saved_routes (
            user_id, route_id, origin, destination, route_type,
            distance_nm, transit_days, base_freight_usd, route_score, notes, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        user_id,
        route_data.get("route_id", "R_CUSTOM"),
        route_data["origin"],
        route_data["destination"],
        route_data.get("route_type", "Standard"),
        int(route_data.get("distance_nm", 0)),
        int(route_data.get("transit_days", 0)),
        float(route_data.get("base_freight_usd", 0.0)),
        float(route_data.get("route_score", 100.0)),
        route_data.get("notes", ""),
        now
    ))
    conn.commit()
    saved_id = cursor.lastrowid
    cursor.execute("SELECT * FROM saved_routes WHERE id = ?", (saved_id,))
    row = cursor.fetchone()
    conn.close()
    return dict(row)


def get_saved_routes(user_id: int) -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM saved_routes
        WHERE user_id = ?
        ORDER BY id DESC
    """, (user_id,))
    rows = cursor.fetchall()
    conn.close()
    return [dict(r) for r in rows]


def delete_saved_route(user_id: int, saved_id: int) -> bool:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM saved_routes WHERE id = ? AND user_id = ?", (saved_id, user_id))
    affected = cursor.rowcount
    conn.commit()
    conn.close()
    return affected > 0


# ==============================================================================
# ADMIN STATISTICS
# ==============================================================================

def get_platform_stats(total_routes_count: int) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    
    cursor.execute("SELECT COUNT(*) FROM users")
    total_users = cursor.fetchone()[0]

    cursor.execute("SELECT COUNT(*) FROM users WHERE role = 'user'")
    registered_shippers = cursor.fetchone()[0]
    
    cursor.execute("SELECT COUNT(*) FROM bookings")
    total_bookings = cursor.fetchone()[0]

    cursor.execute("""
        SELECT COUNT(*) FROM bookings 
        WHERE LOWER(booking_status) = 'pending'
    """)
    pending_approvals = cursor.fetchone()[0]

    cursor.execute("SELECT COUNT(DISTINCT origin || ' - ' || destination) FROM bookings")
    booked_lanes = cursor.fetchone()[0]

    # Active trade lanes: distinct lanes in bookings or active route network
    active_trade_lanes = booked_lanes if booked_lanes > 0 else min(total_routes_count, 12)

    cursor.execute("""
        SELECT COALESCE(SUM(freight_usd), 0.0) FROM bookings 
        WHERE LOWER(booking_status) = 'approved'
    """)
    total_freight_booked = cursor.fetchone()[0]
    
    cursor.execute("SELECT COUNT(*) FROM shipment_searches")
    total_searches = cursor.fetchone()[0]
    
    cursor.execute("SELECT COUNT(*) FROM saved_routes")
    total_saved = cursor.fetchone()[0]
    
    cursor.execute("SELECT COUNT(DISTINCT origin || '-' || destination) FROM shipment_searches")
    unique_searched_corridors = cursor.fetchone()[0]

    conn.close()

    return {
        "total_users": total_users,
        "registered_shippers": registered_shippers,
        "total_bookings": total_bookings,
        "pending_approvals": pending_approvals,
        "active_trade_lanes": active_trade_lanes,
        "total_freight_booked": round(float(total_freight_booked or 0.0), 2),
        "total_routes": total_routes_count,
        "total_searches": total_searches,
        "total_saved_routes": total_saved,
        "unique_corridors_searched": unique_searched_corridors,
        "platform_status": "Operational",
        "engine_version": "Agentic Maritime Brokerage 2.0"
    }


# ==============================================================================
# SHIPMENT BOOKINGS & TRACKING SYSTEM (UNIFIED 7-STAGE MARITIME SYSTEM)
# ==============================================================================

# Unified 7 Main Milestones (Direct routes skip milestone 5 and show 6 applicable milestones)
MAIN_MILESTONES_DIRECT = [
    "Booking Request Submitted",
    "Booking Confirmed",
    "Cargo Received at Origin Terminal (Gate-In)",
    "Loaded & Vessel Departed from Origin Port",
    "Arrived at Destination Port & Discharged",
    "Shipment Released & Delivered"
]

MAIN_MILESTONES_TRANSSHIPMENT = [
    "Booking Request Submitted",
    "Booking Confirmed",
    "Cargo Received at Origin Terminal (Gate-In)",
    "Loaded & Vessel Departed from Origin Port",
    "Transshipment Completed",
    "Arrived at Destination Port & Discharged",
    "Shipment Released & Delivered"
]

TRANSSHIPMENT_SUB_EVENTS = [
    "Vessel Arrived at Transshipment Port",
    "Container Discharged at Transshipment Terminal",
    "Container Loaded onto Connecting Vessel",
    "Connecting Vessel Departed"
]

UNIFIED_MAIN_MILESTONES = [
    "Booking Request Submitted",
    "Booking Confirmed",
    "Cargo Received at Origin Terminal (Gate-In)",
    "Loaded & Vessel Departed from Origin Port",
    "Transshipment Completed",
    "Arrived at Destination Port & Discharged",
    "Shipment Released & Delivered"
]

# Backward-compatible references
DIRECT_MILESTONES = MAIN_MILESTONES_DIRECT
TRANSSHIPMENT_MILESTONES = MAIN_MILESTONES_TRANSSHIPMENT
DISPATCH_MILESTONES = UNIFIED_MAIN_MILESTONES

VALID_SHIPMENT_STAGES = list(set(
    MAIN_MILESTONES_DIRECT +
    MAIN_MILESTONES_TRANSSHIPMENT +
    TRANSSHIPMENT_SUB_EVENTS +
    ["Pending Approval", "Cancelled", "Rejected"]
))


def resolve_intermediate_port_name(booking: Dict[str, Any]) -> str:
    """
    Resolves a professional, realistic intermediate port name without redundant 'Port' repetitions.
    Never returns 'Transshipment Port Port' or generic placeholders.
    """
    raw = (booking.get("intermediate_port") or "").strip()
    if not raw or raw.lower() in [
        "transshipment port", "transshipment port port", "transshipment hub",
        "transshipment", "transshipment terminal"
    ]:
        orig = (booking.get("origin") or "").lower()
        dest = (booking.get("destination") or "").lower()
        if "auckland" in orig or "auckland" in dest or "singapore" in orig or "singapore" in dest:
            raw = "Singapore"
        elif "durban" in orig or "durban" in dest or "cape town" in dest:
            raw = "Colombo"
        elif "rotterdam" in orig or "rotterdam" in dest:
            raw = "Colombo"
        elif "new york" in orig or "new york" in dest:
            raw = "Dubai"
        else:
            raw = "Colombo"

    # Clean off any duplicate 'Port' or 'Terminal' suffixes so we have the base city/port name
    base = raw
    for suffix in [" Port Terminal", " Terminal", " Port", " port", " terminal"]:
        if base.endswith(suffix):
            base = base[:-len(suffix)].strip()
    return base or "Colombo"


def normalize_milestone_name(status: str, remarks: str = "", booking_status: str = "") -> str:
    """Normalizes legacy and sub-event status strings into unified milestone names."""
    s = (status or "").strip()
    sl = s.lower()

    if sl in ["order placed", "order submitted", "booking request submitted", "pending approval"]:
        if remarks and "approved" in remarks.lower() and "awaiting" not in remarks.lower():
            return "Booking Confirmed"
        return "Booking Request Submitted"

    if sl in ["booking confirmed", "booking approved", "approved", "approved - ready for dispatch"]:
        return "Booking Confirmed"

    if sl in [
        "cargo received at origin terminal (gate-in)",
        "container received at origin terminal (gate-in)",
        "cargo received at origin port",
        "cargo received at port",
        "cargo received",
        "gate-in"
    ]:
        return "Cargo Received at Origin Terminal (Gate-In)"

    # Transshipment Sub-Events (preserved individually)
    if sl in ["vessel arrived at transshipment port", "arrived at transshipment port"]:
        return "Vessel Arrived at Transshipment Port"
    if sl in ["container discharged at transshipment terminal", "discharged at transshipment terminal"]:
        return "Container Discharged at Transshipment Terminal"
    if sl in ["container loaded onto connecting vessel", "loaded onto connecting vessel"]:
        return "Container Loaded onto Connecting Vessel"
    if sl in ["connecting vessel departed", "connecting vessel departed from transshipment port"]:
        return "Connecting Vessel Departed"

    if sl in ["transshipment completed", "transshipment in progress", "transshipment"]:
        return "Transshipment Completed"

    if sl in [
        "loaded & vessel departed from origin port",
        "container loaded onto vessel",
        "loaded onto vessel",
        "container loaded",
        "vessel departed from origin port",
        "in transit",
        "in ocean transit",
        "departed origin"
    ]:
        return "Loaded & Vessel Departed from Origin Port"

    if sl in [
        "arrived at destination port & discharged",
        "vessel arrived at destination port",
        "arrived at destination port",
        "vessel arrived",
        "container discharged at destination terminal",
        "container discharged",
        "discharged at terminal"
    ]:
        return "Arrived at Destination Port & Discharged"

    if sl in [
        "shipment released & delivered",
        "container released from destination terminal (gate-out)",
        "released from destination terminal",
        "released from terminal",
        "gate-out",
        "shipment delivered to final destination",
        "delivered",
        "delivered to consignee"
    ]:
        return "Shipment Released & Delivered"

    if sl in ["cancelled", "booking cancelled", "cancelled by administrator", "cancelled by shipper"]:
        return "Booking Cancelled"
    if sl in ["rejected", "booking rejected"]:
        return "Booking Rejected"

    return s


def get_milestone_location(stage_name: str, booking: Dict[str, Any]) -> str:
    """Returns accurate commercial event location for a milestone."""
    origin = (booking.get("origin") or "Origin Port").strip()
    dest = (booking.get("destination") or "Destination Port").strip()
    base_inter = resolve_intermediate_port_name(booking)
    deliv = (booking.get("delivery_address") or f"{dest} Consignee Facility").strip()

    loc_map = {
        "Booking Request Submitted": "Online Booking System",
        "Booking Confirmed": "SeaRoute Booking System",
        "Cargo Received at Origin Terminal (Gate-In)": f"{origin} Port Terminal",
        "Container Received at Origin Terminal (Gate-In)": f"{origin} Port Terminal",
        "Loaded & Vessel Departed from Origin Port": f"{origin} Port",
        "Container Loaded onto Vessel": f"{origin} Port",
        "Vessel Departed from Origin Port": f"{origin} Port",
        "Transshipment Completed": f"{base_inter} Port",
        "Vessel Arrived at Transshipment Port": f"{base_inter} Port",
        "Container Discharged at Transshipment Terminal": f"{base_inter} Terminal",
        "Container Loaded onto Connecting Vessel": f"{base_inter} Port",
        "Connecting Vessel Departed": f"{base_inter} Port",
        "Arrived at Destination Port & Discharged": f"{dest} Port Terminal",
        "Vessel Arrived at Destination Port": f"{dest} Port",
        "Container Discharged at Destination Terminal": f"{dest} Port Terminal",
        "Shipment Released & Delivered": deliv,
        "Container Released from Destination Terminal (Gate-Out)": f"{dest} Port Gate-Out",
        "Shipment Delivered to Final Destination": deliv,
    }
    return loc_map.get(stage_name, origin)


def get_stages_for_booking(booking: Dict[str, Any]) -> List[str]:
    """Return main milestones: 6 for direct routes, or 7 for transshipment routes."""
    trans = booking.get("transshipments", 0)
    has_trans = bool(trans and int(trans) > 0)
    inter_port = (booking.get("intermediate_port") or "").strip()
    if has_trans or inter_port:
        return list(MAIN_MILESTONES_TRANSSHIPMENT)
    return list(MAIN_MILESTONES_DIRECT)


def get_valid_dispatch_stages(booking: Dict[str, Any]) -> List[str]:
    """Returns all valid sequential dispatch statuses that an administrator can update to."""
    trans = booking.get("transshipments", 0)
    has_trans = bool(trans and int(trans) > 0)
    inter_port = (booking.get("intermediate_port") or "").strip()
    if has_trans or inter_port:
        return [
            "Booking Request Submitted",
            "Booking Confirmed",
            "Cargo Received at Origin Terminal (Gate-In)",
            "Loaded & Vessel Departed from Origin Port",
            "Vessel Arrived at Transshipment Port",
            "Container Discharged at Transshipment Terminal",
            "Container Loaded onto Connecting Vessel",
            "Connecting Vessel Departed",
            "Transshipment Completed",
            "Arrived at Destination Port & Discharged",
            "Shipment Released & Delivered"
        ]
    return list(MAIN_MILESTONES_DIRECT)


def get_next_dispatch_milestone(current_dispatch_status: str, booking: Optional[Dict[str, Any]] = None) -> Optional[str]:
    """Returns the exact next sequential milestone for a shipment."""
    b = booking or {}
    trans = b.get("transshipments", 0)
    has_trans = bool(trans and int(trans) > 0)
    inter_port = (b.get("intermediate_port") or "").strip()
    is_trans = has_trans or bool(inter_port)

    curr = (current_dispatch_status or "").strip()
    cl = curr.lower()

    # Handle initial states
    if cl in ["", "pending", "pending approval", "booking request submitted", "order placed"]:
        return "Booking Confirmed"

    if cl in ["booking confirmed", "booking approved", "approved", "approved - ready for dispatch"]:
        return "Cargo Received at Origin Terminal (Gate-In)"

    if cl in [
        "cargo received at origin terminal (gate-in)",
        "container received at origin terminal (gate-in)",
        "cargo received at origin port",
        "cargo received at port",
        "cargo received",
        "gate-in"
    ]:
        return "Loaded & Vessel Departed from Origin Port"

    if cl in [
        "loaded & vessel departed from origin port",
        "container loaded onto vessel",
        "loaded onto vessel",
        "container loaded",
        "vessel departed from origin port",
        "in transit",
        "in ocean transit"
    ]:
        if is_trans:
            return "Vessel Arrived at Transshipment Port"
        return "Arrived at Destination Port & Discharged"

    # Transshipment sub-events progression
    if cl in ["vessel arrived at transshipment port", "arrived at transshipment port"]:
        return "Container Discharged at Transshipment Terminal"

    if cl in ["container discharged at transshipment terminal", "discharged at transshipment terminal"]:
        return "Container Loaded onto Connecting Vessel"

    if cl in ["container loaded onto connecting vessel", "loaded onto connecting vessel"]:
        return "Connecting Vessel Departed"

    if cl in ["connecting vessel departed", "transshipment completed"]:
        return "Arrived at Destination Port & Discharged"

    if cl in [
        "arrived at destination port & discharged",
        "vessel arrived at destination port",
        "arrived at destination port",
        "vessel arrived",
        "container discharged at destination terminal",
        "container discharged"
    ]:
        return "Shipment Released & Delivered"

    if cl in [
        "shipment released & delivered",
        "container released from destination terminal (gate-out)",
        "released from terminal",
        "gate-out",
        "shipment delivered to final destination",
        "delivered",
        "delivered to consignee"
    ]:
        return None

    return None


def build_structured_milestones(booking: Dict[str, Any], raw_timeline: Optional[List[Dict[str, Any]]] = None) -> List[Dict[str, Any]]:
    """
    Constructs a complete, professional structured milestone timeline (6 for direct, 7 for transshipment).
    For transshipment routes, Milestone 5 includes the 4 detailed sub-events under 'sub_events'.
    Milestone 5 is marked completed ONLY when all 4 sub-events are completed.
    Completed milestones contain actual recorded UTC ISO timestamps, event location, and remarks.
    Upcoming/Pending milestones strictly contain status='Pending', no fabricated dates or times.
    """
    if raw_timeline is None:
        raw_timeline = get_tracking_history(booking["booking_id"])

    stages = get_stages_for_booking(booking)
    b_status = (booking.get("booking_status") or "").strip()
    d_status = (booking.get("dispatch_status") or "").strip()

    is_cancelled = b_status == "Cancelled" or "cancelled" in d_status.lower()
    is_rejected = b_status == "Rejected" or "rejected" in d_status.lower()

    # Map timeline events by their exact normalized name
    completed_map = {}
    for evt in raw_timeline:
        norm_status = normalize_milestone_name(evt.get("status", ""), evt.get("remarks", ""), b_status)
        if norm_status not in completed_map or not completed_map[norm_status].get("timestamp"):
            completed_map[norm_status] = evt

    current_milestone = normalize_milestone_name(d_status, "", b_status)
    if not current_milestone or current_milestone in ["Pending Approval", "Order Placed"]:
        current_milestone = "Booking Confirmed" if b_status == "Approved" else "Booking Request Submitted"

    # Identify whether current is in transshipment sub-events
    is_trans_sub = current_milestone in TRANSSHIPMENT_SUB_EVENTS

    # Find curr_idx in main stages
    curr_idx = -1
    if current_milestone in stages:
        curr_idx = stages.index(current_milestone)
    elif is_trans_sub:
        curr_idx = stages.index("Transshipment Completed") if "Transshipment Completed" in stages else 4

    milestones_list = []
    for i, stage_name in enumerate(stages):
        location = get_milestone_location(stage_name, booking)

        # Handling for Transshipment Completed (Milestone 5 on transshipment routes)
        if stage_name == "Transshipment Completed":
            sub_events = []
            all_sub_completed = True
            latest_sub_ts = None

            # Sub-event index in TRANSSHIPMENT_SUB_EVENTS if currently in sub-events
            curr_sub_idx = TRANSSHIPMENT_SUB_EVENTS.index(current_milestone) if is_trans_sub else (-1 if curr_idx < i else 4)

            for s_idx, s_name in enumerate(TRANSSHIPMENT_SUB_EVENTS):
                s_evt = completed_map.get(s_name)
                s_location = get_milestone_location(s_name, booking)

                if is_cancelled and (curr_idx < i or (is_trans_sub and s_idx > curr_sub_idx)):
                    s_completed = False
                    s_ts = None
                elif is_rejected and (curr_idx < i or (is_trans_sub and s_idx > curr_sub_idx)):
                    s_completed = False
                    s_ts = None
                elif s_evt is not None or (curr_idx > i) or (is_trans_sub and s_idx <= curr_sub_idx):
                    s_completed = True
                    s_ts = (s_evt.get("timestamp") or s_evt.get("created_at")) if s_evt else (booking.get("updated_at") or booking.get("created_at"))
                    latest_sub_ts = s_ts
                else:
                    s_completed = False
                    s_ts = None
                    all_sub_completed = False

                sub_events.append({
                    "name": s_name,
                    "is_completed": s_completed,
                    "status": "Completed" if s_completed else "Pending",
                    "timestamp": s_ts,
                    "location": s_location,
                    "remarks": s_evt.get("remarks") if (s_evt and s_evt.get("updated_by") != "System") else None,
                    "updated_by": s_evt.get("updated_by") if s_evt else None
                })

            # Check if an explicit "Transshipment Completed" event exists
            trans_completed_evt = completed_map.get("Transshipment Completed")
            if trans_completed_evt or (curr_idx > i):
                all_sub_completed = True
                if trans_completed_evt:
                    latest_sub_ts = trans_completed_evt.get("timestamp") or latest_sub_ts

            is_completed = all_sub_completed
            is_current = (curr_idx == i and not is_completed) or (curr_idx == i and is_completed and i == curr_idx)
            status = "Completed" if is_completed else ("Current" if (curr_idx == i or is_trans_sub) else "Pending")
            timestamp = latest_sub_ts if is_completed else None

            milestones_list.append({
                "stage_number": i + 1,
                "name": stage_name,
                "status": status,
                "is_completed": is_completed,
                "is_current": is_current,
                "is_transshipment": True,
                "sub_events": sub_events,
                "timestamp": timestamp,
                "location": location,
                "remarks": None,
                "updated_by": "System" if is_completed else None
            })
            continue

        # Standard Milestone Handling
        evt = completed_map.get(stage_name)
        if is_cancelled and i > curr_idx:
            status = "Cancelled"
            is_completed = False
            is_current = False
            timestamp = None
            remarks = None
            updated_by = None
        elif is_rejected and i > curr_idx:
            status = "Rejected"
            is_completed = False
            is_current = False
            timestamp = None
            remarks = None
            updated_by = None
        elif evt is not None or (curr_idx != -1 and i <= curr_idx):
            is_completed = True
            is_current = (i == curr_idx)
            status = "Current" if is_current else "Completed"
            if evt:
                timestamp = evt.get("timestamp") or evt.get("created_at")
                raw_remarks = evt.get("remarks")
                # Filter out automatically generated system updates completely
                if raw_remarks and any(phrase in raw_remarks.lower() for phrase in [
                    "shipment booking request submitted", "awaiting administrator", "awaiting port administrator",
                    "booking approved by the port administrator", "system update", "loaded container entered",
                    "container safely stowed", "vessel departed from", "vessel berthed at",
                    "container discharged at", "container loaded onto", "connecting vessel departed",
                    "container discharged from vessel", "container exited", "cargo safely delivered",
                    "shipment status transitioned to", "booking submitted"
                ]):
                    remarks = None
                else:
                    remarks = raw_remarks
                updated_by = evt.get("updated_by") or "System"
            elif i == 0:
                timestamp = booking.get("created_at")
                remarks = None
                updated_by = "System"
            elif i == 1 and b_status == "Approved":
                timestamp = booking.get("updated_at") or booking.get("created_at")
                remarks = None
                updated_by = "Administrator"
            else:
                timestamp = booking.get("updated_at") or booking.get("created_at")
                remarks = None
                updated_by = "System"
        else:
            is_completed = False
            is_current = False
            status = "Pending"
            timestamp = None
            remarks = None
            updated_by = None

        milestones_list.append({
            "stage_number": i + 1,
            "name": stage_name,
            "status": status,
            "is_completed": is_completed,
            "is_current": is_current,
            "timestamp": timestamp,
            "location": location,
            "remarks": remarks,
            "updated_by": updated_by
        })

    return milestones_list


def generate_booking_id() -> str:
    """Generate a clean, professional unique booking ID (e.g. BK-2026-XXXXXX)."""
    conn = get_db_connection()
    cursor = conn.cursor()
    year = datetime.utcnow().strftime("%Y")
    while True:
        num = random.randint(100000, 999999)
        cand = f"BK-{year}-{num}"
        cursor.execute("SELECT id FROM bookings WHERE booking_id = ?", (cand,))
        if not cursor.fetchone():
            conn.close()
            return cand


def create_booking(booking_data: Dict[str, Any], user_id: int, user_email: str) -> Dict[str, Any]:
    """Create a new shipment booking with initial 'Pending' status and record tracking event."""
    conn = get_db_connection()
    cursor = conn.cursor()
    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    booking_id = generate_booking_id()

    cursor.execute("""
        INSERT INTO bookings (
            booking_id, user_id, user_email, route_id, origin, destination,
            cargo_desc, cargo_type, containers, shipper_name, contact_phone,
            pickup_address, delivery_address, pickup_date, current_status,
            booking_status, dispatch_status,
            transit_days, distance_nm, transshipments, freight_usd, intermediate_port,
            created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        booking_id,
        user_id,
        user_email,
        booking_data.get("route_id", "R-GEN"),
        booking_data.get("origin", "").strip(),
        booking_data.get("destination", "").strip(),
        booking_data.get("cargo_desc", "").strip(),
        booking_data.get("cargo_type", "Standard Dry").strip(),
        max(1, int(booking_data.get("containers", 1))),
        booking_data.get("shipper_name", "").strip(),
        booking_data.get("contact_phone", "").strip(),
        booking_data.get("pickup_address", "").strip(),
        booking_data.get("delivery_address", "").strip(),
        booking_data.get("pickup_date", "").strip(),
        "Pending Approval",
        "Pending",
        "Pending Approval",
        int(booking_data.get("transit_days", 0)),
        int(booking_data.get("distance_nm", 0)),
        int(booking_data.get("transshipments", 0)),
        float(booking_data.get("freight_usd", 0.0)),
        booking_data.get("intermediate_port", "").strip(),
        now_iso,
        now_iso
    ))

    # Record first tracking timeline event: "Booking Request Submitted"
    cursor.execute("""
        INSERT INTO shipment_tracking_events (
            booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        booking_id,
        "Booking Request Submitted",
        "Shipment booking request submitted successfully and is awaiting administrator review.",
        booking_data.get("intermediate_port", "").strip(),
        "System",
        now_iso,
        now_iso,
        "system"
    ))

    conn.commit()
    conn.close()
    return get_booking_by_id(booking_id)


def approve_booking(booking_id: str, admin_name: str = "Administrator") -> Optional[Dict[str, Any]]:
    """Approve a pending shipment booking."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM bookings WHERE UPPER(booking_id) = ?", (booking_id.strip().upper(),))
    booking = cursor.fetchone()
    if not booking:
        conn.close()
        return None

    if booking["booking_status"] != "Pending":
        conn.close()
        return None

    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    cursor.execute("""
        UPDATE bookings
        SET booking_status = 'Approved',
            dispatch_status = 'Booking Confirmed',
            current_status = 'Booking Confirmed',
            updated_at = ?
        WHERE UPPER(booking_id) = ?
    """, (now_iso, booking_id.strip().upper()))

    cursor.execute("""
        INSERT INTO shipment_tracking_events (
            booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        booking_id.strip().upper(),
        "Booking Confirmed",
        "Booking approved by the Port Administrator.",
        booking["intermediate_port"] or "",
        admin_name,
        now_iso,
        now_iso,
        "system"
    ))

    conn.commit()
    conn.close()
    return get_booking_by_id(booking_id)


def reject_booking(booking_id: str, admin_name: str = "Administrator", reason: str = "") -> Optional[Dict[str, Any]]:
    """Reject a pending shipment booking."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM bookings WHERE UPPER(booking_id) = ?", (booking_id.strip().upper(),))
    booking = cursor.fetchone()
    if not booking:
        conn.close()
        return None

    if booking["booking_status"] != "Pending":
        conn.close()
        return None

    clean_reason = reason.strip() if reason and reason.strip() else "Capacity or cargo constraints"
    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    cursor.execute("""
        UPDATE bookings
        SET booking_status = 'Rejected',
            dispatch_status = 'Rejected',
            current_status = 'Rejected',
            updated_at = ?
        WHERE UPPER(booking_id) = ?
    """, (now_iso, booking_id.strip().upper()))

    remarks = f"Booking request rejected by Port Administrator. Reason: {clean_reason}"

    cursor.execute("""
        INSERT INTO shipment_tracking_events (
            booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        booking_id.strip().upper(),
        "Booking Rejected",
        remarks,
        booking["intermediate_port"] or "",
        admin_name,
        now_iso,
        now_iso,
        "admin"
    ))

    conn.commit()
    conn.close()
    return get_booking_by_id(booking_id)


def get_pending_bookings() -> List[Dict[str, Any]]:
    """Retrieve all bookings awaiting administrator approval (strictly Pending)."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM bookings
        WHERE LOWER(booking_status) = 'pending'
        ORDER BY id DESC
    """)
    rows = cursor.fetchall()
    conn.close()
    return [dict(r) for r in rows]


def get_milestone_filter_aliases(status_name: str) -> List[str]:
    """Returns all legacy and current database values that map to a given milestone name."""
    s = (status_name or "").strip().lower()
    mapping = {
        # 1. Booking Request Submitted
        "booking request submitted": [
            "booking request submitted", "order placed", "order submitted", "pending", "pending approval"
        ],
        # 2. Booking Confirmed
        "booking confirmed": [
            "booking confirmed", "booking approved", "approved", "approved - ready for dispatch"
        ],
        # 3. Cargo Received at Origin Terminal (Gate-In)
        "cargo received at origin terminal (gate-in)": [
            "cargo received at origin terminal (gate-in)", "container received at origin terminal (gate-in)",
            "cargo received at origin port", "cargo received at port", "cargo received", "gate-in"
        ],
        "container received at origin terminal (gate-in)": [
            "cargo received at origin terminal (gate-in)", "container received at origin terminal (gate-in)",
            "cargo received at origin port", "cargo received at port", "cargo received", "gate-in"
        ],
        # 4. Loaded & Vessel Departed from Origin Port
        "loaded & vessel departed from origin port": [
            "loaded & vessel departed from origin port", "container loaded onto vessel", "loaded onto vessel",
            "container loaded", "vessel departed from origin port", "in transit", "in ocean transit", "departed origin"
        ],
        "container loaded onto vessel": [
            "loaded & vessel departed from origin port", "container loaded onto vessel", "loaded onto vessel",
            "container loaded"
        ],
        "vessel departed from origin port": [
            "loaded & vessel departed from origin port", "vessel departed from origin port", "in transit",
            "in ocean transit", "departed origin"
        ],
        # 5. Transshipment Completed & Sub-Events
        "transshipment completed": [
            "transshipment completed", "vessel arrived at transshipment port",
            "container discharged at transshipment terminal", "container loaded onto connecting vessel",
            "connecting vessel departed", "transshipment in progress", "transshipment"
        ],
        "vessel arrived at transshipment port": [
            "vessel arrived at transshipment port"
        ],
        "container discharged at transshipment terminal": [
            "container discharged at transshipment terminal"
        ],
        "container loaded onto connecting vessel": [
            "container loaded onto connecting vessel"
        ],
        "connecting vessel departed": [
            "connecting vessel departed"
        ],
        # 6. Arrived at Destination Port & Discharged
        "arrived at destination port & discharged": [
            "arrived at destination port & discharged", "vessel arrived at destination port",
            "arrived at destination port", "vessel arrived", "container discharged at destination terminal",
            "container discharged", "discharged at terminal"
        ],
        "vessel arrived at destination port": [
            "arrived at destination port & discharged", "vessel arrived at destination port",
            "arrived at destination port", "vessel arrived"
        ],
        "container discharged at destination terminal": [
            "arrived at destination port & discharged", "container discharged at destination terminal",
            "container discharged", "discharged at terminal"
        ],
        # 7. Shipment Released & Delivered
        "shipment released & delivered": [
            "shipment released & delivered", "container released from destination terminal (gate-out)",
            "released from destination terminal", "released from terminal", "gate-out",
            "shipment delivered to final destination", "delivered", "delivered to consignee"
        ],
        "container released from destination terminal (gate-out)": [
            "shipment released & delivered", "container released from destination terminal (gate-out)",
            "gate-out", "released from terminal"
        ],
        "shipment delivered to final destination": [
            "shipment released & delivered", "shipment delivered to final destination", "delivered",
            "delivered to consignee"
        ],
        "cancelled": [
            "cancelled", "booking cancelled", "cancelled by administrator", "cancelled by shipper"
        ],
        "rejected": [
            "rejected", "booking rejected"
        ]
    }
    return mapping.get(s, [s])


def get_booking_by_id(booking_id: str) -> Optional[Dict[str, Any]]:
    """Retrieve booking by its unique ID."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM bookings WHERE UPPER(booking_id) = ?", (booking_id.strip().upper(),))
    row = cursor.fetchone()
    conn.close()
    if not row:
        return None
    d = dict(row)
    d["dispatch_status"] = normalize_milestone_name(d.get("dispatch_status", ""), "", d.get("booking_status", ""))
    d["current_status"] = normalize_milestone_name(d.get("current_status", ""), "", d.get("booking_status", ""))
    return d


def get_user_bookings(user_id: int) -> List[Dict[str, Any]]:
    """Retrieve all bookings created by a specific user."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM bookings
        WHERE user_id = ?
        ORDER BY id DESC
    """, (user_id,))
    rows = cursor.fetchall()
    conn.close()
    result = []
    for r in rows:
        d = dict(r)
        d["dispatch_status"] = normalize_milestone_name(d.get("dispatch_status", ""), "", d.get("booking_status", ""))
        d["current_status"] = normalize_milestone_name(d.get("current_status", ""), "", d.get("booking_status", ""))
        result.append(d)
    return result


def get_all_bookings(
    search: Optional[str] = None,
    booking_status: Optional[str] = None,
    dispatch_status: Optional[str] = None,
    status_filter: Optional[str] = None
) -> List[Dict[str, Any]]:
    """Admin function: Retrieve all bookings with search, booking_status and dispatch_status filtering."""
    conn = get_db_connection()
    cursor = conn.cursor()
    query = "SELECT * FROM bookings WHERE 1=1"
    params = []

    if search:
        s = f"%{search.strip().lower()}%"
        query += " AND (LOWER(booking_id) LIKE ? OR LOWER(shipper_name) LIKE ? OR LOWER(user_email) LIKE ? OR LOWER(origin) LIKE ? OR LOWER(destination) LIKE ? OR LOWER(route_id) LIKE ?)"
        params.extend([s, s, s, s, s, s])

    # 1. Dedicated booking_status filter (Pending, Approved, Rejected, Cancelled)
    if booking_status and booking_status != "All":
        bs = booking_status.strip().lower()
        if bs == "cancelled":
            query += " AND (LOWER(booking_status) = 'cancelled' OR LOWER(current_status) = 'cancelled' OR LOWER(dispatch_status) LIKE '%cancelled%')"
        else:
            query += " AND LOWER(booking_status) = ?"
            params.append(bs)

    # 2. Dedicated dispatch_status filter with alias mapping for full backwards compatibility
    if dispatch_status and dispatch_status != "All":
        aliases = get_milestone_filter_aliases(dispatch_status)
        placeholders = ", ".join(["?"] * len(aliases))
        query += f" AND LOWER(dispatch_status) IN ({placeholders})"
        params.extend([a.lower() for a in aliases])

    # 3. Fallback for single status_filter parameter
    if status_filter and status_filter != "All" and not booking_status and not dispatch_status:
        sf = status_filter.strip().lower()
        if sf in ["pending", "approved", "rejected", "cancelled"]:
            if sf == "cancelled":
                query += " AND (LOWER(booking_status) = 'cancelled' OR LOWER(current_status) = 'cancelled' OR LOWER(dispatch_status) LIKE '%cancelled%')"
            else:
                query += " AND LOWER(booking_status) = ?"
                params.append(sf)
        else:
            aliases = get_milestone_filter_aliases(sf)
            placeholders = ", ".join(["?"] * len(aliases))
            query += f" AND (LOWER(booking_status) = ? OR LOWER(dispatch_status) IN ({placeholders}))"
            params.append(sf)
            params.extend([a.lower() for a in aliases])

    query += " ORDER BY id DESC"
    cursor.execute(query, params)
    rows = cursor.fetchall()
    conn.close()

    result = []
    for r in rows:
        d = dict(r)
        d["dispatch_status"] = normalize_milestone_name(d.get("dispatch_status", ""), "", d.get("booking_status", ""))
        d["current_status"] = normalize_milestone_name(d.get("current_status", ""), "", d.get("booking_status", ""))
        result.append(d)
    return result


def get_tracking_history(booking_id: str) -> List[Dict[str, Any]]:
    """Retrieve all chronological tracking events for a booking."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM shipment_tracking_events
        WHERE UPPER(booking_id) = ?
        ORDER BY id ASC
    """, (booking_id.strip().upper(),))
    rows = cursor.fetchall()
    conn.close()
    return [dict(r) for r in rows]


def add_tracking_event(
    booking_id: str,
    status: str,
    remarks: str = "",
    updated_by: str = "Administrator",
    timestamp: Optional[str] = None,
    intermediate_port: str = "",
    remark_type: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    """Add a new status update event to a shipment and update its current status."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM bookings WHERE UPPER(booking_id) = ?", (booking_id.strip().upper(),))
    booking = cursor.fetchone()
    if not booking:
        conn.close()
        return None

    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    event_time = timestamp.strip() if timestamp and timestamp.strip() else now_iso

    # Clean remarks: if empty, do not generate automated boilerplate system updates
    clean_remarks = remarks.strip() if remarks else ""
    if not clean_remarks:
        final_remark_type = "system"
        final_updated_by = "System"
    else:
        final_remark_type = remark_type or "admin"
        final_updated_by = updated_by.strip()

    # Update booking dispatch_status, current_status, intermediate_port (if provided), and updated_at
    if intermediate_port and intermediate_port.strip():
        cursor.execute("""
            UPDATE bookings
            SET dispatch_status = ?, current_status = ?, intermediate_port = ?, updated_at = ?
            WHERE UPPER(booking_id) = ?
        """, (status.strip(), status.strip(), intermediate_port.strip(), now_iso, booking_id.strip().upper()))
    else:
        cursor.execute("""
            UPDATE bookings
            SET dispatch_status = ?, current_status = ?, updated_at = ?
            WHERE UPPER(booking_id) = ?
        """, (status.strip(), status.strip(), now_iso, booking_id.strip().upper()))

    # Insert tracking timeline event
    cursor.execute("""
        INSERT INTO shipment_tracking_events (
            booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        booking_id.strip().upper(),
        status.strip(),
        clean_remarks,
        intermediate_port.strip() if intermediate_port else (booking["intermediate_port"] or ""),
        final_updated_by,
        event_time,
        now_iso,
        final_remark_type
    ))

    conn.commit()
    conn.close()
    return get_booking_by_id(booking_id)


def cancel_booking(
    booking_id: str,
    cancelled_by: str = "Shipper",
    reason: str = "Cancelled by user request",
    is_admin: bool = False
) -> Optional[Dict[str, Any]]:
    """
    Cancels an active shipment booking without deleting the database record.
    Sets booking_status to 'Cancelled', current_status to 'Cancelled',
    dispatch_status to 'Cancelled by Administrator' or 'Cancelled by Shipper',
    and adds an audit event to shipment_tracking_events.
    """
    conn = get_db_connection()
    cursor = conn.cursor()
    b_id = booking_id.strip().upper()
    cursor.execute("SELECT * FROM bookings WHERE UPPER(booking_id) = ?", (b_id,))
    booking = cursor.fetchone()
    if not booking:
        conn.close()
        return None

    if booking["dispatch_status"] == "Delivered":
        conn.close()
        return None  # Cannot cancel after delivery

    now = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    clean_reason = reason.strip() if reason and reason.strip() else "Cancellation requested."
    dispatch_title = "Cancelled by Administrator" if is_admin else "Cancelled by Shipper"
    remark_type = "admin" if is_admin else "shipper"

    cursor.execute("""
        UPDATE bookings
        SET booking_status = 'Cancelled',
            current_status = 'Cancelled',
            dispatch_status = ?,
            updated_at = ?
        WHERE UPPER(booking_id) = ?
    """, (dispatch_title, now, b_id))

    # Record timeline event in tracking history
    remarks = f"Booking cancelled by {cancelled_by}. Reason: {clean_reason}"
    cursor.execute("""
        INSERT INTO shipment_tracking_events (
            booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
        )
        VALUES (?, 'Booking Cancelled', ?, '', ?, ?, ?, ?)
    """, (b_id, remarks, cancelled_by, now, now, remark_type))

    conn.commit()
    conn.close()
    return get_booking_by_id(b_id)
    return get_booking_by_id(b_id)


def delete_booking(booking_id: str) -> bool:
    """Permanently delete a booking and its entire tracking timeline."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM shipment_tracking_events WHERE UPPER(booking_id) = ?", (booking_id.strip().upper(),))
    cursor.execute("DELETE FROM bookings WHERE UPPER(booking_id) = ?", (booking_id.strip().upper(),))
    deleted = cursor.rowcount > 0
    conn.commit()
    conn.close()
    return deleted

