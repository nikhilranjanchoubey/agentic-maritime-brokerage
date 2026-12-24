"""
SQLite Database Layer for Agentic Maritime Brokerage Platform.
Stores users, search history, saved routes, and platform activity.
"""

import os
import sqlite3
import random
import uuid
from datetime import datetime, timedelta, timezone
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
        ("country", "TEXT DEFAULT ''"),
        ("quotations_backfilled", "INTEGER DEFAULT 0")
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

    # Ensure booking_status, dispatch_status, customs verification, weather risk & admin revision columns exist
    for col, col_type in [
        ("booking_status", "TEXT DEFAULT 'Pending'"),
        ("dispatch_status", "TEXT DEFAULT 'Pending Approval'"),
        ("hs_code", "TEXT DEFAULT ''"),
        ("invoice_number", "TEXT DEFAULT ''"),
        ("incoterm", "TEXT DEFAULT 'CIF'"),
        ("customs_docs_json", "TEXT DEFAULT '{}'"),
        ("customs_status", "TEXT DEFAULT 'VALID'"),
        ("weather_risk", "TEXT DEFAULT 'LOW'"),
        ("operating_cost_usd", "REAL DEFAULT NULL"),
        ("profit_usd", "REAL DEFAULT NULL"),
        ("margin_percent", "REAL DEFAULT NULL"),
        ("admin_review_notes", "TEXT DEFAULT ''"),
        ("previous_route_id", "TEXT DEFAULT ''"),
        ("previous_freight_usd", "REAL DEFAULT NULL"),
        ("revised_by_admin", "INTEGER DEFAULT 0"),
        ("user_review_status", "TEXT DEFAULT ''"),
        ("cargo_weight_kg", "REAL DEFAULT NULL"),
        ("contact_email", "TEXT DEFAULT ''"),
        ("document_verification_status", "TEXT DEFAULT 'PENDING_UPLOAD'"),
        ("uses_pdf_verification", "INTEGER DEFAULT 0"),
        ("delivery_rating", "INTEGER DEFAULT NULL"),
        ("delivery_review", "TEXT DEFAULT ''"),
        ("delivery_reviewed_at", "TEXT DEFAULT ''")
    ]:
        try:
            cursor.execute(f"ALTER TABLE bookings ADD COLUMN {col} {col_type}")
        except Exception:
            pass

    for col, col_type in [
        ("hs_code", "TEXT DEFAULT ''"),
        ("invoice_number", "TEXT DEFAULT ''"),
        ("incoterm", "TEXT DEFAULT 'CIF'"),
        ("customs_status", "TEXT DEFAULT 'VALID'"),
        ("weather_risk", "TEXT DEFAULT 'LOW'")
    ]:
        try:
            cursor.execute(f"ALTER TABLE user_quotations ADD COLUMN {col} {col_type}")
        except Exception:
            pass

    # Ensure remark_type exists in shipment_tracking_events table
    try:
        cursor.execute("ALTER TABLE shipment_tracking_events ADD COLUMN remark_type TEXT DEFAULT 'system'")
    except Exception:
        pass

    # Normalize historical "Port Administrator" wording to "Admin"
    try:
        cursor.execute("""
            UPDATE shipment_tracking_events
            SET remarks = REPLACE(REPLACE(remarks, 'by the Port Administrator', 'by Admin'), 'Port Administrator', 'Admin')
            WHERE remarks LIKE '%Port Administrator%'
        """)
        cursor.execute("""
            UPDATE shipment_tracking_events
            SET updated_by = 'Admin'
            WHERE LOWER(TRIM(updated_by)) = 'port administrator'
        """)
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

    # User Quotations Table (stores customer-facing quotation history for PDF downloads; zero confidential margin fields)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS user_quotations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            quotation_ref TEXT UNIQUE NOT NULL,
            user_id INTEGER NOT NULL,
            route_id TEXT NOT NULL,
            origin TEXT NOT NULL,
            destination TEXT NOT NULL,
            route_type TEXT DEFAULT 'Direct',
            cargo_type TEXT NOT NULL,
            containers INTEGER NOT NULL DEFAULT 1,
            transit_days INTEGER DEFAULT 0,
            distance_nm INTEGER DEFAULT 0,
            transshipments INTEGER DEFAULT 0,
            intermediate_port TEXT DEFAULT '',
            base_freight_usd REAL DEFAULT 0.0,
            fuel_surcharge_usd REAL DEFAULT 0.0,
            port_charge_usd REAL DEFAULT 0.0,
            risk_surcharge_usd REAL DEFAULT 0.0,
            commercial_service_charge_usd REAL DEFAULT 0.0,
            price_per_container_usd REAL DEFAULT 0.0,
            total_quotation_usd REAL DEFAULT 0.0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)

    # User Notification Read State Table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS user_notification_reads (
            user_id INTEGER NOT NULL,
            event_key TEXT NOT NULL,
            read_at TEXT NOT NULL,
            PRIMARY KEY (user_id, event_key),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)

    # Customer Contact & Freight Inquiries Table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS contact_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ticket_ref TEXT UNIQUE NOT NULL,
            user_id INTEGER,
            full_name TEXT NOT NULL,
            email TEXT NOT NULL,
            subject TEXT NOT NULL,
            message TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Open',
            admin_reply TEXT DEFAULT '',
            replied_by TEXT DEFAULT '',
            replied_at TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
        )
    """)

    # Safe column migration for existing contact_messages tables
    cursor.execute("PRAGMA table_info(contact_messages)")
    cm_cols = {row[1] for row in cursor.fetchall()}
    for col_name, col_def in [
        ("admin_reply", "TEXT DEFAULT ''"),
        ("replied_by", "TEXT DEFAULT ''"),
        ("replied_at", "TEXT DEFAULT ''"),
    ]:
        if col_name not in cm_cols:
            cursor.execute(f"ALTER TABLE contact_messages ADD COLUMN {col_name} {col_def}")

    # Shipment Uploaded Documents & Versioned Admin Verification Table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS shipment_documents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            booking_id TEXT NOT NULL,
            user_id INTEGER NOT NULL,
            document_type TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            is_latest INTEGER NOT NULL DEFAULT 1,
            stored_filename TEXT NOT NULL DEFAULT '',
            stored_relpath TEXT NOT NULL DEFAULT '',
            original_filename TEXT NOT NULL DEFAULT '',
            file_size_bytes INTEGER NOT NULL DEFAULT 0,
            sha256_hash TEXT NOT NULL DEFAULT '',
            uploaded_at TEXT,
            screening_status TEXT NOT NULL DEFAULT 'NOT_UPLOADED',
            screening_result_json TEXT DEFAULT '{}',
            admin_status TEXT NOT NULL DEFAULT 'NOT_UPLOADED',
            admin_comment TEXT DEFAULT '',
            reviewer_id INTEGER,
            reviewer_name TEXT DEFAULT '',
            reviewed_at TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_ship_docs_booking_type ON shipment_documents(booking_id, document_type, is_latest)"
    )

    # Keep past legacy bookings clean: mark any booking with uploaded PDFs as uses_pdf_verification=1
    # and clean up auto-seeded version=0 placeholders from older legacy bookings
    cursor.execute("""
        UPDATE bookings
        SET uses_pdf_verification = 1
        WHERE UPPER(booking_id) IN (
            SELECT DISTINCT UPPER(booking_id) FROM shipment_documents WHERE version > 0
        )
    """)
    cursor.execute("""
        DELETE FROM shipment_documents
        WHERE version = 0
          AND UPPER(booking_id) NOT IN (
              SELECT UPPER(booking_id) FROM bookings WHERE COALESCE(uses_pdf_verification, 0) = 1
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
    status: str = "Active",
    phone: Optional[str] = None,
    address: Optional[str] = None,
    country: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    fn, ln = split_full_name(full_name)
    if phone is not None or address is not None or country is not None:
        cursor.execute(
            """
            UPDATE users
            SET full_name = ?,
                first_name = ?,
                last_name = ?,
                email = ?,
                role = ?,
                company = ?,
                status = ?,
                phone = COALESCE(?, phone),
                address = COALESCE(?, address),
                country = COALESCE(?, country)
            WHERE id = ?
            """,
            (
                full_name.strip(),
                fn,
                ln,
                email.strip().lower(),
                role.strip().lower(),
                (company or "").strip(),
                (status or "Active").strip(),
                phone.strip() if phone is not None else None,
                address.strip() if address is not None else None,
                country.strip() if country is not None else None,
                user_id,
            ),
        )
    else:
        cursor.execute(
            """
            UPDATE users
            SET full_name = ?, first_name = ?, last_name = ?, email = ?, role = ?, company = ?, status = ?
            WHERE id = ?
            """,
            (full_name.strip(), fn, ln, email.strip().lower(), role.strip().lower(), (company or "").strip(), (status or "Active").strip(), user_id),
        )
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


def _parse_local_booking_date(created_at_str: str) -> Optional[datetime.date]:
    """Parse UTC SQLite timestamp string and convert to local calendar date."""
    if not created_at_str:
        return None
    raw = str(created_at_str).strip()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(raw[:19] if len(raw) >= 19 else raw, fmt)
            if fmt != "%Y-%m-%d":
                dt = dt.replace(tzinfo=timezone.utc).astimezone()
            return dt.date()
        except ValueError:
            continue
    return None


def get_admin_analytics(
    route_margin_map: Dict[str, float],
    range_key: str = "7d"
) -> Dict[str, Any]:
    """
    Compute executive maritime brokerage analytics from live SQLite bookings
    and route margin configurations:
    - Freight revenue, operating cost, and net profit time series (7d / 30d / all)
    - Booking & dispatch status distributions
    - Top profitable trade lanes
    - Cargo type & container volume (TEU) mix
    """
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT
            booking_id, route_id, origin, destination, cargo_type,
            containers, freight_usd, profit_usd, margin_percent,
            booking_status, dispatch_status, created_at
        FROM bookings
        ORDER BY created_at ASC
    """)
    rows = cursor.fetchall()
    conn.close()

    norm_range = (range_key or "7d").strip().lower()
    if norm_range not in ("7d", "30d", "all"):
        norm_range = "7d"

    today = datetime.now().date()
    if norm_range == "7d":
        cutoff_date = today - timedelta(days=6)
    elif norm_range == "30d":
        cutoff_date = today - timedelta(days=29)
    else:
        cutoff_date = None

    all_time_freight = 0.0
    all_time_profit = 0.0
    all_time_cost = 0.0
    all_time_approved_count = 0
    all_time_teu = 0

    period_freight = 0.0
    period_profit = 0.0
    period_cost = 0.0
    period_bookings_count = 0
    period_approved_count = 0
    period_teu_count = 0
    pending_freight = 0.0
    cancelled_freight = 0.0

    daily_map: Dict[str, Dict[str, Any]] = {}
    status_counts = {
        "Approved": {"count": 0, "freight_usd": 0.0},
        "Pending": {"count": 0, "freight_usd": 0.0},
        "Cancelled": {"count": 0, "freight_usd": 0.0},
        "Rejected": {"count": 0, "freight_usd": 0.0},
    }
    lane_map: Dict[str, Dict[str, Any]] = {}
    cargo_map: Dict[str, Dict[str, Any]] = {}
    dispatch_counts: Dict[str, int] = {}

    earliest_date = None

    for row in rows:
        b_date = _parse_local_booking_date(row["created_at"]) or today
        if earliest_date is None or b_date < earliest_date:
            earliest_date = b_date

        route_id = str(row["route_id"] or "").strip()
        margin_pct = float(route_margin_map.get(route_id, 12.0))
        if margin_pct < 0 or margin_pct >= 100:
            margin_pct = 12.0

        freight = float(row["freight_usd"] or 0.0)
        stored_profit = row["profit_usd"] if "profit_usd" in row.keys() else None
        if stored_profit is not None and freight > 0:
            profit = round(float(stored_profit), 2)
        else:
            profit = round(freight * (margin_pct / 100.0), 2)
        cost = round(freight - profit, 2)
        containers = max(1, int(row["containers"] or 1))
        b_status = (row["booking_status"] or "Pending").strip()
        d_status = (row["dispatch_status"] or "Pending Approval").strip()
        if b_status.lower() == "cancelled" or "cancelled" in d_status.lower():
            b_status_norm = "Cancelled"
        elif b_status.lower() == "approved":
            b_status_norm = "Approved"
        elif b_status.lower() == "rejected":
            b_status_norm = "Rejected"
        else:
            b_status_norm = "Pending"

        if b_status_norm == "Approved":
            all_time_freight += freight
            all_time_profit += profit
            all_time_cost += cost
            all_time_approved_count += 1
            all_time_teu += containers
        elif b_status_norm == "Pending":
            pending_freight += freight
        elif b_status_norm == "Cancelled":
            cancelled_freight += freight

        in_period = (cutoff_date is None) or (b_date >= cutoff_date)
        if not in_period:
            continue

        period_bookings_count += 1
        status_counts[b_status_norm]["count"] += 1
        status_counts[b_status_norm]["freight_usd"] = round(
            status_counts[b_status_norm]["freight_usd"] + freight, 2
        )

        date_iso = b_date.strftime("%Y-%m-%d")
        if date_iso not in daily_map:
            daily_map[date_iso] = {
                "date": date_iso,
                "label": b_date.strftime("%d %b"),
                "short_label": b_date.strftime("%b %d"),
                "freight_usd": 0.0,
                "profit_usd": 0.0,
                "cost_usd": 0.0,
                "bookings_count": 0,
                "approved_count": 0,
                "pending_count": 0,
                "cancelled_count": 0,
                "containers": 0,
            }

        bucket = daily_map[date_iso]
        bucket["bookings_count"] += 1
        if b_status_norm == "Approved":
            bucket["approved_count"] += 1
            bucket["freight_usd"] = round(bucket["freight_usd"] + freight, 2)
            bucket["profit_usd"] = round(bucket["profit_usd"] + profit, 2)
            bucket["cost_usd"] = round(bucket["cost_usd"] + cost, 2)
            bucket["containers"] += containers

            period_freight += freight
            period_profit += profit
            period_cost += cost
            period_approved_count += 1
            period_teu_count += containers

            lane_key = f"{row['origin']} -> {row['destination']}"
            if lane_key not in lane_map:
                lane_map[lane_key] = {
                    "lane": lane_key,
                    "origin": row["origin"],
                    "destination": row["destination"],
                    "freight_usd": 0.0,
                    "profit_usd": 0.0,
                    "bookings_count": 0,
                    "containers": 0,
                }
            lane_map[lane_key]["freight_usd"] = round(lane_map[lane_key]["freight_usd"] + freight, 2)
            lane_map[lane_key]["profit_usd"] = round(lane_map[lane_key]["profit_usd"] + profit, 2)
            lane_map[lane_key]["bookings_count"] += 1
            lane_map[lane_key]["containers"] += containers

            cargo_key = (row["cargo_type"] or "Dry Container (General)").strip()
            if cargo_key not in cargo_map:
                cargo_map[cargo_key] = {
                    "cargo_type": cargo_key,
                    "freight_usd": 0.0,
                    "profit_usd": 0.0,
                    "bookings_count": 0,
                    "containers": 0,
                }
            cargo_map[cargo_key]["freight_usd"] = round(cargo_map[cargo_key]["freight_usd"] + freight, 2)
            cargo_map[cargo_key]["profit_usd"] = round(cargo_map[cargo_key]["profit_usd"] + profit, 2)
            cargo_map[cargo_key]["bookings_count"] += 1
            cargo_map[cargo_key]["containers"] += containers

            norm_stage = normalize_milestone_name(d_status, booking_status=b_status)
            dispatch_counts[norm_stage] = dispatch_counts.get(norm_stage, 0) + 1
        elif b_status_norm == "Pending":
            bucket["pending_count"] += 1
        elif b_status_norm == "Cancelled":
            bucket["cancelled_count"] += 1

    # Build contiguous daily timeline for smooth charting
    if norm_range == "7d":
        start_date = today - timedelta(days=6)
    elif norm_range == "30d":
        start_date = today - timedelta(days=29)
    else:
        start_date = earliest_date if earliest_date else (today - timedelta(days=6))
        if (today - start_date).days > 45:
            start_date = today - timedelta(days=45)

    daily_series: List[Dict[str, Any]] = []
    cur_date = start_date
    while cur_date <= today:
        d_iso = cur_date.strftime("%Y-%m-%d")
        if d_iso in daily_map:
            daily_series.append(daily_map[d_iso])
        else:
            daily_series.append({
                "date": d_iso,
                "label": cur_date.strftime("%d %b"),
                "short_label": cur_date.strftime("%b %d"),
                "freight_usd": 0.0,
                "profit_usd": 0.0,
                "cost_usd": 0.0,
                "bookings_count": 0,
                "approved_count": 0,
                "pending_count": 0,
                "cancelled_count": 0,
                "containers": 0,
            })
        cur_date += timedelta(days=1)

    top_lanes = sorted(
        lane_map.values(),
        key=lambda x: (x["freight_usd"], x["bookings_count"]),
        reverse=True
    )[:6]

    cargo_mix_raw = sorted(
        cargo_map.values(),
        key=lambda x: (x["freight_usd"], x["containers"]),
        reverse=True
    )
    cargo_total_freight = sum(c["freight_usd"] for c in cargo_mix_raw) or 1.0
    cargo_mix = [
        {
            **c,
            "share_percent": round((c["freight_usd"] / cargo_total_freight) * 100, 1)
        }
        for c in cargo_mix_raw
    ]

    status_breakdown = [
        {
            "status": k,
            "count": v["count"],
            "freight_usd": round(v["freight_usd"], 2)
        }
        for k, v in status_counts.items()
    ]

    dispatch_breakdown = [
        {"stage": k, "count": v}
        for k, v in sorted(dispatch_counts.items(), key=lambda item: item[1], reverse=True)
    ]

    all_time_margin_pct = round((all_time_profit / all_time_freight) * 100, 2) if all_time_freight > 0 else 0.0
    period_margin_pct = round((period_profit / period_freight) * 100, 2) if period_freight > 0 else 0.0

    return {
        "range": norm_range,
        "summary": {
            "all_time_freight_usd": round(all_time_freight, 2),
            "all_time_profit_usd": round(all_time_profit, 2),
            "all_time_cost_usd": round(all_time_cost, 2),
            "all_time_approved_count": all_time_approved_count,
            "all_time_teu": all_time_teu,
            "avg_margin_percent": all_time_margin_pct,
            "period_freight_usd": round(period_freight, 2),
            "period_profit_usd": round(period_profit, 2),
            "period_cost_usd": round(period_cost, 2),
            "period_margin_percent": period_margin_pct,
            "period_bookings_count": period_bookings_count,
            "period_approved_count": period_approved_count,
            "period_teu_count": period_teu_count,
            "pending_freight_usd": round(pending_freight, 2),
            "cancelled_freight_usd": round(cancelled_freight, 2),
        },
        "daily_series": daily_series,
        "status_breakdown": status_breakdown,
        "dispatch_breakdown": dispatch_breakdown,
        "top_trade_lanes": top_lanes,
        "cargo_mix": cargo_mix,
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

    if sl in ["quotation revised by broker", "quotation revised by admin", "broker revision proposed", "admin revision proposed", "revision proposed"]:
        return "Quotation Revised by Admin"
    if sl in ["revision accepted by customer", "customer accepted revision"]:
        return "Revision Accepted by Customer"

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
    if is_cancelled or is_rejected:
        # Derive highest actually reached stage from recorded tracking events before cancellation/rejection
        for idx, st_name in enumerate(stages):
            if st_name in completed_map:
                curr_idx = idx
            elif st_name == "Transshipment Completed" and any(se in completed_map for se in TRANSSHIPMENT_SUB_EVENTS):
                curr_idx = idx
                is_trans_sub = True
        if curr_idx == -1:
            curr_idx = 0
    elif current_milestone in stages:
        curr_idx = stages.index(current_milestone)
    elif is_trans_sub:
        curr_idx = stages.index("Transshipment Completed") if "Transshipment Completed" in stages else 4

    milestones_list = []
    for i, stage_name in enumerate(stages):
        location = get_milestone_location(stage_name, booking)

        # Handling for Transshipment Completed (Milestone 5 on transshipment routes)
        if stage_name == "Transshipment Completed":
            sub_events = []
            latest_sub_ts = None

            # Sub-event index in TRANSSHIPMENT_SUB_EVENTS if currently in sub-events
            if is_cancelled or is_rejected:
                recorded_sub_indices = [idx for idx, sn in enumerate(TRANSSHIPMENT_SUB_EVENTS) if sn in completed_map]
                curr_sub_idx = max(recorded_sub_indices) if recorded_sub_indices else -1
            else:
                curr_sub_idx = TRANSSHIPMENT_SUB_EVENTS.index(current_milestone) if is_trans_sub else (-1 if curr_idx < i else 4)

            for s_idx, s_name in enumerate(TRANSSHIPMENT_SUB_EVENTS):
                s_evt = completed_map.get(s_name)
                s_location = get_milestone_location(s_name, booking)

                if (is_cancelled or is_rejected) and s_evt is None:
                    s_completed = False
                    s_ts = None
                elif s_evt is not None or (curr_idx > i) or (is_trans_sub and s_idx <= curr_sub_idx):
                    s_completed = True
                    s_ts = (s_evt.get("timestamp") or s_evt.get("created_at")) if s_evt else (booking.get("updated_at") or booking.get("created_at"))
                    latest_sub_ts = s_ts
                else:
                    s_completed = False
                    s_ts = None

                sub_events.append({
                    "name": s_name,
                    "is_completed": s_completed,
                    "status": "Completed" if s_completed else ("Cancelled" if is_cancelled else ("Rejected" if is_rejected else "Pending")),
                    "timestamp": s_ts,
                    "location": s_location,
                    "remarks": s_evt.get("remarks") if (s_evt and s_evt.get("updated_by") != "System") else None,
                    "updated_by": s_evt.get("updated_by") if s_evt else None
                })

            all_sub_completed = bool(sub_events) and all(se["is_completed"] for se in sub_events)

            # Check if an explicit "Transshipment Completed" event exists (or non-cancelled shipment already passed stage i)
            trans_completed_evt = completed_map.get("Transshipment Completed")
            if trans_completed_evt or (not is_cancelled and not is_rejected and curr_idx > i):
                all_sub_completed = True
                if trans_completed_evt:
                    latest_sub_ts = trans_completed_evt.get("timestamp") or latest_sub_ts

            is_completed = all_sub_completed
            is_current = (not is_cancelled and not is_rejected) and (curr_idx == i)
            if is_completed:
                status = "Completed"
            elif is_cancelled:
                status = "Cancelled"
            elif is_rejected:
                status = "Rejected"
            else:
                status = "Current" if (curr_idx == i or is_trans_sub) else "Pending"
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
            is_current = (not is_cancelled and not is_rejected) and (i == curr_idx)
            status = "Current" if is_current else "Completed"
            if evt:
                timestamp = evt.get("timestamp") or evt.get("created_at")
                raw_remarks = evt.get("remarks")
                # Filter out automatically generated system updates completely
                if raw_remarks and any(phrase in raw_remarks.lower() for phrase in [
                    "shipment booking request submitted", "awaiting administrator", "awaiting port administrator",
                    "booking approved by the port administrator", "booking approved by admin", "system update", "loaded container entered",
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

    if is_cancelled or is_rejected:
        completed_only = [m for m in milestones_list if m.get("is_completed")]
        if any(se in completed_map for se in TRANSSHIPMENT_SUB_EVENTS) and not any(m.get("name") == "Transshipment Completed" for m in completed_only):
            for m in milestones_list:
                if m.get("name") == "Transshipment Completed":
                    partial_subs = [se for se in (m.get("sub_events") or []) if se.get("is_completed")]
                    if partial_subs:
                        m_copy = dict(m)
                        m_copy["sub_events"] = partial_subs
                        completed_only.append(m_copy)
                    break

        terminal_name = "Cancelled" if is_cancelled else "Rejected"
        terminal_evt = completed_map.get("Booking Cancelled" if is_cancelled else "Booking Rejected")
        terminal_ts = (
            (terminal_evt.get("timestamp") or terminal_evt.get("created_at"))
            if terminal_evt else (booking.get("updated_at") or booking.get("created_at"))
        )
        terminal_remarks = terminal_evt.get("remarks") if terminal_evt else None
        completed_only.append({
            "stage_number": len(completed_only) + 1,
            "name": terminal_name,
            "status": terminal_name,
            "is_completed": False,
            "is_current": False,
            "is_terminal_error": True,
            "timestamp": terminal_ts,
            "location": "",
            "remarks": terminal_remarks,
            "updated_by": terminal_evt.get("updated_by") if terminal_evt else "System",
        })
        return completed_only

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
    """Create a new shipment booking with initial 'Pending' status, customs verification, and weather risk assessment."""
    conn = get_db_connection()
    cursor = conn.cursor()
    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    booking_id = generate_booking_id()

    w_risk = str(booking_data.get("weather_risk", "LOW") or "LOW").strip().upper()
    c_status = str(booking_data.get("customs_status", "NEEDS_REVIEW") or "NEEDS_REVIEW").strip().upper()
    doc_ver_status = str(booking_data.get("document_verification_status", "PENDING_UPLOAD") or "PENDING_UPLOAD").strip().upper()

    cursor.execute("""
        INSERT INTO bookings (
            booking_id, user_id, user_email, contact_email, route_id, origin, destination,
            cargo_desc, cargo_type, containers, cargo_weight_kg, shipper_name, contact_phone,
            pickup_address, delivery_address, pickup_date, current_status,
            booking_status, dispatch_status, document_verification_status, uses_pdf_verification,
            transit_days, distance_nm, transshipments, freight_usd, intermediate_port,
            hs_code, invoice_number, incoterm, customs_docs_json, customs_status,
            weather_risk, operating_cost_usd, profit_usd, margin_percent,
            created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        booking_id,
        user_id,
        user_email,
        (booking_data.get("contact_email") or user_email or "").strip(),
        booking_data.get("route_id", "R-GEN"),
        booking_data.get("origin", "").strip(),
        booking_data.get("destination", "").strip(),
        booking_data.get("cargo_desc", "").strip(),
        booking_data.get("cargo_type", "Standard Dry").strip(),
        max(1, int(booking_data.get("containers", 1))),
        float(booking_data["cargo_weight_kg"]) if booking_data.get("cargo_weight_kg") is not None else None,
        booking_data.get("shipper_name", "").strip(),
        booking_data.get("contact_phone", "").strip(),
        booking_data.get("pickup_address", "").strip(),
        booking_data.get("delivery_address", "").strip(),
        booking_data.get("pickup_date", "").strip(),
        "Pending Approval",
        "Pending",
        "Pending Approval",
        doc_ver_status,
        int(booking_data.get("transit_days", 0)),
        int(booking_data.get("distance_nm", 0)),
        int(booking_data.get("transshipments", 0)),
        float(booking_data.get("freight_usd", 0.0)),
        booking_data.get("intermediate_port", "").strip(),
        str(booking_data.get("hs_code", "") or "").strip(),
        str(booking_data.get("invoice_number", "") or "").strip(),
        str(booking_data.get("incoterm", "CIF") or "CIF").strip().upper(),
        str(booking_data.get("customs_docs_json", "{}") or "{}"),
        c_status,
        w_risk,
        booking_data.get("operating_cost_usd"),
        booking_data.get("profit_usd"),
        booking_data.get("margin_percent"),
        now_iso,
        now_iso
    ))

    # Initialize default document tracking slots for the booking
    default_doc_types = [
        "commercial_invoice",
        "packing_list",
        "certificate_of_origin",
        "bill_of_lading",
    ]
    for d_type in default_doc_types:
        cursor.execute("""
            INSERT INTO shipment_documents (
                booking_id, user_id, document_type, version, is_latest,
                screening_status, admin_status, created_at
            )
            VALUES (?, ?, ?, 0, 1, 'NOT_UPLOADED', 'NOT_UPLOADED', ?)
        """, (booking_id, user_id, d_type, now_iso))

    alert_notes = []
    if w_risk == "HIGH":
        alert_notes.append("High Weather Risk route flagged for admin re-routing review")
    if c_status in ("WARNING", "RESTRICTED", "NEEDS_REVIEW", "NEEDS REVIEW"):
        alert_notes.append(f"Customs screening status: {c_status}")
    submit_remark = (
        "; ".join(alert_notes) + "."
        if alert_notes
        else "Shipment booking request submitted and awaiting document verification & admin review."
    )

    # Record first tracking timeline event: "Booking Request Submitted"
    cursor.execute("""
        INSERT INTO shipment_tracking_events (
            booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        booking_id,
        "Booking Request Submitted",
        submit_remark,
        booking_data.get("intermediate_port", "").strip(),
        "System",
        now_iso,
        now_iso,
        "system"
    ))

    _sync_booking_document_status(booking_id.strip().upper(), conn=conn, cursor=cursor)
    conn.commit()
    conn.close()
    return get_booking_by_id(booking_id)


def revise_booking_by_admin(
    booking_id: str,
    admin_name: str = "Administrator",
    new_route: Optional[Dict[str, Any]] = None,
    new_freight_usd: Optional[float] = None,
    new_operating_cost_usd: Optional[float] = None,
    new_profit_usd: Optional[float] = None,
    new_margin_percent: Optional[float] = None,
    new_weather_risk: Optional[str] = None,
    new_customs_status: Optional[str] = None,
    remarks: str = "",
    action: str = "send_for_review",
) -> Optional[Dict[str, Any]]:
    """
    Allow administrator to revise a booking's route, final freight price, and profit margin,
    and either send it for customer review ('Revision Proposed') or approve immediately ('Approved').
    """
    conn = get_db_connection()
    cursor = conn.cursor()
    b_id = booking_id.strip().upper()
    cursor.execute("SELECT * FROM bookings WHERE UPPER(booking_id) = ?", (b_id,))
    booking = cursor.fetchone()
    if not booking:
        conn.close()
        return None

    curr_status = (booking["booking_status"] or "").strip()
    if curr_status not in ("Pending", "Revision Proposed"):
        conn.close()
        return None

    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    prev_route_id = booking["previous_route_id"] or booking["route_id"]
    prev_freight = booking["previous_freight_usd"] if booking["previous_freight_usd"] is not None else booking["freight_usd"]

    upd_route_id = (new_route.get("route_id") if new_route else None) or booking["route_id"]
    upd_transit = int(new_route.get("transit_days", booking["transit_days"]) if new_route else booking["transit_days"])
    upd_dist = int(new_route.get("distance_nm", booking["distance_nm"]) if new_route else booking["distance_nm"])
    upd_trans = int(new_route.get("transshipments", booking["transshipments"]) if new_route else booking["transshipments"])
    upd_inter = str(new_route.get("intermediate_port", booking["intermediate_port"] or "") if new_route else (booking["intermediate_port"] or "")).strip()

    final_freight = round(float(new_freight_usd if new_freight_usd is not None else booking["freight_usd"]), 2)
    final_cost = round(float(new_operating_cost_usd), 2) if new_operating_cost_usd is not None else booking["operating_cost_usd"]
    final_profit = round(float(new_profit_usd), 2) if new_profit_usd is not None else (
        round(final_freight - final_cost, 2) if final_cost is not None else booking["profit_usd"]
    )
    final_margin = round(float(new_margin_percent), 2) if new_margin_percent is not None else (
        round((final_profit / final_freight) * 100, 2) if (final_profit is not None and final_freight > 0) else booking["margin_percent"]
    )
    final_w_risk = str(new_weather_risk or booking["weather_risk"] or "LOW").strip().upper()
    final_c_status = str(new_customs_status or booking["customs_status"] or "VALID").strip().upper()
    clean_remarks = remarks.strip() if remarks and remarks.strip() else "Admin adjusted commercial pricing & corridor routing."

    approve_now = (action or "").strip().lower() == "approve_now"
    if approve_now:
        next_b_status = "Approved"
        next_d_status = "Booking Confirmed"
        next_c_status = "Booking Confirmed"
        next_review_status = "Approved by Admin"
        evt_status = "Booking Confirmed"
        evt_remarks = f"Admin revised & approved booking (Total: ${final_freight:,.2f} USD). Note: {clean_remarks}"
    else:
        next_b_status = "Revision Proposed"
        next_d_status = "Admin Revision Proposed"
        next_c_status = "Revision Proposed"
        next_review_status = "Pending Customer Review"
        evt_status = "Quotation Revised by Admin"
        route_note = f"Corridor updated ({upd_transit}d, Weather Risk: {final_w_risk}). " if upd_route_id != booking["route_id"] else ""
        evt_remarks = f"{route_note}Revised total quotation: ${final_freight:,.2f} USD. {clean_remarks}"

    cursor.execute("""
        UPDATE bookings
        SET route_id = ?,
            transit_days = ?,
            distance_nm = ?,
            transshipments = ?,
            intermediate_port = ?,
            freight_usd = ?,
            operating_cost_usd = ?,
            profit_usd = ?,
            margin_percent = ?,
            weather_risk = ?,
            customs_status = ?,
            admin_review_notes = ?,
            previous_route_id = ?,
            previous_freight_usd = ?,
            revised_by_admin = 1,
            user_review_status = ?,
            booking_status = ?,
            dispatch_status = ?,
            current_status = ?,
            updated_at = ?
        WHERE UPPER(booking_id) = ?
    """, (
        upd_route_id,
        upd_transit,
        upd_dist,
        upd_trans,
        upd_inter,
        final_freight,
        final_cost,
        final_profit,
        final_margin,
        final_w_risk,
        final_c_status,
        clean_remarks,
        prev_route_id,
        prev_freight,
        next_review_status,
        next_b_status,
        next_d_status,
        next_c_status,
        now_iso,
        b_id,
    ))

    cursor.execute("""
        INSERT INTO shipment_tracking_events (
            booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        b_id,
        evt_status,
        evt_remarks,
        upd_inter,
        admin_name,
        now_iso,
        now_iso,
        "admin",
    ))

    conn.commit()
    conn.close()
    return get_booking_by_id(b_id)


