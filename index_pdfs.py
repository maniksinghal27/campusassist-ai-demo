"""Build the local search index from approved PDF text (python3 with pypdf)."""
from pathlib import Path
import json
import re
from pypdf import PdfReader

assets = Path(__file__).parent / "assets"
index = {}
for campus in ("VIT-A", "VIT-B"):
    for page, source in enumerate(PdfReader(assets / f"{campus}.pdf").pages, 1):
        text = source.extract_text()
        if not text.startswith(campus + " "):
            raise ValueError("Wrong campus")
        label = re.search(r"Sample circular\s+(\w+)\s+/\s+v(\d+)\n([^\n]+)", text)
        passage, detail = text.split("\nNOTICE\n")[1].split("\nGUIDANCE\n")
        key = f"{campus}/{label[1]}/{label[2]}"
        if key in index:
            raise ValueError("Duplicate circular " + key)
        index[key] = dict(page=page, title=label[3], passage=" ".join(passage.split()),
                          detail=" ".join(detail.split("CampusAssist AI")[0].split()))
(assets / "passages.json").write_text(json.dumps(index, indent=2, ensure_ascii=False)+"\n")
