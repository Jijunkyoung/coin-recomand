"""Package the public XLSX template for JSON-only dashboard asset relays.

The original binary remains available for PC exports. This file contains only
blank/example template data, never an owner's holdings or authentication values.
"""
from pathlib import Path
import base64
import hashlib
import json


def package_template(source="docs/assets/stock-portfolio-history-template.xlsx", target="docs/data/portfolio-excel-template.json"):
    data = Path(source).read_bytes()
    if not data.startswith(b"PK"):
        raise ValueError("Expected an XLSX ZIP template")
    document = {"schema_version": 1, "encoding": "base64", "mime_type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "filename": Path(source).name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest(),
                "content": base64.b64encode(data).decode("ascii")}
    Path(target).write_text(json.dumps(document, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    package_template()