def respond_to_booking_revision(
    booking_id: str,
    decision: str,
    customer_name: str = "Shipper",
    remarks: str = "",
) -> Optional[Dict[str, Any]]:
    """
    Shipper accepts or declines an admin-proposed route & price revision.
    Accept returns the booking to 'Pending' ('Customer Accepted Revision') for final admin approval.
    Decline cancels the booking cleanly.
    """
    conn = get_db_connection()
    cursor = conn.cursor()
    b_id = booking_id.strip().upper()
    cursor.execute("SELECT * FROM bookings WHERE UPPER(booking_id) = ?", (b_id,))
    booking = cursor.fetchone()
    if not booking:
        conn.close()
        return None

    if (booking["booking_status"] or "").strip() != "Revision Proposed":
        conn.close()
        return None

    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    norm_dec = (decision or "").strip().lower()
    clean_note = remarks.strip() if remarks and remarks.strip() else ""

    if norm_dec == "accept":
        cursor.execute("""
            UPDATE bookings
            SET booking_status = 'Pending',
                dispatch_status = 'Customer Accepted Revision',
                current_status = 'Pending Approval',
                user_review_status = 'Accepted by Customer',
                updated_at = ?
            WHERE UPPER(booking_id) = ?
        """, (now_iso, b_id))
        evt_status = "Revision Accepted by Customer"
        evt_remarks = (
            f"{customer_name} accepted the revised quotation (${float(booking['freight_usd']):,.2f} USD). Ready for final administrator approval."
            + (f" Note: {clean_note}" if clean_note else "")
        )
        remark_type = "shipper"
    else:
        reason = clean_note or "Shipper declined the revised route/quotation offer."
        cursor.execute("""
            UPDATE bookings
            SET booking_status = 'Cancelled',
                dispatch_status = 'Cancelled by Shipper',
                current_status = 'Cancelled',
                user_review_status = 'Declined by Customer',
                updated_at = ?
            WHERE UPPER(booking_id) = ?
        """, (now_iso, b_id))
        evt_status = "Booking Cancelled"
        evt_remarks = f"Revised quotation declined by {customer_name}. Reason: {reason}"
        remark_type = "shipper"

    cursor.execute("""
        INSERT INTO shipment_tracking_events (
            booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        b_id,
        evt_status,
        evt_remarks,
        booking["intermediate_port"] or "",
        customer_name,
        now_iso,
        now_iso,
        remark_type,
    ))

    _sync_booking_document_status(b_id, conn=conn, cursor=cursor)
    conn.commit()
    conn.close()
    return get_booking_by_id(b_id)


def approve_booking(booking_id: str, admin_name: str = "Administrator") -> Optional[Dict[str, Any]]:
    """Approve a pending or customer-accepted shipment booking."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM bookings WHERE UPPER(booking_id) = ?", (booking_id.strip().upper(),))
    booking = cursor.fetchone()
    if not booking:
        conn.close()
        return None

    if booking["booking_status"] not in ("Pending", "Revision Proposed"):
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
        "Booking approved by Admin.",
        booking["intermediate_port"] or "",
        admin_name,
        now_iso,
        now_iso,
        "system"
    ))

    _sync_booking_document_status(booking_id.strip().upper(), conn=conn, cursor=cursor)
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

    remarks = f"Booking request rejected by Admin. Reason: {clean_reason}"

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

    _sync_booking_document_status(booking_id.strip().upper(), conn=conn, cursor=cursor)
    conn.commit()
    conn.close()
    return get_booking_by_id(booking_id)


