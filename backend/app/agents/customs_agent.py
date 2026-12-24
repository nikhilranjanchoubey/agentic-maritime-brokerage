import io
import os
import re
import pandas as pd

try:
    import pymupdf
except ImportError:
    try:
        import fitz as pymupdf
    except ImportError:
        pymupdf = None

try:
    import PyPDF2
except ImportError:
    PyPDF2 = None


# Reference HS chapter guide used ONLY for preliminary software consistency checks.
# Never treated as an official government tariff determination.
HS_CHAPTER_GUIDE = {
    "03": ("Fish, Crustaceans & Seafood", ["fish", "seafood", "shrimp", "prawn", "salmon", "tuna", "crab", "lobster", "frozen seafood", "marine"]),
    "07": ("Edible Vegetables & Pulses", ["vegetable", "vegetables", "onion", "potato", "lentil", "bean", "peas", "garlic", "produce", "agro"]),
    "08": ("Edible Fruit & Nuts", ["fruit", "fruits", "apple", "banana", "mango", "nut", "nuts", "almond", "cashew", "grape", "citrus", "dry fruit"]),
    "09": ("Coffee, Tea & Spices", ["coffee", "tea", "spice", "spices", "pepper", "turmeric", "cardamom", "cinnamon"]),
    "10": ("Cereals & Grains", ["rice", "wheat", "corn", "maize", "grain", "grains", "cereal", "barley", "oats", "agro", "agricultural"]),
    "21": ("Miscellaneous Edible Preparations", ["food", "processed food", "beverage", "sauce", "snack", "condiment", "grocery", "confectionery"]),
    "27": ("Mineral Fuels, Oils & Bituminous Substances", ["fuel", "oil", "petroleum", "lubricant", "diesel", "bitumen", "naphtha", "paraffin"]),
    "28": ("Inorganic Chemicals & Compounds", ["chemical", "chemicals", "acid", "alkali", "oxide", "isotope", "uranium", "inorganic", "soda"]),
    "29": ("Organic Chemicals", ["chemical", "chemicals", "solvent", "toluene", "benzene", "resin", "polymer", "organic", "reagent", "alcohol"]),
    "30": ("Pharmaceutical Products", ["pharma", "pharmaceutical", "medicine", "vaccine", "tablet", "capsule", "medical", "drug", "syrup", "antibiotic"]),
    "36": ("Explosives, Pyrotechnics & Combustible Articles", ["explosive", "explosives", "firework", "pyrotechnic", "detonator", "propellant", "blasting"]),
    "39": ("Plastics & Plastic Articles", ["plastic", "polymer", "pvc", "polyethylene", "packaging", "resin", "film", "pipe"]),
    "40": ("Rubber & Tires", ["rubber", "tire", "tyre", "latex", "gasket", "hose"]),
    "52": ("Cotton & Cotton Textiles", ["cotton", "yarn", "fabric", "textile", "garment", "apparel"]),
    "61": ("Knitted Apparel & Clothing", ["apparel", "clothing", "shirt", "t-shirt", "garment", "garments", "textile", "textiles", "sweater", "knitwear"]),
    "62": ("Woven Apparel & Clothing", ["garment", "garments", "trouser", "jacket", "suit", "apparel", "textile", "textiles", "woven"]),
    "63": ("Made-Up Textile Articles", ["textile", "linen", "towel", "blanket", "carpet", "bag", "sack", "canvas"]),
    "72": ("Iron & Steel", ["steel", "iron", "coil", "billet", "rebar", "sheet metal", "alloy"]),
    "73": ("Articles of Iron or Steel", ["steel", "pipe", "bolt", "fastener", "flange", "beam", "metal", "hardware", "tank", "structure"]),
    "84": ("Machinery & Mechanical Appliances", ["machinery", "machine", "equipment", "pump", "turbine", "engine", "compressor", "cnc", "valve", "mechanical", "industrial", "generator", "parts", "crane", "excavator"]),
    "85": ("Electrical Machinery, Electronics & Batteries", ["electronic", "electronics", "semiconductor", "chip", "pcb", "circuit", "sensor", "computer", "server", "battery", "batteries", "lithium", "motor", "transformer", "cable", "led", "telecom"]),
    "87": ("Vehicles & Automotive Parts", ["auto", "automobile", "automotive", "vehicle", "car", "truck", "chassis", "brake", "gearbox", "spare part", "axle"]),
    "90": ("Optical, Medical & Precision Instruments", ["medical", "surgical", "diagnostic", "scanner", "imaging", "instrument", "optical", "sensor", "meter", "laboratory"]),
    "93": ("Arms, Ammunition & Parts", ["arm", "arms", "ammunition", "weapon", "firearm", "rifle", "pistol", "cartridge", "ordnance"]),
    "94": ("Furniture, Lighting & Prefabricated Fittings", ["furniture", "chair", "table", "cabinet", "mattress", "lighting", "lamp"]),
}

# Explicit, cited restriction rules grounded in international maritime & customs frameworks
RESTRICTED_HS_RULES = {
    "93": {
        "rule_id": "HS-CH93",
        "title": "Arms, Ammunition & Defense Articles",
        "source": "Harmonized System Chapter 93 / Wassenaar Munitions List",
        "explanation": "HS Chapter 93 covers firearms, ammunition, and weapons requiring mandatory export/import licensing and defense customs authorization.",
    },
    "2844": {
        "rule_id": "IMDG-CL7",
        "title": "Radioactive Elements & Isotopes",
        "source": "IMO IMDG Code Class 7 / HS Heading 2844",
        "explanation": "HS heading 2844 covers radioactive chemical elements and isotopes subject to nuclear regulatory permits and Class 7 vessel approval.",
    },
    "3601": {
        "rule_id": "IMDG-CL1-3601",
        "title": "Propellant Powders",
        "source": "IMO IMDG Code Class 1 / HS Heading 3601",
        "explanation": "Propellant powders carry high explosion hazards and require dedicated dangerous goods port clearance.",
    },
    "3602": {
        "rule_id": "IMDG-CL1-3602",
        "title": "Prepared Explosives",
        "source": "IMO IMDG Code Class 1 / HS Heading 3602",
        "explanation": "Prepared commercial explosives require special IMDG Class 1 stowage and national explosive transport authorization.",
    },
    "3603": {
        "rule_id": "IMDG-CL1-3603",
        "title": "Safety Fuses & Detonators",
        "source": "IMO IMDG Code Class 1 / HS Heading 3603",
        "explanation": "Detonators and blasting fuses require strict Class 1 hazardous customs clearance prior to loading.",
    },
    "3604": {
        "rule_id": "IMDG-CL1-3604",
        "title": "Pyrotechnic Articles",
        "source": "IMO IMDG Code Class 1 / HS Heading 3604",
        "explanation": "Pyrotechnic goods require Class 1 dangerous goods declaration and port authority permit.",
    },
}

