import pandas as pd
import os


class CustomsAgent:

    def __init__(self, project_root="."):

        # Locate customs.csv
        possible_paths = [
            os.path.join(project_root, "app", "data", "customs.csv"),
            os.path.join(os.path.dirname(__file__), "..", "data", "customs.csv"),
            os.path.join("backend", "app", "data", "customs.csv"),
            os.path.join(".", "app", "data", "customs.csv")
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
                    "customs.csv"
                )
            )

        self.reload_customs()

    def reload_customs(self):
        """Load customs information from customs.csv."""

        if os.path.exists(self.dataset_path):

            self.customs = pd.read_csv(
                self.dataset_path,
                sep=None,
                engine="python"
            )

            self.customs.columns = self.customs.columns.str.strip()

            if "route_id" in self.customs.columns:
                self.customs["route_id"] = (
                    self.customs["route_id"].astype(str).str.strip()
                )

        else:
            self.customs = pd.DataFrame()

    def assess_customs(self, route_id):
        """Validate customs information for a shipping route."""

        route_id = str(route_id).strip().upper()

        if self.customs.empty:
            return {
                "status": "error",
                "message": "Customs dataset is empty or unavailable."
            }

        matching_records = self.customs[
            self.customs["route_id"].str.upper() == route_id
        ]

        if matching_records.empty:
            return {
                "status": "error",
                "message": f"No customs information found for route {route_id}."
            }

        record = matching_records.iloc[0]

        # Check required documents
        required_documents = [
            "commercial_invoice",
            "packing_list",
            "certificate_of_origin",
            "bill_of_lading"
        ]

        missing_documents = []

        for document in required_documents:

            value = str(record[document]).strip().lower()

            if value != "available":
                missing_documents.append(document)

        # Check restricted goods
        restricted_goods = (
            str(record["restricted_goods"]).strip().lower() == "yes"
        )

        # Determine customs status
        if restricted_goods:
            customs_status = "RESTRICTED"
            recommendation = (
                "Cargo is flagged as restricted. "
                "Manual customs and regulatory review is required."
            )

        elif missing_documents:
            customs_status = "WARNING"
            recommendation = (
                "Some required documents are missing. "
                "Complete the documentation before shipment."
            )

        else:
            customs_status = "VALID"
            recommendation = (
                "All configured document checks passed. "
                "Verify applicable regulations before shipment."
            )

        return {
            "status": "success",
            "route_id": route_id,
            "cargo_type": str(record["cargo_type"]),
            "country_of_origin": str(record["country_of_origin"]),
            "destination_country": str(record["destination_country"]),
            "hs_code": str(record["hs_code"]),
            "documents": {
                document: str(record[document])
                for document in required_documents
            },
            "missing_documents": missing_documents,
            "restricted_goods": restricted_goods,
            "customs_status": customs_status,
            "recommendation": recommendation
        }

    @staticmethod
    def _normalize_doc_state(val, default="Available"):
        if isinstance(val, bool):
            return "Available" if val else "Missing"
        if val is None:
            return default
        norm = str(val).strip().lower()
        if norm in ("available", "ready", "complete", "completed", "true", "yes"):
            return "Available"
        if norm in ("pending", "in_progress", "awaiting", "post_booking"):
            return "Pending"
        if norm in ("missing", "false", "no", "unavailable", "invalid"):
            return "Missing"
        return default

    def verify_quotation_customs(
        self,
        route_id,
        cargo_type="",
        hs_code="",
        invoice_number="",
        incoterm="CIF",
        doc_flags=None,
    ):
        """
        Perform preliminary customs screening on shipper-submitted HS code, invoice reference,
        and 3-state document readiness ('Available', 'Pending', 'Missing').
        Never claims final customs clearance solely from customer-supplied data.
        """
        import re

        base = self.assess_customs(route_id)
        if base.get("status") != "success":
            base = {
                "status": "success",
                "route_id": str(route_id).strip().upper(),
                "cargo_type": cargo_type or "Dry Container (General)",
                "country_of_origin": "Origin Port Country",
                "destination_country": "Destination Port Country",
                "hs_code": "8479.89",
                "documents": {
                    "commercial_invoice": "Available",
                    "packing_list": "Available",
                    "certificate_of_origin": "Available",
                    "bill_of_lading": "Pending",
                },
                "missing_documents": [],
                "restricted_goods": False,
                "customs_status": "VALID",
                "recommendation": "Preliminary documentary check completed.",
            }

        clean_hs = str(hs_code or "").strip() or str(base.get("hs_code") or "8479.89")
        clean_inv = str(invoice_number or "").strip()
        clean_incoterm = (str(incoterm or "CIF").strip().upper()) or "CIF"
        flags = doc_flags if isinstance(doc_flags, dict) else {}

        doc_map = {
            "commercial_invoice": self._normalize_doc_state(flags.get("commercial_invoice"), "Available"),
            "packing_list": self._normalize_doc_state(flags.get("packing_list"), "Available"),
            "certificate_of_origin": self._normalize_doc_state(flags.get("certificate_of_origin"), "Available"),
            "bill_of_lading": self._normalize_doc_state(flags.get("bill_of_lading"), "Pending"),
        }

        ready_docs = [k for k, v in doc_map.items() if v == "Available"]
        pending_docs = [k for k, v in doc_map.items() if v == "Pending"]
        missing_docs = [k for k, v in doc_map.items() if v == "Missing"]
        readiness_summary = f"{len(ready_docs)}/{len(doc_map)} Documents Ready"
        notes = []

        hs_digits = re.sub(r"[^0-9]", "", clean_hs)
        hs_valid_format = 4 <= len(hs_digits) <= 10
        if not hs_valid_format:
            notes.append("HS Code must contain 4–10 digits (e.g. 8542.31)")

        restricted_prefixes = ("93", "2844", "3601", "3602", "3603")
        is_restricted_hs = any(hs_digits.startswith(p) for p in restricted_prefixes)
        is_hazardous_cargo = "hazardous" in str(cargo_type or "").lower()
        restricted_goods = bool(is_restricted_hs or is_hazardous_cargo or base.get("restricted_goods"))

        if doc_map["commercial_invoice"] == "Available" and not clean_inv:
            notes.append("Commercial Invoice reference number recommended for screening")

        if restricted_goods:
            customs_status = "RESTRICTED"
            recommendation = (
                "Preliminary screening flagged regulated/hazardous cargo classification. "
                "Mandatory customs authority and admin compliance review required prior to loading."
            )
        elif missing_docs or not hs_valid_format:
            customs_status = "WARNING"
            parts = []
            if missing_docs:
                parts.append("Missing documents: " + ", ".join(m.replace("_", " ").title() for m in missing_docs))
            if pending_docs:
                parts.append("Pending: " + ", ".join(p.replace("_", " ").title() for p in pending_docs))
            if notes:
                parts.extend(notes)
            recommendation = (
                "Preliminary customs screening incomplete — "
                + "; ".join(parts)
                + ". Provide missing items before vessel departure."
            )
        elif pending_docs:
            customs_status = "VALID"
            pending_labels = ", ".join(p.replace("_", " ").title() for p in pending_docs)
            recommendation = (
                f"Preliminary customs screening passed ({readiness_summary}; {pending_labels} pending carrier issuance). "
                "Final customs clearance remains subject to official port authority verification."
            )
        else:
            customs_status = "VALID"
            inv_txt = f"Invoice {clean_inv} & " if clean_inv else ""
            recommendation = (
                f"Preliminary customs screening passed ({readiness_summary}; {inv_txt}HS {clean_hs}, {clean_incoterm}). "
                "Final customs clearance remains subject to destination authority inspection."
            )

        return {
            "status": "success",
            "screening_stage": "Preliminary Customs Screening",
            "route_id": str(route_id).strip().upper(),
            "cargo_type": cargo_type or base.get("cargo_type"),
            "country_of_origin": base.get("country_of_origin"),
            "destination_country": base.get("destination_country"),
            "hs_code": clean_hs,
            "invoice_number": clean_inv,
            "incoterm": clean_incoterm,
            "hs_valid_format": hs_valid_format,
            "documents": doc_map,
            "ready_documents": ready_docs,
            "pending_documents": pending_docs,
            "missing_documents": missing_docs,
            "ready_count": len(ready_docs),
            "pending_count": len(pending_docs),
            "missing_count": len(missing_docs),
            "readiness_summary": readiness_summary,
            "restricted_goods": restricted_goods,
            "customs_status": customs_status,
            "recommendation": recommendation,
        }