def get_pending_bookings() -> List[Dict[str, Any]]:
    """Retrieve all bookings awaiting administrator approval or broker revision confirmation."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM bookings
        WHERE LOWER(booking_status) IN ('pending', 'revision proposed')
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
    d["uses_pdf_verification"] = bool(d.get("uses_pdf_verification"))
    return d


def get_user_bookings(user_id: int) -> List[Dict[str, Any]]:
    """Retrieve all bookings created by a specific user with milestone completion counts."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM bookings
        WHERE user_id = ?
        ORDER BY id DESC
    """, (user_id,))
    rows = cursor.fetchall()

    # Batch-fetch tracking events for this user's bookings
    events_by_booking: Dict[str, List[Dict[str, Any]]] = {}
    if rows:
        cursor.execute("""
            SELECT e.* FROM shipment_tracking_events e
            INNER JOIN bookings b ON UPPER(e.booking_id) = UPPER(b.booking_id)
            WHERE b.user_id = ?
            ORDER BY e.id ASC
        """, (user_id,))
        for erow in cursor.fetchall():
            ed = dict(erow)
            bid = (ed.get("booking_id") or "").strip().upper()
            events_by_booking.setdefault(bid, []).append(ed)

    conn.close()
    result = []
    for r in rows:
        d = dict(r)
        raw_dispatch = (d.get("dispatch_status") or "").strip()
        bid = (d.get("booking_id") or "").strip().upper()
        evts = events_by_booking.get(bid, [])
        d["dispatch_status"] = normalize_milestone_name(raw_dispatch, "", d.get("booking_status", ""))
        d["current_status"] = normalize_milestone_name(d.get("current_status", ""), "", d.get("booking_status", ""))

        b_status_low = (d.get("booking_status") or "").strip().lower()
        if b_status_low == "cancelled" or "cancel" in raw_dispatch.lower():
            cancel_evt = next(
                (e for e in reversed(evts) if "cancel" in (e.get("status") or "").lower()),
                None,
            )
            evt_type = (cancel_evt.get("remark_type") or "").strip().lower() if cancel_evt else ""
            evt_by = (cancel_evt.get("updated_by") or "").strip().lower() if cancel_evt else ""
            if (
                "administrator" in raw_dispatch.lower()
                or evt_type == "admin"
                or evt_by in ("admin", "administrator")
            ):
                d["cancelled_by_role"] = "admin"
                d["cancellation_label"] = "Booking Cancelled by Admin"
            else:
                d["cancelled_by_role"] = "user"
                d["cancellation_label"] = "Booking Cancelled by You"

        structured = build_structured_milestones(d, evts)
        d["completed_milestones"] = sum(1 for m in structured if m.get("is_completed"))
        d["total_milestones"] = len(structured)
        d["uses_pdf_verification"] = bool(d.get("uses_pdf_verification"))
        d["document_summary"] = get_booking_document_summary(bid, d) if d["uses_pdf_verification"] else None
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

    query += " ORDER BY created_at DESC, id DESC"
    cursor.execute(query, params)
    rows = cursor.fetchall()
    conn.close()

    result = []
    for r in rows:
        d = dict(r)
        d["dispatch_status"] = normalize_milestone_name(d.get("dispatch_status", ""), "", d.get("booking_status", ""))
        d["current_status"] = normalize_milestone_name(d.get("current_status", ""), "", d.get("booking_status", ""))
        d["uses_pdf_verification"] = bool(d.get("uses_pdf_verification"))
        d["document_summary"] = get_booking_document_summary(d.get("booking_id", ""), d) if d["uses_pdf_verification"] else None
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

    _sync_booking_document_status(booking_id.strip().upper(), conn=conn, cursor=cursor)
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

    _sync_booking_document_status(b_id, conn=conn, cursor=cursor)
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


# ==============================================================================
# USER QUOTATION HISTORY & NOTIFICATIONS
# ==============================================================================

def _generate_quotation_ref(cursor) -> str:
    year = datetime.utcnow().strftime("%Y")
    for _ in range(15):
        rand_num = random.randint(100000, 999999)
        qref = f"QT-{year}-{rand_num}"
        cursor.execute("SELECT id FROM user_quotations WHERE quotation_ref = ?", (qref,))
        if not cursor.fetchone():
            return qref
    return f"QT-{year}-{int(datetime.utcnow().timestamp()) % 1000000:06d}"


def save_user_quotation(
    user_id: int,
    origin: str,
    destination: str,
    cargo_type: str,
    containers: int,
    result: Dict[str, Any],
    created_at: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    """Save a customer-facing quotation snapshot for My Quotations & PDF export."""
    rec = result.get("recommended_route") or {}
    pricing = result.get("pricing") or rec.get("pricing") or {}
    quotation = result.get("quotation") or rec.get("quotation") or {}
    if not rec or not quotation:
        return None

    conn = get_db_connection()
    cursor = conn.cursor()
    qref = _generate_quotation_ref(cursor)
    now_iso = created_at or datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")

    cursor.execute("""
        INSERT INTO user_quotations (
            quotation_ref, user_id, route_id, origin, destination, route_type,
            cargo_type, containers, transit_days, distance_nm, transshipments,
            intermediate_port, base_freight_usd, fuel_surcharge_usd,
            port_charge_usd, risk_surcharge_usd, commercial_service_charge_usd,
            price_per_container_usd, total_quotation_usd, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        qref,
        user_id,
        str(rec.get("route_id", pricing.get("route_id", "R-GEN"))),
        origin.strip(),
        destination.strip(),
        str(rec.get("route_type", "Direct")),
        cargo_type.strip(),
        max(1, int(containers)),
        int(rec.get("transit_days", 0) or 0),
        int(rec.get("distance_nm", 0) or 0),
        int(rec.get("transshipments", 0) or 0),
        str(rec.get("intermediate_port", "") or "").strip(),
        float(pricing.get("base_freight_usd", rec.get("base_freight_usd", 0.0)) or 0.0),
        float(pricing.get("fuel_surcharge_usd", 0.0) or 0.0),
        float(pricing.get("port_charge_usd", 0.0) or 0.0),
        float(pricing.get("risk_surcharge_usd", 0.0) or 0.0),
        float(pricing.get("commercial_service_charge_usd", 0.0) or 0.0),
        float(quotation.get("price_per_container_usd", 0.0) or 0.0),
        float(quotation.get("total_quotation_usd", 0.0) or 0.0),
        now_iso
    ))
    new_id = cursor.lastrowid
    conn.commit()
    cursor.execute("SELECT * FROM user_quotations WHERE id = ?", (new_id,))
    row = cursor.fetchone()
    conn.close()
    return dict(row) if row else None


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