RESTRICTED_KEYWORD_RULES = [
    (
        ("explosive", "detonator", "dynamite", "gunpowder", "ammunition", "firearm", "weapon", "ordnance", "munition"),
        "IMDG-CL1-DEF",
        "Explosives / Weapons Keywords Detected",
        "IMO IMDG Code Class 1 & National Export Control Lists",
        "Declared cargo contains controlled explosives, ammunition, or weapon keywords requiring mandatory regulatory licensing.",
    ),
    (
        ("radioactive", "uranium", "plutonium", "isotope", "nuclear"),
        "IMDG-CL7-RAD",
        "Radioactive Material Keywords Detected",
        "IMO IMDG Code Class 7 / IAEA Transport Regulations",
        "Declared cargo references radioactive materials subject to strict nuclear and maritime dangerous goods clearance.",
    ),
    (
        ("cyanide", "nerve agent", "chemical weapon", "sarin", "mustard gas", "asbestos", "narcotic", "cocaine", "heroin"),
        "CWC-PROHIBITED",
        "Prohibited / Toxic Dual-Use Substance Keyword Detected",
        "Chemical Weapons Convention (CWC) / Rotterdam Convention",
        "Declared cargo references prohibited toxic chemicals or narcotics requiring immediate compliance hold and verification.",
    ),
]

HAZARDOUS_KEYWORDS = (
    "hazardous",
    "hazmat",
    "flammable",
    "corrosive",
    "toxic",
    "acid",
    "compressed gas",
    "lithium ion",
    "lithium-ion",
    "solvent",
    "chemical",
)

VAGUE_DESCRIPTION_TERMS = {
    "cargo", "goods", "item", "items", "stuff", "misc", "miscellaneous",
    "general", "general cargo", "products", "product", "package", "boxes",
    "test", "na", "n/a", "none", "unknown", "shipment", "freight",
}

VALID_INCOTERMS = {"CIF", "FOB", "EXW", "DDP", "CFR", "DAP", "FCA"}

SAFE_CARGO_TYPE_CHAPTER_HINTS = {
    "dry container (general)": {"07", "08", "09", "10", "21", "39", "40", "52", "61", "62", "63", "72", "73", "84", "85", "87", "90", "94"},
    "standard dry": {"07", "08", "09", "10", "21", "39", "40", "52", "61", "62", "63", "72", "73", "84", "85", "87", "90", "94"},
    "refrigerated (reefer)": {"03", "07", "08", "21", "30"},
    "electronics": {"84", "85", "90"},
    "hazardous cargo": {"27", "28", "29", "36", "85"},
    "bulk liquid (tank)": {"21", "27", "28", "29", "39"},
    "flat rack / oversized": {"72", "73", "84", "87"},
}


