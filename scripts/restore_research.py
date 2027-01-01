"""Restore the rolling research ledger; fail closed on API/expiry/corruption errors."""
import io
import json
import os
import sys
from pathlib import Path
import zipfile

import requests


def main(stock=False):
    artifact_name = "stock-research-ledger-v1" if stock else "research-ledger-v1"
    path = Path("research-state/stock-state.json" if stock else "research-state/state.json")
    repo = os.environ["GITHUB_REPOSITORY"]
    token = os.environ["GH_API_TOKEN"]
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}
    api = f"https://api.github.com/repos/{repo}"
    response = requests.get(f"{api}/actions/artifacts", headers=headers,
                            params={"name": artifact_name, "per_page": 100}, timeout=30)
    response.raise_for_status()
    artifacts = [a for a in response.json()["artifacts"]
                 if a["name"] == artifact_name and a.get("workflow_run", {}).get("head_branch") == "main"]
    if not artifacts:
        # Explicit bootstrap prevents silently resetting missing/expired history.
        print("No research ledger found. Bootstrap requires RESEARCH_ALLOW_BOOTSTRAP=true.")
        if os.getenv("RESEARCH_ALLOW_BOOTSTRAP") != "true":
            raise RuntimeError("Research history missing; explicitly authorize first-run bootstrap")
        return
    latest = max(artifacts, key=lambda a: a["created_at"])
    if latest["expired"]:
        raise RuntimeError("Latest research ledger expired; restore a backup instead of resetting history")
    response = requests.get(f"{api}/actions/artifacts/{latest['id']}/zip", headers=headers, timeout=60)
    response.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        payload = archive.read(path.name)
    state = json.loads(payload)
    valid = all(isinstance(state.get(market), list) for market in ("kr", "us")) if stock else isinstance(state.get("records"), list)
    if state.get("schema_version") != 1 or not valid:
        raise ValueError("Invalid research ledger")
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(payload)
    print(f"Restored {artifact_name}")


if __name__ == "__main__":
    main(stock=sys.argv[1:] == ["--stocks"])