def get_user_quotations(user_id: int, limit: int = 50) -> List[Dict[str, Any]]:
    """Return customer-facing quotation history for a user, enriched with Admin approval date."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM user_quotations
        WHERE user_id = ?
        ORDER BY id DESC LIMIT ?
    """, (user_id, limit))
    rows = [dict(r) for r in cursor.fetchall()]

    # Fetch user's approved bookings and their Admin 'Booking Confirmed' timestamps
    cursor.execute("""
        SELECT
            b.booking_id,
            b.route_id,
            b.origin,
            b.destination,
            b.containers,
            b.updated_at,
            (
                SELECT COALESCE(e.timestamp, e.created_at)
                FROM shipment_tracking_events e
                WHERE UPPER(e.booking_id) = UPPER(b.booking_id)
                  AND LOWER(e.status) IN ('booking confirmed', 'booking approved', 'approved')
                ORDER BY e.id ASC
                LIMIT 1
            ) AS confirmed_ts
        FROM bookings b
        WHERE b.user_id = ?
          AND LOWER(b.booking_status) = 'approved'
        ORDER BY b.id DESC
    """, (user_id,))
    approved_bookings = [dict(r) for r in cursor.fetchall()]
    conn.close()

    for q in rows:
        q_route = (q.get("route_id") or "").strip().upper()
        q_orig = (q.get("origin") or "").strip().lower()
        q_dest = (q.get("destination") or "").strip().lower()
        q_cont = int(q.get("containers") or 1)

        matched = None
        for b in approved_bookings:
            if (
                (b.get("route_id") or "").strip().upper() == q_route
                and (b.get("origin") or "").strip().lower() == q_orig
                and (b.get("destination") or "").strip().lower() == q_dest
                and int(b.get("containers") or 1) == q_cont
            ):
                matched = b
                break

        if matched:
            q["approved_at"] = _to_utc_iso(matched.get("confirmed_ts") or matched.get("updated_at"))
            q["approved_booking_id"] = matched.get("booking_id")
        else:
            q["approved_at"] = None
            q["approved_booking_id"] = None

    return rows


def delete_user_quotation(user_id: int, quotation_id: int) -> bool:
    """Delete a saved quotation belonging to the user."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM user_quotations WHERE id = ? AND user_id = ?", (quotation_id, user_id))
    deleted = cursor.rowcount > 0
    conn.commit()
    conn.close()
    return deleted


def mark_user_quotations_backfilled(user_id: int) -> None:
    """Record that initial quotation history backfill from shipment_searches is complete."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("UPDATE users SET quotations_backfilled = 1 WHERE id = ?", (user_id,))
    conn.commit()
    conn.close()