class CustomsAgent:

    def __init__(self, project_root="."):
        # Locate customs.csv
        possible_paths = [
            os.path.join(project_root, "app", "data", "customs.csv"),
            os.path.join(os.path.dirname(__file__), "..", "data", "customs.csv"),
            os.path.join("backend", "app", "data", "customs.csv"),
            os.path.join(".", "app", "data", "customs.csv"),
        ]

        self.dataset_path = None
        for path in possible_paths:
            if os.path.exists(path):
                self.dataset_path = os.path.abspath(path)
                break

        if not self.dataset_path:
            self.dataset_path = os.path.abspath(
                os.path.join(os.path.dirname(__file__), "..", "data", "customs.csv")
            )

        self.reload_customs()

    def reload_customs(self):
        """Load customs demonstration reference records from customs.csv."""
        if os.path.exists(self.dataset_path):
            self.customs = pd.read_csv(self.dataset_path, sep=None, engine="python")
            self.customs.columns = self.customs.columns.str.strip()
            if "route_id" in self.customs.columns:
                self.customs["route_id"] = self.customs["route_id"].astype(str).str.strip()
        else:
            self.customs = pd.DataFrame()

    @staticmethod
    def _normalize_doc_state(val, default="Available"):
        if isinstance(val, bool):
            return "Available" if val else "Missing"
        if val is None:
            return default
        norm = str(val).strip().lower()
        if norm in ("available", "ready", "complete", "completed", "true", "yes", "verified", "uploaded"):
            return "Available"
        if norm in ("pending", "in_progress", "awaiting", "post_booking"):
            return "Pending"
        if norm in ("not applicable", "not_applicable", "na", "n/a", "exempt"):
            return "Not Applicable"
        if norm in ("missing", "false", "no", "unavailable", "invalid"):
            return "Missing"
        return default

    # =========================================================================
    # VALIDATION MODULE A: HS CODE VALIDATION
    # =========================================================================
    def validate_hs_code(self, hs_code="", cargo_type="", cargo_desc="", hs_required=False):
        """
        Check HS code presence, format (4-10 digits), and preliminary consistency
        with declared cargo type/description using the internal chapter guide.
        HS Code is optional during initial booking submission and never fabricated.
        Explicitly does NOT assert official tariff correctness.
        """
        clean_hs = str(hs_code or "").strip()
        digits = re.sub(r"[^0-9]", "", clean_hs)
        chars_valid = bool(re.match(r"^[0-9.\-\s]+$", clean_hs)) if clean_hs else False

        is_provided = bool(clean_hs)
        format_valid = bool(is_provided and chars_valid and 4 <= len(digits) <= 10 and digits != "0" * len(digits))
        chapter = digits[:2] if len(digits) >= 2 else ""
        chapter_info = HS_CHAPTER_GUIDE.get(chapter)
        chapter_title = chapter_info[0] if chapter_info else None
        chapter_keywords = chapter_info[1] if chapter_info else []

        issues = []
        consistency_status = "unverified"
        consistent_with_cargo = None

        if not is_provided:
            if hs_required:
                issues.append("HS Code was not provided.")
                consistency_status = "missing"
            else:
                consistency_status = "optional_not_provided"
        elif not format_valid:
            issues.append("HS Code format is invalid. Expected 4 to 10 digits (e.g. 8542.31).")
            consistency_status = "invalid_format"
        else:
            desc_low = str(cargo_desc or "").strip().lower()
            ctype_low = str(cargo_type or "").strip().lower()
            combined_text = f"{ctype_low} {desc_low}".strip()

            if chapter_info:
                desc_tokens = [kw for kw in chapter_keywords if kw in desc_low]
                # Check if description clearly points to a DIFFERENT specific chapter
                matched_other_chapters = []
                if desc_low and len(desc_low) >= 4:
                    for ch_code, (ch_name, ch_kws) in HS_CHAPTER_GUIDE.items():
                        if ch_code != chapter and any(kw in desc_low for kw in ch_kws):
                            matched_other_chapters.append((ch_code, ch_name))

                expected_for_type = SAFE_CARGO_TYPE_CHAPTER_HINTS.get(ctype_low)
                if desc_tokens:
                    consistent_with_cargo = True
                    consistency_status = "consistent_reference"
                elif matched_other_chapters and not any(kw in combined_text for kw in chapter_keywords):
                    consistent_with_cargo = False
                    consistency_status = "inconsistent"
                    other_ch, other_name = matched_other_chapters[0]
                    issues.append(
                        f"Entered HS Chapter {chapter} ({chapter_title}) appears inconsistent with "
                        f"cargo description '{cargo_desc}' (which resembles Chapter {other_ch}: {other_name})."
                    )
                elif expected_for_type and chapter not in expected_for_type:
                    consistent_with_cargo = False
                    consistency_status = "inconsistent"
                    issues.append(
                        f"HS Chapter {chapter} ({chapter_title}) typically does not match Cargo Type '{cargo_type}'."
                    )
                else:
                    consistent_with_cargo = True
                    consistency_status = "plausible_unverified"
            else:
                consistency_status = "unmapped_chapter"
                issues.append(
                    f"HS Chapter '{chapter}' is outside SeaRoute's built-in reference guide; manual tariff check needed."
                )

        return {
            "hs_code": clean_hs,
            "digits": digits,
            "is_provided": is_provided,
            "format_valid": format_valid,
            "chapter": chapter,
            "chapter_title": chapter_title,
            "consistent_with_cargo": consistent_with_cargo,
            "consistency_status": consistency_status,
            "issues": issues,
            "official_verification_status": "Preliminary format & reference check only — not official tariff verification.",
        }

    # =========================================================================
    # VALIDATION MODULE B: DOCUMENT VALIDATION
    # =========================================================================
    def validate_documents(
        self,
        doc_flags=None,
        invoice_number="",
        doc_evidence=None,
        origin_country="",
        destination_country="",
        incoterm="CIF",
    ):
        """
        Validate required shipping documents (Commercial Invoice, Packing List,
        Certificate of Origin, Bill of Lading). Distinguishes between user-declared
        readiness vs reference-backed/verified evidence and supports Not Applicable.
        """
        flags = doc_flags if isinstance(doc_flags, dict) else {}
        evidence = doc_evidence if isinstance(doc_evidence, dict) else {}
        clean_inv = str(invoice_number or "").strip()
        clean_incoterm = (str(incoterm or "CIF").strip().upper()) or "CIF"

        is_domestic = (
            bool(origin_country and destination_country)
            and str(origin_country).strip().lower() == str(destination_country).strip().lower()
        )

        # Certificate of Origin default remains Available unless explicitly marked NA/Pending/Missing,
        # OR can be accepted as Not Applicable for domestic movements.
        default_coo = "Not Applicable" if (flags.get("certificate_of_origin") is None and is_domestic) else "Available"

        doc_map = {
            "commercial_invoice": self._normalize_doc_state(flags.get("commercial_invoice"), "Available"),
            "packing_list": self._normalize_doc_state(flags.get("packing_list"), "Available"),
            "certificate_of_origin": self._normalize_doc_state(flags.get("certificate_of_origin"), default_coo),
            "bill_of_lading": self._normalize_doc_state(flags.get("bill_of_lading"), "Pending"),
        }

        ready_docs = []
        pending_docs = []
        missing_docs = []
        not_applicable_docs = []
        declared_only_docs = []
        reference_backed_docs = []
        document_details = {}
        recommendations = []

        doc_guidance = {
            "commercial_invoice": "Provide a valid Commercial Invoice reference and upload signed invoice before customs filing.",
            "packing_list": "Prepare an itemized Packing List matching declared TEU quantity and gross weight (kg).",
            "certificate_of_origin": "Obtain a Chamber/Authority-stamped Certificate of Origin for import tariff eligibility.",
            "bill_of_lading": "Carrier issues the Bill of Lading once container gate-in and booking approval are completed.",
        }

        for key, state in doc_map.items():
            label = key.replace("_", " ").title()
            ev_val = evidence.get(key)
            has_ref = bool(ev_val) or (key == "commercial_invoice" and bool(clean_inv))

            if state == "Available":
                ready_docs.append(key)
                if has_ref:
                    verification_state = "Reference Provided (Unverified by Customs)"
                    reference_backed_docs.append(key)
                else:
                    verification_state = "Declared Ready (No Document/Ref Attached)"
                    declared_only_docs.append(key)
                    if key == "commercial_invoice":
                        recommendations.append(
                            "Commercial Invoice is marked Ready without an invoice reference number; enter the invoice reference."
                        )
            elif state == "Pending":
                pending_docs.append(key)
                verification_state = "Pending Issuance / Processing"
                if key != "bill_of_lading":
                    recommendations.append(f"{label} is pending completion before departure.")
            elif state == "Not Applicable":
                not_applicable_docs.append(key)
                verification_state = "Not Applicable"
            else:
                missing_docs.append(key)
                verification_state = "Missing / Unavailable"
                recommendations.append(doc_guidance[key])

        if clean_incoterm == "DDP" and doc_map["certificate_of_origin"] == "Missing":
            recommendations.append("DDP shipments require full destination import clearance; Certificate of Origin is critical.")

        applicable_total = len(doc_map) - len(not_applicable_docs)
        readiness_summary = f"{len(ready_docs)}/{applicable_total} Applicable Documents Ready" if applicable_total > 0 else "0 Documents Required"

        return {
            "documents": doc_map,
            "document_details": document_details if False else {
                k: {
                    "label": k.replace("_", " ").title(),
                    "status": v,
                    "verification_state": (
                        "Not Applicable" if v == "Not Applicable"
                        else "Missing / Unavailable" if v == "Missing"
                        else "Pending Issuance / Processing" if v == "Pending"
                        else ("Reference Provided (Pending Authority Check)" if k in reference_backed_docs else "User-Declared Ready (Unverified)")
                    ),
                }
                for k, v in doc_map.items()
            },
            "ready_documents": ready_docs,
            "pending_documents": pending_docs,
            "missing_documents": missing_docs,
            "not_applicable_documents": not_applicable_docs,
            "declared_only_documents": declared_only_docs,
            "reference_backed_documents": reference_backed_docs,
            "ready_count": len(ready_docs),
            "pending_count": len(pending_docs),
            "missing_count": len(missing_docs),
            "not_applicable_count": len(not_applicable_docs),
            "applicable_total": applicable_total,
            "readiness_summary": readiness_summary,
            "recommendations": recommendations,
        }

    # =========================================================================
    # VALIDATION MODULE C: RESTRICTED CARGO VALIDATION
    # =========================================================================
    def validate_restricted_cargo(self, cargo_type="", cargo_desc="", hs_code="", hs_result=None):
        """
        Screen declared cargo and HS code against SeaRoute's cited restricted-goods
        reference rules (IMDG Classes 1/7, HS Ch.93, CWC keywords).
        Does NOT randomly flag cargo; returns NEEDS REVIEW when cargo evidence is
        too ambiguous or unverified to confirm safe classification.
        """
        clean_desc = str(cargo_desc or "").strip()
        desc_low = clean_desc.lower()
        ctype_low = str(cargo_type or "").strip().lower()
        digits = (hs_result or {}).get("digits") or re.sub(r"[^0-9]", "", str(hs_code or ""))
        chapter = digits[:2] if len(digits) >= 2 else ""
        heading = digits[:4] if len(digits) >= 4 else ""

        matched_rules = []

        # 1. Check HS Chapter / Heading rules
        if chapter in RESTRICTED_HS_RULES:
            matched_rules.append(RESTRICTED_HS_RULES[chapter])
        elif heading in RESTRICTED_HS_RULES:
            matched_rules.append(RESTRICTED_HS_RULES[heading])

        # 2. Check prohibited/controlled keyword rules in cargo description
        for kws, rule_id, title, source, explanation in RESTRICTED_KEYWORD_RULES:
            hit = [kw for kw in kws if re.search(rf"\b{re.escape(kw)}s?\b", desc_low)]
            if hit:
                matched_rules.append({
                    "rule_id": rule_id,
                    "title": f"{title} ({', '.join(hit)})",
                    "source": source,
                    "explanation": explanation,
                })

        # 3. Check Hazardous cargo container designation
        is_haz_type = "hazardous" in ctype_low
        if is_haz_type and not matched_rules:
            matched_rules.append({
                "rule_id": "IMDG-DG",
                "title": "IMDG Dangerous / Hazardous Cargo Classification",
                "source": "IMO International Maritime Dangerous Goods (IMDG) Code",
                "explanation": "Shipment selected Hazardous Cargo container class. Dangerous Goods Declaration (DGD) and carrier stowage approval are mandatory.",
            })

        is_restricted = len(matched_rules) > 0

        # Ambiguous / unclassifiable cargo requires NEEDS REVIEW rather than blind VALID or random RESTRICTED
        review_reasons = []
        if not is_restricted:
            words = re.findall(r"[a-zA-Z0-9]+", desc_low)
            is_vague_desc = (
                desc_low in VAGUE_DESCRIPTION_TERMS
                or (len(words) == 1 and len(clean_desc) < 5)
                or (bool(words) and all(w in VAGUE_DESCRIPTION_TERMS for w in words))
            )
            if clean_desc and is_vague_desc:
                review_reasons.append(
                    f"Cargo description '{clean_desc}' is too generic/ambiguous to confirm safe non-restricted status."
                )
            elif any(kw in desc_low for kw in HAZARDOUS_KEYWORDS) and not is_haz_type:
                review_reasons.append(
                    "Cargo description mentions potentially hazardous/chemical terms while booked under a non-hazardous container type; manual IMDG classification review recommended."
                )

            if hs_result and hs_result.get("consistency_status") == "unmapped_chapter":
                review_reasons.append(
                    f"HS Chapter {hs_result.get('chapter')} is not covered in SeaRoute's automated restriction lookup table."
                )

        review_required = (not is_restricted) and len(review_reasons) > 0

        if is_restricted:
            summary_explanation = "; ".join(f"{r['title']} [{r['source']}]" for r in matched_rules)
        elif review_required:
            summary_explanation = " ".join(review_reasons)
        else:
            summary_explanation = (
                "No matches found in SeaRoute's restricted-goods reference rules (IMDG Class 1/7, HS Ch.93, CWC)."
            )

        return {
            "is_restricted": is_restricted,
            "review_required": review_required,
            "review_reasons": review_reasons,
            "matched_rules": matched_rules,
            "reference_sources": [r["source"] for r in matched_rules] if matched_rules else [
                "SeaRoute Internal Screening Rules (HS Ch.93, IMDG Headings 2844/3601-3604, CWC Keywords)"
            ],
            "explanation": summary_explanation,
        }

    # =========================================================================
    # VALIDATION MODULE D: SHIPMENT DATA VALIDATION
    # =========================================================================
    def validate_shipment_data(
        self,
        origin="",
        destination="",
        cargo_type="",
        cargo_desc="",
        cargo_weight_kg=None,
        containers=1,
        hs_code="",
        incoterm="CIF",
        invoice_number="",
        doc_flags=None,
        hs_result=None,
        require_booking_fields=False,
        hs_required=False,
    ):
        """
        Validate completeness and consistency of submitted shipment details:
        origin, destination, cargo type/description, gross weight, optional HS code, and required Incoterm.
        """
        validation_errors = []
        inconsistencies = []
        warnings = []

        orig = str(origin or "").strip()
        dest = str(destination or "").strip()
        ctype = str(cargo_type or "").strip()
        cdesc = str(cargo_desc or "").strip()
        inc = str(incoterm or "").strip().upper()
        inv = str(invoice_number or "").strip()

        if not orig:
            validation_errors.append("Origin port is required.")
        if not dest:
            validation_errors.append("Destination port is required.")
        if orig and dest and orig.lower() == dest.lower():
            inconsistencies.append(f"Origin ({orig}) and Destination ({dest}) cannot be identical.")

        if not ctype:
            validation_errors.append("Cargo type is required.")

        if require_booking_fields:
            if not cdesc or len(cdesc) < 3:
                validation_errors.append("Detailed cargo description (minimum 3 characters) is required for customs assessment.")
            if cargo_weight_kg is None or str(cargo_weight_kg).strip() == "":
                validation_errors.append("Gross cargo weight (kg) is required.")

        # Weight sanity check vs TEU payload (~28,200 kg max payload per standard 20ft TEU)
        if cargo_weight_kg is not None and str(cargo_weight_kg).strip() != "":
            try:
                w = float(cargo_weight_kg)
                teu_count = max(1, int(containers or 1))
                if w <= 0:
                    validation_errors.append("Cargo weight must be greater than 0 kg.")
                elif w > 30480 * teu_count:
                    inconsistencies.append(
                        f"Declared cargo weight ({w:,.1f} kg across {teu_count} TEU) exceeds standard maximum TEU gross limit (~30,480 kg/TEU)."
                    )
            except (TypeError, ValueError):
                validation_errors.append("Cargo weight must be a valid numeric value in kg.")

        if not inc or inc not in VALID_INCOTERMS:
            validation_errors.append(f"Incoterm '{inc}' is unrecognized. Select CIF, FOB, EXW, or DDP.")

        if not str(hs_code or "").strip():
            if hs_required:
                validation_errors.append("HS Code is required.")
            else:
                warnings.append("HS Code was not provided at booking (optional); administrator may request tariff classification later.")

        if hs_result and hs_result.get("consistent_with_cargo") is False:
            inconsistencies.extend(hs_result.get("issues") or [])

        flags = doc_flags if isinstance(doc_flags, dict) else {}
        if flags:
            inv_state = self._normalize_doc_state(flags.get("commercial_invoice"), "Pending")
            if inv_state == "Available" and not inv:
                warnings.append("Commercial Invoice uploaded without an invoice reference number.")

        is_complete = len(validation_errors) == 0 and len(inconsistencies) == 0
        return {
            "is_complete": is_complete,
            "validation_errors": validation_errors,
            "inconsistencies": inconsistencies,
            "warnings": warnings,
        }

    # =========================================================================
    # ROUTE DATASET REFERENCE LOOKUP (DEMONSTRATION DATA ONLY)
    # =========================================================================
    def _get_route_reference(self, route_id):
        """Return optional synthetic demonstration context from customs.csv without overriding shipment checks."""
        clean_rid = str(route_id or "").strip().upper()
        if not clean_rid or self.customs.empty:
            return None
        matching = self.customs[self.customs["route_id"].str.upper() == clean_rid]
        if matching.empty:
            return None
        rec = matching.iloc[0]
        return {
            "route_id": clean_rid,
            "country_of_origin": str(rec.get("country_of_origin", "")),
            "destination_country": str(rec.get("destination_country", "")),
            "sample_cargo_type": str(rec.get("cargo_type", "")),
            "sample_hs_code": str(rec.get("hs_code", "")),
            "data_note": str(rec.get("data_note", "Synthetic demonstration data; verify before operational use")),
        }

    def assess_customs(self, route_id):
        """
        Route-level Customs Intelligence lookup against customs.csv demonstration dataset.
        Preserved for GET /api/customs/{route_id} and Admin Customs dataset tab.
        """
        route_id = str(route_id).strip().upper()

        if self.customs.empty:
            return {"status": "error", "message": "Customs dataset is empty or unavailable."}

        matching_records = self.customs[self.customs["route_id"].str.upper() == route_id]
        if matching_records.empty:
            return {"status": "error", "message": f"No customs information found for route {route_id}."}

        record = matching_records.iloc[0]
        required_documents = ["commercial_invoice", "packing_list", "certificate_of_origin", "bill_of_lading"]
        missing_documents = []
        documents = {}

        for document in required_documents:
            raw_val = str(record[document]).strip()
            norm = self._normalize_doc_state(raw_val, "Missing")
            documents[document] = raw_val
            if norm in ("Missing", "Pending"):
                if norm == "Missing":
                    missing_documents.append(document)

        restricted_goods = str(record["restricted_goods"]).strip().lower() == "yes"

        if restricted_goods:
            customs_status = "RESTRICTED"
            recommendation = (
                "Reference route profile carries a restricted cargo flag (synthetic demo record). "
                "Verify actual shipment HS code and dangerous-goods permits before loading."
            )
        elif missing_documents:
            customs_status = "WARNING"
            recommendation = (
                "Reference corridor template shows missing required documents ("
                + ", ".join(m.replace("_", " ").title() for m in missing_documents)
                + "). Confirm shipment-specific documents during booking."
            )
        else:
            customs_status = "VALID"
            recommendation = (
                "Corridor demonstration template checks passed. "
                "Final customs compliance depends on your actual cargo, HS code, and verified documents."
            )

        return {
            "status": "success",
            "screening_stage": "Route Reference Check (Demonstration Dataset)",
            "route_id": route_id,
            "cargo_type": str(record["cargo_type"]),
            "country_of_origin": str(record["country_of_origin"]),
            "destination_country": str(record["destination_country"]),
            "hs_code": str(record["hs_code"]),
            "documents": documents,
            "missing_documents": missing_documents,
            "restricted_goods": restricted_goods,
            "customs_status": customs_status,
            "data_note": str(record.get("data_note", "Synthetic demonstration data; verify before operational use")),
            "recommendation": recommendation,
        }

    # =========================================================================
    # SHIPMENT-SPECIFIC CUSTOMS ASSESSMENT ORCHESTRATOR
    # =========================================================================
    def assess_shipment(
        self,
        route_id="",
        origin="",
        destination="",
        cargo_type="",
        cargo_desc="",
        cargo_weight_kg=None,
        containers=1,
        hs_code="",
        incoterm="CIF",
        invoice_number="",
        doc_flags=None,
        doc_evidence=None,
        shipment_reference="",
        require_booking_fields=False,
    ):
        """
        Primary shipment-specific Customs Agent assessment using four modular validators:
        (A) HS Code Validation, (B) Document Validation, (C) Restricted Cargo Validation,
        and (D) Shipment Data Validation.
        Returns VALID, WARNING, RESTRICTED, or NEEDS REVIEW plus structured findings.
        """
        clean_rid = str(route_id or "").strip().upper()
        ref_row = self._get_route_reference(clean_rid)
        origin_val = str(origin or "").strip()
        dest_val = str(destination or "").strip()
        origin_country = (ref_row or {}).get("country_of_origin") or (origin_val or "Origin Jurisdiction")
        dest_country = (ref_row or {}).get("destination_country") or (dest_val or "Destination Jurisdiction")

        hs_res = self.validate_hs_code(
            hs_code=hs_code,
            cargo_type=cargo_type,
            cargo_desc=cargo_desc,
            hs_required=False,
        )
        doc_res = self.validate_documents(
            doc_flags=doc_flags,
            invoice_number=invoice_number,
            doc_evidence=doc_evidence,
            origin_country=origin_country,
            destination_country=dest_country,
            incoterm=incoterm,
        )
        rest_res = self.validate_restricted_cargo(
            cargo_type=cargo_type,
            cargo_desc=cargo_desc,
            hs_code=hs_code,
            hs_result=hs_res,
        )
        ship_res = self.validate_shipment_data(
            origin=origin_val or origin_country,
            destination=dest_val or dest_country,
            cargo_type=cargo_type,
            cargo_desc=cargo_desc,
            cargo_weight_kg=cargo_weight_kg,
            containers=containers,
            hs_code=hs_code,
            incoterm=incoterm,
            invoice_number=invoice_number,
            doc_flags=doc_flags,
            hs_result=hs_res,
            require_booking_fields=require_booking_fields,
            hs_required=False,
        )

        # Build explicit risk explanations & actionable next steps
        risk_explanations = []
        next_actions = []

        if rest_res["is_restricted"]:
            risk_explanations.extend(f"{r['title']}: {r['explanation']} (Source: {r['source']})" for r in rest_res["matched_rules"])
            next_actions.append("Submit dangerous goods declaration / import-export permits for compliance review prior to vessel loading.")

        if hs_res["issues"]:
            risk_explanations.extend(hs_res["issues"])
            if not hs_res["format_valid"]:
                next_actions.append("Enter a valid 4–10 digit HS tariff code (e.g. 8542.31).")
            elif hs_res["consistent_with_cargo"] is False:
                next_actions.append("Confirm that your HS Code matches the declared cargo description or revise classification.")

        if ship_res["validation_errors"]:
            risk_explanations.extend(ship_res["validation_errors"])
            next_actions.append("Complete all required shipment fields (origin, destination, cargo description, weight, HS code, Incoterm).")

        if ship_res["inconsistencies"]:
            risk_explanations.extend(ship_res["inconsistencies"])
            next_actions.append("Resolve cargo weight, corridor, or classification inconsistencies before admin dispatch approval.")

        if rest_res["review_required"]:
            risk_explanations.extend(rest_res["review_reasons"])
            next_actions.append("Provide a specific commercial goods description so automated screening can verify non-restricted status.")

        if doc_res["missing_documents"]:
            missing_names = ", ".join(m.replace("_", " ").title() for m in doc_res["missing_documents"])
            risk_explanations.append(f"Missing required customs document(s): {missing_names}.")
        next_actions.extend(doc_res["recommendations"])

        if ship_res["warnings"]:
            risk_explanations.extend(ship_res["warnings"])

        # Determine final status using strict precedence:
        # 1. RESTRICTED -> verified restriction rule hit
        # 2. NEEDS REVIEW -> insufficient, ambiguous, or inconsistent shipment evidence
        # 3. WARNING -> missing/unavailable documents, invalid HS format, or incomplete fields
        # 4. VALID -> all checks pass on preliminary software screening
        if rest_res["is_restricted"]:
            customs_status = "RESTRICTED"
            recommendation = (
                "Preliminary screening flagged restricted or hazardous cargo under "
                + ", ".join(r["source"] for r in rest_res["matched_rules"])
                + ". Manual compliance and regulatory permit review is required before dispatch."
            )
        elif (
            rest_res["review_required"]
            or len(ship_res["inconsistencies"]) > 0
            or hs_res["consistent_with_cargo"] is False
            or hs_res["consistency_status"] in ("unmapped_chapter", "optional_not_provided")
        ):
            customs_status = "NEEDS REVIEW"
            review_notes = ship_res["inconsistencies"] + rest_res["review_reasons"] + hs_res["issues"]
            if hs_res["consistency_status"] == "optional_not_provided" and not review_notes:
                review_notes = ["Optional HS Code omitted at booking; administrator verification required prior to export filing."]
            recommendation = (
                "Manual customs compliance review required: "
                + "; ".join(review_notes[:2])
                + ". Software screening does not grant customs clearance."
            )
        elif (
            len(doc_res["missing_documents"]) > 0
            or (hs_res["is_provided"] and not hs_res["format_valid"])
            or len(ship_res["validation_errors"]) > 0
        ):
            customs_status = "WARNING"
            reasons = []
            if doc_res["missing_documents"]:
                reasons.append("Missing documents (" + ", ".join(m.replace("_", " ").title() for m in doc_res["missing_documents"]) + ")")
            if hs_res["is_provided"] and not hs_res["format_valid"]:
                reasons.append("Invalid HS Code format")
            if ship_res["validation_errors"]:
                reasons.append("Incomplete shipment fields")
            recommendation = (
                "Action required before export filing: "
                + "; ".join(reasons)
                + ". Upload complete PDF documentation for administrator review."
            )
        else:
            customs_status = "VALID"
            pending_note = (
                "; " + ", ".join(p.replace("_", " ").title() for p in doc_res["pending_documents"]) + " pending"
                if doc_res["pending_documents"]
                else ""
            )
            declared_note = (
                " Document statuses are user-declared and unverified until carrier/port inspection."
                if doc_res["declared_only_documents"]
                else ""
            )
            recommendation = (
                f"Preliminary software screening passed ({doc_res['readiness_summary']}{pending_note}). "
                f"This is NOT official customs clearance; final release depends on customs authority inspection.{declared_note}"
            )

        if not next_actions:
            if customs_status == "VALID":
                next_actions.append("Retain signed Commercial Invoice & Packing List for customs authority verification prior to vessel cut-off.")
            else:
                next_actions.append("Review customs findings with your SeaRoute coordinator before cargo gate-in.")

        # Deduplicate while preserving order
        seen_risks = []
        for r in risk_explanations:
            if r not in seen_risks:
                seen_risks.append(r)
        seen_actions = []
        for a in next_actions:
            if a not in seen_actions:
                seen_actions.append(a)

        return {
            "status": "success",
            "screening_stage": "Preliminary Software Assessment (Not Official Customs Clearance)",
            "disclaimer": (
                "Preliminary software screening based on user-submitted shipment data. "
                "Does not represent official customs clearance or government tariff confirmation."
            ),
            "customs_status": customs_status,
            "route_id": clean_rid or "UNASSIGNED",
            "shipment_reference": str(shipment_reference or "").strip() or None,
            "country_of_origin": origin_country,
            "destination_country": dest_country,
            "cargo_type": cargo_type or (ref_row or {}).get("sample_cargo_type") or "Dry Container (General)",
            "cargo_details": {
                "cargo_type": cargo_type or "Dry Container (General)",
                "cargo_description": str(cargo_desc or "").strip(),
                "cargo_weight_kg": float(cargo_weight_kg) if cargo_weight_kg not in (None, "") else None,
                "containers": max(1, int(containers or 1)),
                "origin": origin_val or origin_country,
                "destination": dest_val or dest_country,
                "hs_code": hs_res["hs_code"],
                "incoterm": (str(incoterm or "CIF").strip().upper()) or "CIF",
                "invoice_number": str(invoice_number or "").strip(),
            },
            "hs_code": hs_res["hs_code"],
            "invoice_number": str(invoice_number or "").strip(),
            "incoterm": (str(incoterm or "CIF").strip().upper()) or "CIF",
            "hs_valid_format": hs_res["format_valid"],
            "hs_code_assessment": hs_res,
            "document_readiness": doc_res,
            "documents": doc_res["documents"],
            "ready_documents": doc_res["ready_documents"],
            "pending_documents": doc_res["pending_documents"],
            "missing_documents": doc_res["missing_documents"],
            "not_applicable_documents": doc_res["not_applicable_documents"],
            "ready_count": doc_res["ready_count"],
            "pending_count": doc_res["pending_count"],
            "missing_count": doc_res["missing_count"],
            "readiness_summary": doc_res["readiness_summary"],
            "restricted_goods": rest_res["is_restricted"],
            "restricted_cargo_findings": rest_res,
            "shipment_validation": ship_res,
            "validation_errors": ship_res["validation_errors"] + ship_res["inconsistencies"],
            "risk_explanations": seen_risks,
            "recommended_next_actions": seen_actions,
            "reference_dataset_note": (ref_row or {}).get("data_note", "Shipment assessed from submitted cargo inputs; customs.csv is demonstration reference only."),
            "recommendation": recommendation,
        }

    def verify_quotation_customs(
        self,
        route_id,
        cargo_type="",
        hs_code="",
        invoice_number="",
        incoterm="CIF",
        doc_flags=None,
        origin="",
        destination="",
        cargo_desc="",
        cargo_weight_kg=None,
        containers=1,
        shipment_reference="",
        require_booking_fields=False,
    ):
        """
        Backwards-compatible entry point delegating to shipment-specific `assess_shipment(...)`.
        """
        return self.assess_shipment(
            route_id=route_id,
            origin=origin,
            destination=destination,
            cargo_type=cargo_type,
            cargo_desc=cargo_desc,
            cargo_weight_kg=cargo_weight_kg,
            containers=containers,
            hs_code=hs_code,
            incoterm=incoterm,
            invoice_number=invoice_number,
            doc_flags=doc_flags,
            shipment_reference=shipment_reference,
            require_booking_fields=require_booking_fields,
        )


    # =========================================================================
    # PDF EXTRACTION, RECOGNITION & SHIPMENT DOCUMENT SCREENING
    # =========================================================================
    def extract_pdf_text(self, file_bytes: bytes) -> dict:
        """
        Extract selectable text from an uploaded PDF using PyMuPDF (primary) or PyPDF2 (fallback).
        Clearly marks image-only / scanned PDFs when OCR is not available locally.
        """
        text_chunks = []
        page_count = 0
        method = "none"

        if pymupdf is not None:
            try:
                doc = pymupdf.open(stream=file_bytes, filetype="pdf")
                page_count = len(doc)
                for page in doc:
                    txt = page.get_text("text") or ""
                    if txt.strip():
                        text_chunks.append(txt)
                doc.close()
                method = "pymupdf"
            except Exception:
                text_chunks = []

        if not text_chunks and PyPDF2 is not None:
            try:
                reader = PyPDF2.PdfReader(io.BytesIO(file_bytes))
                page_count = len(reader.pages)
                for page in reader.pages:
                    txt = page.extract_text() or ""
                    if txt.strip():
                        text_chunks.append(txt)
                method = "PyPDF2"
            except Exception:
                pass

        if not text_chunks and pymupdf is None and PyPDF2 is None:
            # Pure-Python PDF text extraction fallback (handles uncompressed & FlateDecode streams)
            import zlib
            blobs = [file_bytes]
            for strm in re.findall(rb"stream\r?\n(.*?)\r?\nendstream", file_bytes, flags=re.DOTALL):
                try:
                    blobs.append(zlib.decompress(strm))
                except Exception:
                    blobs.append(strm)
            extracted_parts = []
            for blob in blobs:
                for lit in re.findall(rb"\(([^()\\]{2,180})\)\s*(?:Tj|'|\"|TJ)", blob):
                    s = lit.decode("latin-1", errors="ignore").strip()
                    if s:
                        extracted_parts.append(s)
            if extracted_parts:
                text_chunks.append(" ".join(extracted_parts))
            page_count = max(page_count, len(re.findall(rb"/Type\s*/Page(?![a-zA-Z0-9])", file_bytes)) or 1)
            method = "stdlib_pdf"

        full_text = "\n".join(text_chunks).strip()
        is_scanned = len(full_text) < 20
        return {
            "page_count": page_count,
            "extraction_method": method,
            "extracted_text": full_text,
            "text_length": len(full_text),
            "is_scanned_image_only": is_scanned,
            "text_preview": full_text[:500] if full_text else "",
        }

    def detect_document_type(self, text: str, expected_type: str = "") -> dict:
        """
        Identify likely document type from extracted PDF text using shipping document keywords.
        """
        low = str(text or "").lower()
        signatures = {
            "commercial_invoice": ["commercial invoice", "invoice no", "invoice #", "invoice date", "unit price", "total amount", "seller", "buyer"],
            "packing_list": ["packing list", "gross weight", "net weight", "cartons", "packages", "dimensions", "cbm", "measurement", "package count"],
            "certificate_of_origin": ["certificate of origin", "chamber of commerce", "country of origin", "hereby certifies", "origin criteria", "exporter declaration"],
            "bill_of_lading": ["bill of lading", "b/l no", "shipper", "consignee", "notify party", "port of loading", "port of discharge", "vessel", "ocean bill"],
        }
        scores = {}
        for dtype, kws in signatures.items():
            hits = [kw for kw in kws if kw in low]
            scores[dtype] = len(hits)

        best_type = max(scores, key=lambda k: scores[k]) if scores else "unknown"
        best_score = scores.get(best_type, 0)
        if best_score == 0:
            detected = "unclassified"
            confidence = "low"
        elif best_score >= 3:
            detected = best_type
            confidence = "high"
        else:
            detected = best_type
            confidence = "moderate"

        exp_clean = str(expected_type or "").strip().lower()
        matches_slot = (detected == exp_clean) or (detected == "unclassified") or (scores.get(exp_clean, 0) >= best_score - 1)
        return {
            "detected_type": detected,
            "expected_type": exp_clean,
            "confidence": confidence,
            "matches_expected_slot": bool(matches_slot),
            "keyword_scores": scores,
        }

    def extract_shipment_fields_from_text(self, text: str) -> dict:
        """
        Extract shipment attributes from PDF text when present: invoice reference,
        HS code candidates, gross weight (kg), container/package quantities, Incoterms, and ports.
        """
        raw = str(text or "")
        low = raw.lower()

        inv_matches = []
        for pat in [
            r"(?:commercial\s+invoice\s*(?:no\.?|number|ref\.?|#)|invoice\s*(?:no\.?|number|ref\.?|#))[:\s#-]*([A-Z0-9][A-Z0-9\-/]{2,24})",
            r"\b(INV[-\s]?[0-9]{2,4}[-\s]?[A-Z0-9]{2,12})\b",
        ]:
            for m in re.findall(pat, raw, flags=re.IGNORECASE):
                val = re.sub(r"\s+", "-", str(m).strip().upper())
                if val not in inv_matches and not val.isdigit():
                    inv_matches.append(val)

        hs_matches = []
        for pat in [
            r"(?:hs\s*code|h\.s\.?\s*code|tariff\s*(?:code|no\.?)|harmonized\s*code)[:\s#-]*([0-9]{4}(?:[.\-\s]?[0-9]{2,6})?)",
        ]:
            for m in re.findall(pat, raw, flags=re.IGNORECASE):
                cleaned = re.sub(r"\s+", "", str(m).strip())
                if cleaned not in hs_matches:
                    hs_matches.append(cleaned)

        weights_kg = []
        for num_str, unit in re.findall(r"([0-9][0-9,\.]*)\s*(kgs?|kilograms?|mt|metric\s*tons?)\b", low):
            try:
                num = float(num_str.replace(",", ""))
                if num > 0:
                    if unit.startswith("m"):
                        num *= 1000.0
                    weights_kg.append(round(num, 2))
            except ValueError:
                pass

        quantities = []
        for qty_str, unit in re.findall(
            r"([0-9][0-9,]*)\s*(teus?|containers?|cartons?|ctns?|pkgs?|packages?|pallets?|pcs|units?)\b",
            low,
        ):
            quantities.append(f"{qty_str} {unit}")

        incoterms_found = []
        for inc in re.findall(r"\b(CIF|FOB|EXW|DDP)\b", raw.upper()):
            if inc not in incoterms_found:
                incoterms_found.append(inc)

        desc_snippets = []
        for line in raw.splitlines():
            s = line.strip()
            if any(k in s.lower() for k in ("description of goods", "cargo description", "goods:", "commodity:", "product:")):
                desc_snippets.append(s[:160])

        return {
            "invoice_numbers": inv_matches[:5],
            "hs_codes": hs_matches[:5],
            "weights_kg": weights_kg[:5],
            "quantities": quantities[:6],
            "incoterms": incoterms_found[:3],
            "cargo_lines": desc_snippets[:4],
        }

    def screen_uploaded_document(
        self,
        document_type: str,
        file_bytes: bytes,
        validation_meta: dict,
        booking: dict,
    ) -> dict:
        """
        Post-upload Customs Agent screening for an individual PDF document.
        Extracts text & shipment fields, compares against booking details, detects
        missing data or discrepancies, and produces preliminary admin recommendations.
        Status returned is UPLOADED or NEEDS_REVIEW (never ADMIN_APPROVED).
        """
        clean_type = str(document_type or "").strip().lower()
        extract = self.extract_pdf_text(file_bytes)
        text = extract.get("extracted_text", "")
        type_check = self.detect_document_type(text, clean_type)
        fields = self.extract_shipment_fields_from_text(text)

        missing_info = []
        inconsistencies = []
        recommendations = []

        if extract["is_scanned_image_only"]:
            missing_info.append("Minimal selectable text found in PDF (likely scanned/image-based document; OCR unavailable locally).")
            recommendations.append("Administrator must visually inspect the PDF preview before approving.")

        if not type_check["matches_expected_slot"]:
            inconsistencies.append(
                f"Uploaded PDF appears closer to '{type_check['detected_type'].replace('_', ' ').title()}' "
                f"rather than '{clean_type.replace('_', ' ').title()}'."
            )
            recommendations.append("Verify the uploaded PDF matches the expected document slot or request re-upload.")

        b_inv = str(booking.get("invoice_number") or "").strip().upper()
        b_hs = re.sub(r"[^0-9]", "", str(booking.get("hs_code") or ""))
        b_weight = booking.get("cargo_weight_kg")
        b_incoterm = str(booking.get("incoterm") or "").strip().upper()
        b_origin = str(booking.get("origin") or "").strip().lower()
        b_dest = str(booking.get("destination") or "").strip().lower()
        b_cargo_desc = str(booking.get("cargo_desc") or "").strip().lower()

        if clean_type == "commercial_invoice" and not extract["is_scanned_image_only"]:
            if not fields["invoice_numbers"]:
                missing_info.append("No Commercial Invoice number pattern detected inside uploaded PDF.")
            elif b_inv and b_inv not in [x.upper() for x in fields["invoice_numbers"]]:
                inconsistencies.append(
                    f"Booking invoice ref '{b_inv}' differs from extracted PDF invoice ref(s): {', '.join(fields['invoice_numbers'])}."
                )

        if fields["hs_codes"]:
            extracted_hs_digits = [re.sub(r"[^0-9]", "", x) for x in fields["hs_codes"]]
            if b_hs and not any(d[:4] == b_hs[:4] for d in extracted_hs_digits if len(d) >= 4):
                inconsistencies.append(
                    f"Booking HS Code '{booking.get('hs_code')}' differs from extracted PDF HS Code(s): {', '.join(fields['hs_codes'])}."
                )
            elif not b_hs:
                recommendations.append(
                    f"Customer omitted optional HS Code at booking; PDF lists candidate HS code(s): {', '.join(fields['hs_codes'])}. Confirm accuracy before filing."
                )
        elif not b_hs and clean_type in ("commercial_invoice", "packing_list"):
            missing_info.append("No HS Code supplied at booking or detected in uploaded PDF.")
            recommendations.append("Request HS tariff classification from shipper if required for customs export declaration.")

        if fields["weights_kg"] and b_weight not in (None, ""):
            try:
                bw = float(b_weight)
                if bw > 0 and not any(abs(w - bw) / bw <= 0.20 for w in fields["weights_kg"]):
                    inconsistencies.append(
                        f"Declared booking gross weight ({bw:,.1f} kg) differs from PDF extracted weight(s): {', '.join(f'{w:,.1f} kg' for w in fields['weights_kg'])}."
                    )
            except (TypeError, ValueError):
                pass
        elif clean_type == "packing_list" and not extract["is_scanned_image_only"] and not fields["weights_kg"]:
            missing_info.append("No gross/net weight (kg/MT) extracted from Packing List PDF.")

        if fields["incoterms"] and b_incoterm and b_incoterm not in fields["incoterms"]:
            inconsistencies.append(
                f"Booking Incoterm '{b_incoterm}' differs from Incoterm(s) mentioned in PDF: {', '.join(fields['incoterms'])}."
            )

        text_low = text.lower()
        if not extract["is_scanned_image_only"]:
            if b_origin and b_origin not in text_low and b_dest and b_dest not in text_low and clean_type in ("bill_of_lading", "certificate_of_origin"):
                missing_info.append(
                    f"Neither origin port ({booking.get('origin')}) nor destination port ({booking.get('destination')}) appeared in extracted document text."
                )
            if b_cargo_desc:
                cargo_tokens = [w for w in re.findall(r"[a-zA-Z]{4,}", b_cargo_desc) if w not in ("cargo", "goods", "shipment")]
                if cargo_tokens and not any(tok in text_low for tok in cargo_tokens):
                    recommendations.append(
                        f"Verify goods description matches booking declaration ('{booking.get('cargo_desc')}')."
                    )

        rest_check = self.validate_restricted_cargo(
            cargo_type=booking.get("cargo_type", ""),
            cargo_desc=f"{booking.get('cargo_desc', '')} {text[:2500]}",
            hs_code=booking.get("hs_code") or (fields["hs_codes"][0] if fields["hs_codes"] else ""),
        )
        if rest_check["is_restricted"]:
            inconsistencies.extend(f"Restricted Cargo Screening Alert: {r['title']} [{r['source']}]" for r in rest_check["matched_rules"])
            recommendations.append("Escalate for dangerous goods / export license verification prior to booking approval.")
        elif rest_check["review_required"]:
            recommendations.extend(rest_check["review_reasons"])

        if validation_meta.get("risk_warnings"):
            inconsistencies.extend(validation_meta["risk_warnings"])

        needs_review = bool(extract["is_scanned_image_only"] or inconsistencies or missing_info or rest_check["is_restricted"] or rest_check["review_required"])
        screening_status = "NEEDS_REVIEW" if needs_review else "UPLOADED"

        if not recommendations:
            recommendations.append(
                "Automated PDF extraction matched basic structure without obvious conflicts. Administrator visual verification still required."
            )

        return {
            "screening_status": screening_status,
            "screening_note": "Preliminary automated PDF check only — not administrator approval and NOT official customs clearance.",
            "file_validation": {
                "page_count": extract["page_count"],
                "extraction_method": extract["extraction_method"],
                "is_scanned_image_only": extract["is_scanned_image_only"],
                "file_size_bytes": validation_meta.get("file_size_bytes"),
                "malware_scan": validation_meta.get("malware_scan"),
            },
            "detected_document_type": type_check["detected_type"],
            "document_type_confidence": type_check["confidence"],
            "matches_expected_slot": type_check["matches_expected_slot"],
            "extracted_fields": fields,
            "text_preview": extract["text_preview"],
            "missing_info": missing_info,
            "inconsistencies": inconsistencies,
            "recommendations": recommendations,
        }

    def screen_booking_documents(self, booking: dict, latest_docs: list, requirements: dict) -> dict:
        """
        Aggregate automated Customs Agent screening across all uploaded/missing documents
        of a booking for display in the Admin Verification workspace.
        """
        missing_expected = []
        missing_optional = []
        inconsistencies = []
        recommendations = []
        extracted_summary = {
            "invoice_numbers": [],
            "hs_codes": [],
            "weights_kg": [],
            "quantities": [],
        }

        for doc in latest_docs or []:
            dt = doc.get("document_type")
            label = doc.get("label") or dt
            req_meta = (requirements or {}).get(dt, {})
            req_level = req_meta.get("requirement_level", "conditional")
            admin_st = str(doc.get("admin_status") or "NOT_UPLOADED").upper()
            scr = doc.get("screening_result") or {}

            if admin_st == "NOT_REQUIRED":
                continue

            if int(doc.get("version") or 0) == 0 or admin_st == "NOT_UPLOADED":
                if req_level == "expected" and not req_meta.get("later_stage"):
                    missing_expected.append(label)
                else:
                    missing_optional.append(label)
                continue

            ef = scr.get("extracted_fields") or {}
            for k in ("invoice_numbers", "hs_codes", "weights_kg", "quantities"):
                for val in ef.get(k) or []:
                    if val not in extracted_summary[k]:
                        extracted_summary[k].append(val)

            for inc in scr.get("inconsistencies") or []:
                inconsistencies.append(f"[{label} v{doc.get('version')}] {inc}")
            for miss in scr.get("missing_info") or []:
                inconsistencies.append(f"[{label} v{doc.get('version')}] {miss}")
            for rec in scr.get("recommendations") or []:
                if rec not in recommendations:
                    recommendations.append(f"[{label}] {rec}")

        if not str(booking.get("hs_code") or "").strip():
            recommendations.append("Shipper submitted booking without optional HS Code; request HS classification if needed prior to customs filing.")

        hs_eval = self.validate_hs_code(
            hs_code=booking.get("hs_code") or "",
            cargo_type=booking.get("cargo_type") or "",
            cargo_desc=booking.get("cargo_desc") or "",
            hs_required=False,
        )
        rest_eval = self.validate_restricted_cargo(
            cargo_type=booking.get("cargo_type") or "",
            cargo_desc=booking.get("cargo_desc") or "",
            hs_code=booking.get("hs_code") or "",
            hs_result=hs_eval,
        )
        if rest_eval["is_restricted"]:
            for mr in rest_eval["matched_rules"]:
                inconsistencies.append(f"Restricted Cargo Alert: {mr['title']} ({mr['source']})")
        elif rest_eval["review_required"]:
            inconsistencies.extend(rest_eval["review_reasons"])

        return {
            "screening_stage": "Customs Agent Preliminary Document Screening (Admin Review Required)",
            "hs_code_assessment": hs_eval,
            "restricted_cargo_findings": rest_eval,
            "missing_expected_documents": missing_expected,
            "later_or_conditional_unuploaded": missing_optional,
            "inconsistencies": inconsistencies,
            "recommendations": recommendations,
            "extracted_summary": extracted_summary,
        }
