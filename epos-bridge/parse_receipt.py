"""
parse_receipt.py — turn a captured EPOS "NEW ORDER" print job into a structured
order dict ready to insert into Supabase (orders + order_line_items +
line_item_addons).

The till prints labelled tickets over the network (raw ESC/POS on TCP :9100).
This parser strips the ESC/POS control bytes and reads the labelled fields. The
ticket carries a time but no date, so the capture date is stamped on.

Tuned to the observed format (Smethwick branch). If the layout differs on other
receipts (multi-item, add-ons/modifiers, dine-in), send samples and adjust the
ITEMS section handling — everything else is label-driven and stable.
"""
import re
import json
from datetime import datetime

MONEY = re.compile(r"£?\s*(\d+\.\d{2})")
ITEM_LINE = re.compile(r"^\s*(\d+)\s*x\s+(.*?)\s*(?:£\s*(\d+\.\d{2}))?\s*$", re.IGNORECASE)
SEP = re.compile(r"^[-=_\s]*$")  # dashed separators / blank

# Map the till's order types to the dashboard's channel values.
CHANNEL_MAP = {"delivery": "delivery", "collection": "takeaway", "takeaway": "takeaway",
               "dine in": "dine-in", "dine-in": "dine-in", "eat in": "dine-in", "online": "online"}


def _clean(raw_bytes_or_str):
    """Decode + strip ESC/POS control bytes, keep printable text lines."""
    if isinstance(raw_bytes_or_str, bytes):
        text = raw_bytes_or_str.decode("cp437", errors="ignore")  # ESC/POS default codepage
    else:
        text = raw_bytes_or_str
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    out = []
    for line in text.split("\n"):
        # drop ESC (0x1b) / GS (0x1d) command sequences and other control bytes
        cleaned = "".join(ch for ch in line if ch == "\t" or 32 <= ord(ch) < 127)
        out.append(cleaned.rstrip())
    return out


def _field(line):
    return line.split(":", 1)[1].strip() if ":" in line else ""


def parse_receipt(raw, capture_dt=None, location_id="smethwick"):
    capture_dt = capture_dt or datetime.now()
    lines = _clean(raw)

    order = {
        "location_id": location_id,
        "reference": None, "time": None, "date": capture_dt.strftime("%Y-%m-%d"),
        "channel": "takeaway", "status": "new", "payment": "Card",
        "customer_name": "", "customer_phone": "", "notes": "",
        "total": 0.0, "lines": [],
    }
    address = ""
    in_items = False
    cur = None  # current line item (to attach following modifier lines as add-ons)

    for line in lines:
        low = line.lower().strip()
        if not low:
            continue

        if low.startswith("order #"):
            order["reference"] = re.sub(r"[^0-9A-Za-z-]", "", _field(line)) or None
        elif low.startswith("time"):
            t = _field(line)
            order["time"] = t[:5] if len(t) >= 5 else t          # HH:MM
        elif low.startswith("name"):
            order["customer_name"] = _field(line)
        elif low.startswith("phone"):
            order["customer_phone"] = _field(line)
        elif low.startswith("type"):
            order["channel"] = CHANNEL_MAP.get(_field(line).lower(), _field(line).lower())
        elif low.startswith("address"):
            address = _field(line)
        elif low.startswith("total"):
            m = MONEY.search(line)
            if m:
                order["total"] = float(m.group(1))
            in_items = False
            cur = None
        elif low.startswith("notes"):
            note = _field(line)
            # the till uses Notes for the payment method on these tickets
            if note.lower() in ("card", "cash"):
                order["payment"] = note.capitalize()
            else:
                order["notes"] = note
            in_items = False
            cur = None
        elif low.startswith("items"):
            in_items = True
        elif in_items:
            if SEP.match(line):
                continue
            m = ITEM_LINE.match(line)
            if m:
                qty = int(m.group(1))
                name = m.group(2).strip()
                price = float(m.group(3)) if m.group(3) else None
                cur = {"item_name": name, "qty": qty, "unit_price": price,
                       "line_total": (price * qty) if price is not None else None, "addons": []}
                order["lines"].append(cur)
            elif cur is not None:
                # an indented continuation line = a modifier / add-on
                mp = MONEY.search(line)
                addon = {"name": MONEY.sub("", line).strip(" +-\t"),
                         "price": float(mp.group(1)) if mp else 0.0}
                if addon["name"]:
                    cur["addons"].append(addon)

    # "Address: Collection" overrides Type when the customer collects.
    if address.strip().lower() == "collection":
        order["channel"] = "takeaway"
    elif address.strip():
        order["notes"] = (order["notes"] + " | " if order["notes"] else "") + "Addr: " + address

    order["qty"] = sum(l["qty"] for l in order["lines"])
    # keep the phone in notes since the schema has no phone column
    if order["customer_phone"]:
        order["notes"] = (order["notes"] + " | " if order["notes"] else "") + "Tel: " + order["customer_phone"]
    return order


# --- self-test against the captured Smethwick receipt ------------------------
if __name__ == "__main__":
    SAMPLE = """
        *** NEW ORDER ***
        ------------------

Order #: 72
Time:    15:33:52
Name:    saved
Phone:   +447923696487
Type:    delivery
Address: Collection
--------------------------------

ITEMS:
  1x Tandoori Chicken (15")            £12.49
--------------------------------

TOTAL: £12.49
--------------------------------

Notes: card
--------------------------------

        Thank you!
"""
    result = parse_receipt(SAMPLE, capture_dt=datetime(2026, 7, 3, 15, 33))
    print(json.dumps(result, indent=2))