def _clean_notification_remark(raw_remarks: Optional[str]) -> Optional[str]:
    if not raw_remarks:
        return None
    low = raw_remarks.lower()
    boilerplate = [
        "shipment booking request submitted", "awaiting administrator", "awaiting port administrator",
        "booking approved by the port administrator", "booking approved by admin", "system update", "loaded container entered",
        "container safely stowed", "vessel departed from", "vessel berthed at",
        "container discharged at", "container loaded onto", "connecting vessel departed",
        "container discharged from vessel", "container exited", "cargo safely delivered",
        "shipment status transitioned to", "booking submitted"
    ]
    if any(p in low for p in boilerplate):
        return None
    return raw_remarks.strip()


def get_user_notifications(user_id: int, limit: int = 60) -> Dict[str, Any]:
    """Build real-time booking, shipment milestone, and support-reply notifications."""
    conn = get_db_connection()
    cursor = conn.cursor()

    cursor.execute("SELECT email FROM users WHERE id = ?", (user_id,))
    u_row = cursor.fetchone()
    user_email = (u_row["email"] or "").strip().lower() if u_row else ""

    cursor.execute("""
        SELECT
            e.id AS event_id,
            e.booking_id,
            e.status,
            e.remarks,
            e.updated_by,
            e.timestamp,
            e.created_at,
            b.origin,
            b.destination,
            b.route_id,
            b.booking_status,
            b.containers,
            CASE WHEN r.event_key IS NOT NULL THEN 1 ELSE 0 END AS is_read
        FROM shipment_tracking_events e
        INNER JOIN bookings b ON UPPER(e.booking_id) = UPPER(b.booking_id)
        LEFT JOIN user_notification_reads r
            ON r.user_id = b.user_id AND r.event_key = ('evt-' || e.id)
        WHERE b.user_id = ?
        ORDER BY e.id DESC
        LIMIT ?
    """, (user_id, limit))
    rows = cursor.fetchall()

    cursor.execute("""
        SELECT
            c.*,
            CASE WHEN r.event_key IS NOT NULL THEN 1 ELSE 0 END AS is_read
        FROM contact_messages c
        LEFT JOIN user_notification_reads r
            ON r.user_id = ? AND r.event_key = ('inq-' || c.ticket_ref)
        WHERE (c.user_id = ? OR (? != '' AND LOWER(c.email) = ?))
          AND TRIM(COALESCE(c.admin_reply, '')) != ''
        ORDER BY c.id DESC
        LIMIT ?
    """, (user_id, user_id, user_email, user_email, limit))
    inq_rows = cursor.fetchall()
    conn.close()

    notifications = []
    for row in rows:
        d = dict(row)
        raw_status = (d.get("status") or "").strip()
        norm_status = normalize_milestone_name(raw_status, d.get("remarks") or "", d.get("booking_status") or "")
        low_status = norm_status.lower()
        is_doc_evt = any(k in low_status for k in ("document", "hs code"))
        if is_doc_evt or "cancel" in low_status or "reject" in low_status or "revis" in low_status or norm_status in ("Booking Request Submitted", "Booking Confirmed"):
            category = "booking"
        else:
            category = "shipment"

        is_read = bool(d.get("is_read"))
        note = _clean_notification_remark(d.get("remarks"))
        event_key = f"evt-{d['event_id']}"
        corridor = f"{d['origin']} -> {d['destination']}"
        if is_doc_evt:
            message = f"Consignment {d['booking_id']} ({corridor}): {norm_status}."
        else:
            message = f"Consignment {d['booking_id']} ({corridor}, {d['containers']} TEU) updated to: {norm_status}."

        notifications.append({
            "event_key": event_key,
            "booking_id": d["booking_id"],
            "route_id": d["route_id"],
            "origin": d["origin"],
            "destination": d["destination"],
            "title": norm_status,
            "message": message,
            "remarks": note,
            "category": category,
            "timestamp": _to_utc_iso(d.get("timestamp") or d.get("created_at")),
            "is_read": is_read,
        })

    for row in inq_rows:
        cm = dict(row)
        is_read = bool(cm.get("is_read"))
        notifications.append({
            "event_key": f"inq-{cm['ticket_ref']}",
            "ticket_ref": cm["ticket_ref"],
            "booking_id": None,
            "subject": cm.get("subject", "Support Inquiry"),
            "user_message": cm.get("message", ""),
            "admin_reply": cm.get("admin_reply", ""),
            "replied_by": cm.get("replied_by") or "Operations Desk",
            "title": f"Support Reply: {cm.get('subject', 'Inquiry')} ({cm['ticket_ref']})",
            "message": cm.get("admin_reply", ""),
            "remarks": None,
            "category": "support",
            "timestamp": _to_utc_iso(cm.get("replied_at") or cm.get("created_at")),
            "is_read": is_read,
        })

    notifications.sort(key=lambda item: str(item.get("timestamp") or ""), reverse=True)
    notifications = notifications[:limit]
    unread_count = sum(1 for item in notifications if not item.get("is_read"))

    return {
        "notifications": notifications,
        "unread_count": unread_count
    }


def mark_user_notifications_read(user_id: int, event_keys: Optional[List[str]] = None) -> int:
    """Mark specific or all user notifications as read. Returns remaining unread count."""
    conn = get_db_connection()
    cursor = conn.cursor()
    now_iso = datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")

    if event_keys:
        keys_to_mark = [str(k).strip() for k in event_keys if str(k).strip()]
    else:
        cursor.execute("SELECT email FROM users WHERE id = ?", (user_id,))
        u_row = cursor.fetchone()
        user_email = (u_row["email"] or "").strip().lower() if u_row else ""
        cursor.execute("""
            SELECT ('evt-' || e.id) AS event_key
            FROM shipment_tracking_events e
            INNER JOIN bookings b ON UPPER(e.booking_id) = UPPER(b.booking_id)
            WHERE b.user_id = ?
        """, (user_id,))
        keys_to_mark = [r["event_key"] for r in cursor.fetchall()]

        cursor.execute("""
            SELECT ('inq-' || ticket_ref) AS event_key
            FROM contact_messages
            WHERE (user_id = ? OR (? != '' AND LOWER(email) = ?))
              AND TRIM(COALESCE(admin_reply, '')) != ''
        """, (user_id, user_email, user_email))
        keys_to_mark.extend([r["event_key"] for r in cursor.fetchall()])

    for key in keys_to_mark:
        cursor.execute("""
            INSERT OR IGNORE INTO user_notification_reads (user_id, event_key, read_at)
            VALUES (?, ?, ?)
        """, (user_id, key, now_iso))

    conn.commit()
    conn.close()
    return get_user_notifications(user_id)["unread_count"]


def create_contact_message(
    full_name: str,
    email: str,
    subject: str,
    message: str,
    user_id: Optional[int] = None,
) -> Dict[str, Any]:
    """Persist a customer contact/freight inquiry into SQLite and return the saved ticket."""
    conn = get_db_connection()
    cursor = conn.cursor()
    now_iso = datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
    ticket_ref = f"INQ-{datetime.utcnow().year}-{random.randint(100000, 999999)}"
    while True:
        cursor.execute("SELECT 1 FROM contact_messages WHERE ticket_ref = ?", (ticket_ref,))
        if not cursor.fetchone():
            break
        ticket_ref = f"INQ-{datetime.utcnow().year}-{random.randint(100000, 999999)}"

    cursor.execute(
        """
        INSERT INTO contact_messages (ticket_ref, user_id, full_name, email, subject, message, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'Open', ?)
        """,
        (ticket_ref, user_id, full_name.strip(), email.strip(), subject.strip(), message.strip(), now_iso),
    )
    conn.commit()
    cursor.execute("SELECT * FROM contact_messages WHERE ticket_ref = ?", (ticket_ref,))
    row = cursor.fetchone()
    conn.close()
    return dict(row) if row else {
        "ticket_ref": ticket_ref,
        "full_name": full_name.strip(),
        "email": email.strip(),
        "subject": subject.strip(),
        "message": message.strip(),
        "status": "Open",
        "admin_reply": "",
        "replied_by": "",
        "replied_at": "",
        "created_at": now_iso,
    }


def list_contact_messages(status_filter: Optional[str] = None) -> Dict[str, Any]:
    """Admin helper: list customer contact inquiries newest-first plus open count."""
    conn = get_db_connection()
    cursor = conn.cursor()
    clean_filter = (status_filter or "").strip()
    if clean_filter and clean_filter.lower() != "all":
        cursor.execute(
            "SELECT * FROM contact_messages WHERE LOWER(status) = LOWER(?) ORDER BY id DESC",
            (clean_filter,),
        )
    else:
        cursor.execute("SELECT * FROM contact_messages ORDER BY id DESC")
    inquiries = [dict(r) for r in cursor.fetchall()]

    cursor.execute("SELECT COUNT(*) AS cnt FROM contact_messages WHERE LOWER(status) = 'open'")
    open_count = int(cursor.fetchone()["cnt"])
    conn.close()
    return {"inquiries": inquiries, "open_count": open_count, "total": len(inquiries)}


def get_contact_message_detail(ticket_ref: str) -> Optional[Dict[str, Any]]:
    """Return full contact inquiry with matched sender profile and quotations/bookings."""
    conn = get_db_connection()
    cursor = conn.cursor()
    clean_ref = ticket_ref.strip().upper()
    cursor.execute("SELECT * FROM contact_messages WHERE UPPER(ticket_ref) = ?", (clean_ref,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        return None
    inquiry = dict(row)

    # Resolve sender profile by user_id or email
    user_row = None
    if inquiry.get("user_id"):
        cursor.execute("""
            SELECT id, email, full_name, first_name, last_name, role, company, status, phone, address, country, created_at, last_login
            FROM users WHERE id = ?
        """, (inquiry["user_id"],))
        user_row = cursor.fetchone()
    if not user_row and inquiry.get("email"):
        cursor.execute("""
            SELECT id, email, full_name, first_name, last_name, role, company, status, phone, address, country, created_at, last_login
            FROM users WHERE LOWER(email) = LOWER(?)
        """, (inquiry["email"].strip(),))
        user_row = cursor.fetchone()

    user_profile = dict(user_row) if user_row else None

    # Fetch user's bookings/quotations
    uid = user_profile["id"] if user_profile else None
    email_match = (user_profile["email"] if user_profile else inquiry.get("email", "")).strip().lower()
    if uid:
        cursor.execute("""
            SELECT * FROM bookings
            WHERE user_id = ? OR (? != '' AND LOWER(user_email) = ?)
            ORDER BY id DESC
        """, (uid, email_match, email_match))
    else:
        cursor.execute("""
            SELECT * FROM bookings
            WHERE ? != '' AND LOWER(user_email) = ?
            ORDER BY id DESC
        """, (email_match, email_match))
    booking_rows = [dict(b) for b in cursor.fetchall()]
    conn.close()

    quotations = []
    for b in booking_rows:
        b_id = b.get("booking_id", "")
        cont = max(1, int(b.get("containers") or 1))
        total_usd = float(b.get("freight_usd") or 0.0)
        quotations.append({
            "quotation_ref": f"QT-{b_id.replace('BK-', '')}",
            "booking_id": b_id,
            "route_id": b.get("route_id", ""),
            "origin": b.get("origin", ""),
            "destination": b.get("destination", ""),
            "cargo_type": b.get("cargo_type", ""),
            "cargo_desc": b.get("cargo_desc", ""),
            "containers": cont,
            "transit_days": int(b.get("transit_days") or 0),
            "distance_nm": int(b.get("distance_nm") or 0),
            "transshipments": int(b.get("transshipments") or 0),
            "intermediate_port": b.get("intermediate_port") or "",
            "hs_code": b.get("hs_code") or "",
            "invoice_number": b.get("invoice_number") or "",
            "incoterm": b.get("incoterm") or "CIF",
            "weather_risk": b.get("weather_risk") or "LOW",
            "booking_status": b.get("booking_status") or "Pending",
            "dispatch_status": normalize_milestone_name(b.get("dispatch_status") or "", "", b.get("booking_status") or ""),
            "freight_usd": round(total_usd, 2),
            "price_per_container_usd": round(total_usd / cont, 2),
            "created_at": b.get("created_at"),
        })

    return {
        "inquiry": inquiry,
        "user_profile": user_profile,
        "quotations": quotations,
    }


def reply_contact_message(ticket_ref: str, reply_text: str, admin_name: str = "Admin") -> Optional[Dict[str, Any]]:
    """Save admin reply to a contact inquiry and clear user notification read state for fresh alert."""
    conn = get_db_connection()
    cursor = conn.cursor()
    clean_ref = ticket_ref.strip().upper()
    cursor.execute("SELECT * FROM contact_messages WHERE UPPER(ticket_ref) = ?", (clean_ref,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        return None

    now_iso = datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
    cursor.execute(
        """
        UPDATE contact_messages
        SET admin_reply = ?, replied_by = ?, replied_at = ?, status = 'Replied'
        WHERE UPPER(ticket_ref) = ?
        """,
        (reply_text.strip(), admin_name.strip() or "Admin", now_iso, clean_ref),
    )
    # If admin updates an existing reply, clear prior read receipt so user sees it as unread again
    cursor.execute("DELETE FROM user_notification_reads WHERE event_key = ?", (f"inq-{clean_ref}",))
    conn.commit()
    cursor.execute("SELECT * FROM contact_messages WHERE UPPER(ticket_ref) = ?", (clean_ref,))
    updated = cursor.fetchone()
    conn.close()
    return dict(updated) if updated else None


def get_user_contact_messages(user_id: int, email: str = "") -> List[Dict[str, Any]]:
    """List inquiries submitted by the authenticated user along with any admin replies."""
    conn = get_db_connection()
    cursor = conn.cursor()
    clean_email = (email or "").strip().lower()
    cursor.execute(
        """
        SELECT * FROM contact_messages
        WHERE user_id = ? OR (? != '' AND LOWER(email) = ?)
        ORDER BY id DESC
        """,
        (user_id, clean_email, clean_email),
    )
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return rows


def delete_contact_message(ticket_ref: str) -> bool:
    """Delete a customer support inquiry by its ticket reference and clean up read markers."""
    clean_ref = (ticket_ref or "").strip().upper()
    if not clean_ref:
        return False
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(
        "DELETE FROM contact_messages WHERE UPPER(ticket_ref) = ?",
        (clean_ref,),
    )
    deleted = cursor.rowcount > 0
    if deleted:
        cursor.execute(
            "DELETE FROM user_notification_reads WHERE event_key = ?",
            (f"inq-{clean_ref}",),
        )
    conn.commit()
    conn.close()
    return deleted


def get_admin_user_full_details(user_id: int) -> Optional[Dict[str, Any]]:
    """Admin helper: return full user profile, saved quotations, bookings with tracking events, and support inquiries."""
    user = get_user_by_id(user_id)
    if not user:
        return None

    clean_email = (user.get("email") or "").strip().lower()
    user_profile = {
        "id": user.get("id"),
        "email": user.get("email") or "",
        "full_name": user.get("full_name") or "",
        "first_name": user.get("first_name") or "",
        "last_name": user.get("last_name") or "",
        "role": user.get("role") or "user",
        "company": user.get("company") or "",
        "status": user.get("status") or "Active",
        "phone": user.get("phone") or "",
        "address": user.get("address") or "",
        "country": user.get("country") or "",
        "created_at": _to_utc_iso(user.get("created_at")),
        "last_login": _to_utc_iso(user.get("last_login")),
    }

    quotations = get_user_quotations(user_id, limit=200)
    inquiries = get_user_contact_messages(user_id, clean_email)

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT * FROM bookings
        WHERE user_id = ? OR (? != '' AND LOWER(user_email) = ?)
        ORDER BY id DESC
        """,
        (user_id, clean_email, clean_email),
    )
    booking_rows = [dict(r) for r in cursor.fetchall()]

    events_by_booking: Dict[str, List[Dict[str, Any]]] = {}
    if booking_rows:
        cursor.execute(
            """
            SELECT e.* FROM shipment_tracking_events e
            INNER JOIN bookings b ON UPPER(e.booking_id) = UPPER(b.booking_id)
            WHERE b.user_id = ? OR (? != '' AND LOWER(b.user_email) = ?)
            ORDER BY e.id ASC
            """,
            (user_id, clean_email, clean_email),
        )
        for erow in cursor.fetchall():
            ed = dict(erow)
            bid = (ed.get("booking_id") or "").strip().upper()
            ed["timestamp"] = _to_utc_iso(ed.get("timestamp") or ed.get("created_at"))
            events_by_booking.setdefault(bid, []).append(ed)
    conn.close()

    enriched_bookings = []
    approved_cnt = 0
    pending_cnt = 0
    cancelled_cnt = 0
    total_freight_usd = 0.0

    for b in booking_rows:
        bid = (b.get("booking_id") or "").strip().upper()
        evts = events_by_booking.get(bid, [])
        raw_dispatch = (b.get("dispatch_status") or "").strip()
        b_status = (b.get("booking_status") or "Pending").strip()
        b_status_low = b_status.lower()

        b["dispatch_status"] = normalize_milestone_name(raw_dispatch, "", b_status)
        b["current_status"] = normalize_milestone_name(b.get("current_status") or "", "", b_status)
        b["created_at"] = _to_utc_iso(b.get("created_at"))
        b["updated_at"] = _to_utc_iso(b.get("updated_at"))

        structured = build_structured_milestones(b, evts)
        b["completed_milestones"] = sum(1 for m in structured if m.get("is_completed"))
        b["total_milestones"] = len(structured)
        b["uses_pdf_verification"] = bool(b.get("uses_pdf_verification"))
        b["tracking_history"] = evts

        if b_status_low == "approved":
            approved_cnt += 1
            total_freight_usd += float(b.get("freight_usd") or 0.0)
        elif b_status_low in ("pending", "revision proposed"):
            pending_cnt += 1
            total_freight_usd += float(b.get("freight_usd") or 0.0)
        elif b_status_low in ("cancelled", "rejected"):
            cancelled_cnt += 1

        if b_status_low == "cancelled" or "cancel" in raw_dispatch.lower():
            cancel_evt = next(
                (e for e in reversed(evts) if "cancel" in (e.get("status") or "").lower()),
                None,
            )
            evt_type = (cancel_evt.get("remark_type") or "").strip().lower() if cancel_evt else ""
            evt_by = (cancel_evt.get("updated_by") or "").strip().lower() if cancel_evt else ""
            if (
                "administrator" in raw_dispatch.lower()
                or evt_type == "admin"
                or evt_by in ("admin", "administrator")
            ):
                b["cancellation_label"] = "Booking Cancelled by Admin"
            else:
                b["cancellation_label"] = "Booking Cancelled by User"

        enriched_bookings.append(b)

    return {
        "user": user_profile,
        "quotations": quotations,
        "bookings": enriched_bookings,
        "inquiries": inquiries,
        "summary": {
            "total_bookings": len(enriched_bookings),
            "approved_bookings": approved_cnt,
            "pending_bookings": pending_cnt,
            "cancelled_bookings": cancelled_cnt,
            "total_quotations": len(quotations),
            "total_inquiries": len(inquiries),
            "total_freight_usd": round(total_freight_usd, 2),
        },
    }



# ==============================================================================
# SHIPMENT DOCUMENTS & ADMIN VERIFICATION WORKFLOW
# ==============================================================================

DOCUMENT_TYPE_META = {
    "commercial_invoice": {
        "document_type": "commercial_invoice",
        "label": "Commercial Invoice",
        "short_desc": "Sale invoice stating goods value and currency.",
        "later_stage": False,
    },
    "packing_list": {
        "document_type": "packing_list",
        "label": "Packing List",
        "short_desc": "Itemized list of packages, quantities, and weights.",
        "later_stage": False,
    },
    "certificate_of_origin": {
        "document_type": "certificate_of_origin",
        "label": "Certificate of Origin",
        "short_desc": "Origin certificate, if required for your cargo or route.",
        "later_stage": False,
    },
    "bill_of_lading": {
        "document_type": "bill_of_lading",
        "label": "Bill of Lading",
        "short_desc": "Carrier transport document, usually issued after booking.",
        "later_stage": True,
    },
}

VALID_DOCUMENT_TYPES = tuple(DOCUMENT_TYPE_META.keys())


def get_configurable_document_requirements(
    cargo_type: str = "",
    origin: str = "",
    destination: str = "",
    incoterm: str = "CIF",
    dispatch_status: str = "Pending Approval",
) -> Dict[str, Dict[str, Any]]:
    """
    Configure expected vs optional vs later-stage document requirements based on
    cargo type, trade lane, Incoterm, and shipment stage.
    Never blocks initial booking submission; informs screening & UI guidance.
    """
    ctype_low = str(cargo_type or "").strip().lower()
    inc = str(incoterm or "CIF").strip().upper()
    disp_low = str(dispatch_status or "").strip().lower()
    post_dispatch = any(
        k in disp_low for k in ("gate-in", "loaded", "departed", "transit", "transshipment", "arrived", "released", "delivered")
    )

    coo_expected = (
        any(k in ctype_low for k in ("reefer", "refrigerated", "electronics", "hazardous", "tank", "chemical", "food", "pharma"))
        or inc in ("DDP",)
        or (str(origin or "").strip().lower() != str(destination or "").strip().lower() and "india" in str(origin or "").lower())
    )

    return {
        "commercial_invoice": {
            **DOCUMENT_TYPE_META["commercial_invoice"],
            "requirement_level": "expected",
            "required_at_booking": False,
            "requirement_note": "Expected for administrative verification (upload PDF at booking or after submission).",
        },
        "packing_list": {
            **DOCUMENT_TYPE_META["packing_list"],
            "requirement_level": "expected",
            "required_at_booking": False,
            "requirement_note": "Expected to verify declared container count, quantities, and weight (kg).",
        },
        "certificate_of_origin": {
            **DOCUMENT_TYPE_META["certificate_of_origin"],
            "requirement_level": "expected" if coo_expected else "conditional",
            "required_at_booking": False,
            "requirement_note": (
                "Recommended for this cargo/lane; admin may mark Not Required if inapplicable."
                if coo_expected
                else "Conditional depending on destination customs; upload if available or admin can mark Not Required."
            ),
        },
        "bill_of_lading": {
            **DOCUMENT_TYPE_META["bill_of_lading"],
            "requirement_level": "expected" if post_dispatch else "later_stage",
            "required_at_booking": False,
            "requirement_note": (
                "Dispatch active — upload carrier-issued Bill of Lading PDF when received."
                if post_dispatch
                else "Later-stage document — typically uploaded after carrier booking & vessel gate-in."
            ),
        },
    }


def _parse_json_safe(raw: Optional[str], default: Any = None) -> Any:
    import json as _json
    if not raw:
        return default if default is not None else {}
    try:
        return _json.loads(raw)
    except Exception:
        return default if default is not None else {}


def ensure_booking_document_slots(booking_id: str, cursor=None, conn=None, force: bool = False) -> None:
    """Idempotently ensure all 4 document slots exist for bookings using PDF verification."""
    own_conn = cursor is None
    if own_conn:
        conn = get_db_connection()
        cursor = conn.cursor()

    clean_bid = str(booking_id or "").strip().upper()
    cursor.execute("SELECT user_id, COALESCE(uses_pdf_verification, 0) AS uses_pdf FROM bookings WHERE UPPER(booking_id) = ?", (clean_bid,))
    b_row = cursor.fetchone()
    if not b_row or (not force and not bool(b_row["uses_pdf"])):
        if own_conn:
            conn.close()
        return

    user_id = b_row["user_id"]
    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    cursor.execute(
        "SELECT DISTINCT document_type FROM shipment_documents WHERE UPPER(booking_id) = ?",
        (clean_bid,),
    )
    existing_types = {r["document_type"] for r in cursor.fetchall()}

    for d_type in VALID_DOCUMENT_TYPES:
        if d_type not in existing_types:
            cursor.execute("""
                INSERT INTO shipment_documents (
                    booking_id, user_id, document_type, version, is_latest,
                    screening_status, admin_status, created_at
                )
                VALUES (?, ?, ?, 0, 1, 'NOT_UPLOADED', 'NOT_UPLOADED', ?)
            """, (clean_bid, user_id, d_type, now_iso))

    if own_conn:
        conn.commit()
        conn.close()


def _serialize_doc_row(row: Any) -> Dict[str, Any]:
    d = dict(row)
    d["screening_result"] = _parse_json_safe(d.get("screening_result_json"), {})
    d["uploaded_at"] = _to_utc_iso(d.get("uploaded_at"))
    d["reviewed_at"] = _to_utc_iso(d.get("reviewed_at"))
    d["created_at"] = _to_utc_iso(d.get("created_at"))
    meta = DOCUMENT_TYPE_META.get(d.get("document_type"), {})
    d["label"] = meta.get("label", str(d.get("document_type", "")).replace("_", " ").title())
    d["later_stage"] = bool(meta.get("later_stage", False))
    return d


def get_booking_documents(booking_id: str) -> Dict[str, Any]:
    """Return latest document records + full version history + requirements + progress tracker state."""
    clean_bid = str(booking_id or "").strip().upper()
    booking = get_booking_by_id(clean_bid)
    if not booking:
        return {"latest": [], "history_by_type": {}, "summary": {}}

    ensure_booking_document_slots(clean_bid)
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM shipment_documents
        WHERE UPPER(booking_id) = ?
        ORDER BY document_type ASC, version DESC, id DESC
    """, (clean_bid,))
    rows = [_serialize_doc_row(r) for r in cursor.fetchall()]
    conn.close()

    reqs = get_configurable_document_requirements(
        cargo_type=booking.get("cargo_type", ""),
        origin=booking.get("origin", ""),
        destination=booking.get("destination", ""),
        incoterm=booking.get("incoterm", "CIF"),
        dispatch_status=booking.get("dispatch_status", ""),
    )

    latest_map: Dict[str, Dict[str, Any]] = {}
    history_by_type: Dict[str, List[Dict[str, Any]]] = {dt: [] for dt in VALID_DOCUMENT_TYPES}

    for doc in rows:
        dt = doc["document_type"]
        if dt in history_by_type and doc.get("version", 0) > 0:
            history_by_type[dt].append(dict(doc))
        if doc.get("is_latest") and dt not in latest_map:
            latest_copy = dict(doc)
            latest_copy["requirement"] = reqs.get(dt, {})
            latest_copy["versions"] = []
            latest_map[dt] = latest_copy

    ordered_latest = []
    for dt in VALID_DOCUMENT_TYPES:
        item = latest_map.get(dt)
        if item:
            item["versions"] = history_by_type.get(dt, [])
            ordered_latest.append(item)

    summary = _compute_document_summary(ordered_latest, booking, reqs)
    return {
        "latest": ordered_latest,
        "history_by_type": history_by_type,
        "requirements": reqs,
        "summary": summary,
    }


def _compute_document_summary(
    latest_docs: List[Dict[str, Any]],
    booking: Dict[str, Any],
    reqs: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Compute separate document verification progress tracker & user action message.
    NEVER auto-approves booking_status.
    """
    if reqs is None:
        reqs = get_configurable_document_requirements(
            cargo_type=booking.get("cargo_type", ""),
            origin=booking.get("origin", ""),
            destination=booking.get("destination", ""),
            incoterm=booking.get("incoterm", "CIF"),
            dispatch_status=booking.get("dispatch_status", ""),
        )

    approved_labels = []
    rejected_items = []
    pending_review_labels = []
    missing_expected_labels = []
    not_required_labels = []
    uploaded_count = 0

    for doc in latest_docs:
        dt = doc.get("document_type")
        label = doc.get("label") or dt
        st = (doc.get("admin_status") or "NOT_UPLOADED").strip().upper()
        ver = int(doc.get("version") or 0)
        req_level = (reqs.get(dt) or {}).get("requirement_level", "conditional")
        is_later = bool((reqs.get(dt) or {}).get("later_stage", False))

        if ver > 0 and st not in ("NOT_UPLOADED",):
            uploaded_count += 1

        if st == "ADMIN_APPROVED":
            approved_labels.append(label)
        elif st == "NOT_REQUIRED":
            not_required_labels.append(label)
        elif st == "REJECTED":
            rejected_items.append({
                "document_type": dt,
                "label": label,
                "comment": doc.get("admin_comment") or "Correction requested by administrator.",
            })
        elif st in ("UPLOADED", "PROCESSING", "NEEDS_REVIEW"):
            pending_review_labels.append(label)
        elif st == "NOT_UPLOADED":
            if req_level == "expected" and not is_later:
                missing_expected_labels.append(label)

    # Compute overall document_verification_status
    pre_shipment_types = [dt for dt in VALID_DOCUMENT_TYPES if not (reqs.get(dt) or {}).get("later_stage")]
    pre_shipment_docs = [d for d in latest_docs if d.get("document_type") in pre_shipment_types]
    applicable_pre = [d for d in pre_shipment_docs if (d.get("admin_status") or "").upper() != "NOT_REQUIRED"]
    all_pre_approved = bool(applicable_pre) and all(
        (d.get("admin_status") or "").upper() == "ADMIN_APPROVED" for d in applicable_pre
    )
    all_pre_not_req = (len(applicable_pre) == 0)

    b_status = (booking.get("booking_status") or "Pending").strip()
    b_low = b_status.lower()

    if b_low == "cancelled":
        doc_ver_status = "CANCELLED"
        missing_expected_labels = []
    elif b_low == "rejected":
        doc_ver_status = "BOOKING_REJECTED"
        missing_expected_labels = []
    elif rejected_items:
        doc_ver_status = "ACTION_REQUIRED"
    elif all_pre_approved or (all_pre_not_req and (approved_labels or not_required_labels)):
        doc_ver_status = "DOCUMENTS_APPROVED"
    elif uploaded_count == 0:
        doc_ver_status = "PENDING_UPLOAD"
    elif pending_review_labels:
        doc_ver_status = "DOCUMENTS_UNDER_REVIEW"
    elif missing_expected_labels:
        doc_ver_status = "ACTION_REQUIRED"
    else:
        doc_ver_status = "DOCUMENTS_UNDER_REVIEW"

    # Tailored natural action message
    if b_low in ("cancelled", "rejected"):
        action_message = f"Booking is {b_low}. Document submissions and verification are closed."
    else:
        parts = ["Your booking request has been received."]
        if approved_labels:
            parts.append(f"{', '.join(approved_labels)} {'is' if len(approved_labels) == 1 else 'are'} approved.")
        if rejected_items:
            rej_desc = "; ".join(f"{r['label']} needs correction ({r['comment']})" for r in rejected_items)
            parts.append(f"{rej_desc}. Please upload a replacement PDF.")
        if missing_expected_labels and (uploaded_count > 0 or approved_labels or rejected_items):
            parts.append(f"Please upload {', '.join(missing_expected_labels)} when ready.")
        elif doc_ver_status == "PENDING_UPLOAD":
            if b_low == "approved":
                parts.append("No PDFs uploaded yet. Upload shipment documents (such as Bill of Lading) if requested.")
            else:
                parts.append("Upload available PDFs for review. Bill of Lading can be added later.")
        elif doc_ver_status == "DOCUMENTS_UNDER_REVIEW":
            parts.append(f"{', '.join(pending_review_labels)} {'is' if len(pending_review_labels) == 1 else 'are'} awaiting administrator review.")
        elif doc_ver_status == "DOCUMENTS_APPROVED":
            parts.append("All applicable documents passed platform review (not official customs clearance).")
        action_message = " ".join(parts)

    if b_low == "approved":
        booking_stage_label = "Booking Approved"
    elif b_low == "rejected":
        booking_stage_label = "Booking Rejected"
    elif b_low == "cancelled":
        booking_stage_label = "Booking Cancelled"
    else:
        booking_stage_label = "Pending Booking Decision"

    # 5-stage progress tracker states
    if b_low in ("cancelled", "rejected"):
        stages = [
            {"key": "submitted", "label": "Booking Submitted", "completed": True, "active": False},
            {"key": "under_review", "label": "Documents Under Review", "completed": uploaded_count > 0, "active": False},
            {"key": "action_required", "label": "Action Required", "completed": False, "active": False, "is_warning": False},
            {"key": "docs_approved", "label": "Documents Approved", "completed": False, "active": False},
            {"key": "booking_decision", "label": booking_stage_label, "completed": True, "active": True, "is_rejected": True},
        ]
    else:
        stages = [
            {"key": "submitted", "label": "Booking Submitted", "completed": True, "active": doc_ver_status == "PENDING_UPLOAD" and b_low == "pending"},
            {"key": "under_review", "label": "Documents Under Review", "completed": doc_ver_status in ("DOCUMENTS_UNDER_REVIEW", "DOCUMENTS_APPROVED") and uploaded_count > 0, "active": doc_ver_status == "DOCUMENTS_UNDER_REVIEW"},
            {"key": "action_required", "label": "Action Required", "completed": False, "active": doc_ver_status == "ACTION_REQUIRED", "is_warning": doc_ver_status == "ACTION_REQUIRED"},
            {"key": "docs_approved", "label": "Documents Approved", "completed": doc_ver_status == "DOCUMENTS_APPROVED", "active": doc_ver_status == "DOCUMENTS_APPROVED" and b_low == "pending"},
            {"key": "booking_decision", "label": "Booking Approved" if b_low == "approved" else ("Booking Rejected" if b_low == "rejected" else "Booking Approved / Rejected"), "completed": b_low in ("approved", "rejected"), "active": b_low in ("approved", "rejected"), "is_rejected": b_low == "rejected"},
        ]

    return {
        "document_verification_status": doc_ver_status,
        "booking_approval_status": b_status,
        "booking_stage_label": booking_stage_label,
        "uploaded_count": uploaded_count,
        "approved_count": len(approved_labels),
        "rejected_count": len(rejected_items),
        "under_review_count": len(pending_review_labels),
        "missing_expected_count": len(missing_expected_labels),
        "not_required_count": len(not_required_labels),
        "approved_documents": approved_labels,
        "rejected_documents": rejected_items,
        "under_review_documents": pending_review_labels,
        "missing_expected_documents": missing_expected_labels,
        "not_required_documents": not_required_labels,
        "action_message": action_message,
        "progress_stages": stages,
    }


def get_booking_document_summary(booking_id: str, booking_row: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Fast summary helper for booking lists without exposing binary file paths."""
    clean_bid = str(booking_id or "").strip().upper()
    booking = booking_row or get_booking_by_id(clean_bid)
    if not booking or not bool(booking.get("uses_pdf_verification")):
        return {}
    ensure_booking_document_slots(clean_bid)
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM shipment_documents
        WHERE UPPER(booking_id) = ? AND is_latest = 1
        ORDER BY document_type ASC, id DESC
    """, (clean_bid,))
    rows = [_serialize_doc_row(r) for r in cursor.fetchall()]
    conn.close()
    return _compute_document_summary(rows, booking)


def _sync_booking_document_status(booking_id: str, conn=None, cursor=None) -> str:
    """Recompute and persist bookings.document_verification_status independently of bookings.booking_status."""
    own_conn = cursor is None
    if own_conn:
        conn = get_db_connection()
        cursor = conn.cursor()

    clean_bid = str(booking_id or "").strip().upper()
    cursor.execute("SELECT * FROM bookings WHERE UPPER(booking_id) = ?", (clean_bid,))
    b_row = cursor.fetchone()
    if not b_row:
        if own_conn:
            conn.close()
        return "PENDING_UPLOAD"

    cursor.execute("""
        SELECT * FROM shipment_documents
        WHERE UPPER(booking_id) = ? AND is_latest = 1
    """, (clean_bid,))
    latest_rows = [_serialize_doc_row(r) for r in cursor.fetchall()]
    summary = _compute_document_summary(latest_rows, dict(b_row))
    new_ver_status = summary["document_verification_status"]
    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")

    cursor.execute("""
        UPDATE bookings
        SET document_verification_status = ?, updated_at = ?
        WHERE UPPER(booking_id) = ?
    """, (new_ver_status, now_iso, clean_bid))

    if own_conn:
        conn.commit()
        conn.close()
    return new_ver_status


def save_uploaded_shipment_document(
    booking_id: str,
    user_id: int,
    document_type: str,
    stored_filename: str,
    stored_relpath: str,
    original_filename: str,
    file_size_bytes: int,
    sha256_hash: str,
    screening_status: str,
    screening_result: Dict[str, Any],
    uploaded_by_name: str = "Shipper",
) -> Dict[str, Any]:
    """
    Record a new uploaded PDF version in shipment_documents.
    Preserves all previous versions & review comments (marks prior rows is_latest = 0).
    Sets admin_status = 'NEEDS_REVIEW' or 'UPLOADED' depending on CustomsAgent findings,
    never setting ADMIN_APPROVED automatically.
    """
    import json as _json
    clean_bid = str(booking_id or "").strip().upper()
    clean_type = str(document_type or "").strip().lower()
    ensure_booking_document_slots(clean_bid, force=True)

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("UPDATE bookings SET uses_pdf_verification = 1 WHERE UPPER(booking_id) = ?", (clean_bid,))
    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")

    cursor.execute("""
        SELECT COALESCE(MAX(version), 0) AS max_ver
        FROM shipment_documents
        WHERE UPPER(booking_id) = ? AND document_type = ?
    """, (clean_bid, clean_type))
    max_ver = int(cursor.fetchone()["max_ver"] or 0)
    next_ver = max_ver + 1

    # Check if replacing a rejected version for audit notification
    cursor.execute("""
        SELECT admin_status FROM shipment_documents
        WHERE UPPER(booking_id) = ? AND document_type = ? AND is_latest = 1
        ORDER BY id DESC LIMIT 1
    """, (clean_bid, clean_type))
    prev_row = cursor.fetchone()
    was_rejected = prev_row and (prev_row["admin_status"] or "").upper() == "REJECTED"

    # Archive previous versions (do NOT overwrite or delete prior rows)
    cursor.execute("""
        UPDATE shipment_documents
        SET is_latest = 0
        WHERE UPPER(booking_id) = ? AND document_type = ?
    """, (clean_bid, clean_type))

    norm_screen = (screening_status or "UPLOADED").strip().upper()
    initial_admin_status = "NEEDS_REVIEW" if norm_screen == "NEEDS_REVIEW" else "UPLOADED"

    cursor.execute("""
        INSERT INTO shipment_documents (
            booking_id, user_id, document_type, version, is_latest,
            stored_filename, stored_relpath, original_filename,
            file_size_bytes, sha256_hash, uploaded_at,
            screening_status, screening_result_json,
            admin_status, admin_comment, created_at
        )
        VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
    """, (
        clean_bid,
        user_id,
        clean_type,
        next_ver,
        stored_filename,
        stored_relpath,
        original_filename,
        int(file_size_bytes),
        sha256_hash,
        now_iso,
        norm_screen,
        _json.dumps(screening_result or {}),
        initial_admin_status,
        now_iso,
    ))
    new_doc_id = cursor.lastrowid

    label = DOCUMENT_TYPE_META.get(clean_type, {}).get("label", clean_type)
    if next_ver > 1 or was_rejected:
        evt_title = f"Replacement Document Uploaded: {label} (v{next_ver})"
        evt_msg = f"{uploaded_by_name} uploaded corrected {label} PDF ({original_filename}, v{next_ver}) for admin verification."
        cursor.execute("""
            INSERT INTO shipment_tracking_events (
                booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
            )
            VALUES (?, ?, ?, '', ?, ?, ?, 'shipper')
        """, (clean_bid, evt_title, evt_msg, uploaded_by_name, now_iso, now_iso))

    _sync_booking_document_status(clean_bid, conn=conn, cursor=cursor)
    conn.commit()
    cursor.execute("SELECT * FROM shipment_documents WHERE id = ?", (new_doc_id,))
    saved = _serialize_doc_row(cursor.fetchone())
    conn.close()
    return saved


def get_document_by_id(document_id: int) -> Optional[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM shipment_documents WHERE id = ?", (int(document_id),))
    row = cursor.fetchone()
    conn.close()
    return _serialize_doc_row(row) if row else None


def review_shipment_document(
    document_id: int,
    decision: str,
    comment: str,
    reviewer_id: int,
    reviewer_name: str,
) -> Optional[Dict[str, Any]]:
    """
    Administrator decision on a document slot:
    - APPROVE -> admin_status = 'ADMIN_APPROVED'
    - REJECT / REQUEST_UPDATE -> admin_status = 'REJECTED' (requires non-empty comment)
    - NOT_REQUIRED -> admin_status = 'NOT_REQUIRED'
    Maintains reviewer_id, reviewer_name, reviewed_at, and notifies the user.
    NEVER alters bookings.booking_status.
    """
    dec = str(decision or "").strip().upper()
    dec_map = {
        "APPROVE": "ADMIN_APPROVED",
        "ADMIN_APPROVED": "ADMIN_APPROVED",
        "REJECT": "REJECTED",
        "REJECTED": "REJECTED",
        "REQUEST_CORRECTION": "REJECTED",
        "REQUEST_UPDATE": "REJECTED",
        "NOT_REQUIRED": "NOT_REQUIRED",
    }
    target_status = dec_map.get(dec)
    if not target_status:
        return None

    clean_comment = str(comment or "").strip()
    if target_status == "REJECTED" and not clean_comment:
        raise ValueError("A rejection/correction reason comment is required.")

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM shipment_documents WHERE id = ?", (int(document_id),))
    doc_row = cursor.fetchone()
    if not doc_row:
        conn.close()
        return None

    doc = dict(doc_row)
    booking_id = str(doc["booking_id"]).upper()
    doc_type = doc["document_type"]
    label = DOCUMENT_TYPE_META.get(doc_type, {}).get("label", doc_type)
    ver = int(doc.get("version") or 0)
    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")

    cursor.execute("""
        UPDATE shipment_documents
        SET admin_status = ?,
            admin_comment = ?,
            reviewer_id = ?,
            reviewer_name = ?,
            reviewed_at = ?
        WHERE id = ?
    """, (
        target_status,
        clean_comment or ("Marked not required by administrator." if target_status == "NOT_REQUIRED" else "Approved by administrator."),
        reviewer_id,
        reviewer_name.strip() or "Administrator",
        now_iso,
        int(document_id),
    ))

    if target_status == "ADMIN_APPROVED":
        evt_status = f"Document Approved: {label}"
        evt_remark = f"{label} (v{ver}) approved by {reviewer_name}." + (f" Note: {clean_comment}" if clean_comment else "")
    elif target_status == "NOT_REQUIRED":
        evt_status = f"Document Marked Not Required: {label}"
        evt_remark = f"{label} marked Not Required by {reviewer_name}." + (f" Note: {clean_comment}" if clean_comment else "")
    else:
        evt_status = f"Document Rejected: {label} Needs Correction"
        evt_remark = f"{label} requires correction/upload. Reason: {clean_comment}"

    cursor.execute("""
        INSERT INTO shipment_tracking_events (
            booking_id, status, remarks, intermediate_port, updated_by, timestamp, created_at, remark_type
        )
        VALUES (?, ?, ?, '', ?, ?, ?, 'admin')
    """, (booking_id, evt_status, evt_remark, reviewer_name or "Administrator", now_iso, now_iso))

    _sync_booking_document_status(booking_id, conn=conn, cursor=cursor)
    conn.commit()
    cursor.execute("SELECT * FROM shipment_documents WHERE id = ?", (int(document_id),))
    updated = _serialize_doc_row(cursor.fetchone())
    conn.close()
    return updated


def admin_list_document_verifications(filter_status: str = "ALL", search: str = "") -> List[Dict[str, Any]]:
    """Return newly booked shipments using PDF verification with document summaries & screening counts."""
    bookings = get_all_bookings(search=search if search else None)
    f_norm = str(filter_status or "ALL").strip().upper()
    enriched = []
    for b in bookings:
        if not b.get("uses_pdf_verification"):
            continue
        bundle = get_booking_documents(b["booking_id"])
        summary = bundle.get("summary", {})
        doc_ver_status = summary.get("document_verification_status", "PENDING_UPLOAD")
        b["document_summary"] = summary
        b["documents"] = bundle.get("latest", [])
        b["document_verification_status"] = doc_ver_status

        if f_norm != "ALL":
            if f_norm == "NEEDS_REVIEW":
                has_review = any((d.get("admin_status") or "").upper() in ("UPLOADED", "PROCESSING", "NEEDS_REVIEW") for d in b["documents"])
                if not has_review and doc_ver_status != "DOCUMENTS_UNDER_REVIEW":
                    continue
            elif f_norm == "ACTION_REQUIRED" and doc_ver_status != "ACTION_REQUIRED":
                continue
            elif f_norm == "DOCUMENTS_APPROVED" and doc_ver_status != "DOCUMENTS_APPROVED":
                continue
            elif f_norm == "PENDING_BOOKING" and (b.get("booking_status") or "").lower() not in ("pending", "revision proposed"):
                continue

        enriched.append(b)
    return enriched


def save_delivery_review(
    booking_id: str,
    user_id: int,
    rating: int,
    review: str = "",
) -> Dict[str, Any]:
    """
    Save customer delivery rating (1-5) and optional feedback for a delivered new booking
    once all shipment milestones are completed. Historical bookings (uses_pdf_verification=0) are excluded.
    """
    clean_bid = str(booking_id or "").strip().upper()
    booking = get_booking_by_id(clean_bid)
    if not booking:
        raise ValueError(f"Booking '{booking_id}' not found.")

    if int(booking.get("user_id") or 0) != int(user_id):
        raise PermissionError("Access forbidden: You can only rate your own delivered shipments.")

    if not bool(booking.get("uses_pdf_verification")):
        raise ValueError("Delivery ratings are only available for new bookings after milestone completion.")

    b_status = (booking.get("booking_status") or "").strip().lower()
    if b_status != "approved":
        raise ValueError("Delivery feedback is only available after booking approval and delivery.")

    milestones = build_structured_milestones(booking, get_tracking_history(clean_bid))
    all_completed = bool(milestones) and all(bool(m.get("is_completed")) for m in milestones)
    disp_low = (booking.get("dispatch_status") or "").strip().lower()
    curr_low = (booking.get("current_status") or "").strip().lower()
    is_delivered = ("delivered" in disp_low) or ("delivered" in curr_low)

    if not (all_completed and is_delivered):
        raise ValueError("Delivery rating becomes available only after all shipment milestones are delivered and completed.")

    if booking.get("delivery_rating") is not None:
        raise ValueError("Delivery rating has already been submitted for this shipment.")

    clean_rating = int(rating)
    if clean_rating < 1 or clean_rating > 5:
        raise ValueError("Rating must be between 1 and 5 stars.")

    clean_review = str(review or "").strip()[:600]
    now_iso = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        UPDATE bookings
        SET delivery_rating = ?,
            delivery_review = ?,
            delivery_reviewed_at = ?,
            updated_at = ?
        WHERE UPPER(booking_id) = ?
    """, (clean_rating, clean_review, now_iso, now_iso, clean_bid))
    conn.commit()
    conn.close()

    return get_booking_by_id(clean_bid)
