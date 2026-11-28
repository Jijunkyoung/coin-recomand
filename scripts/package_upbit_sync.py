"""Build the public installer; never include a user's local configuration."""
from pathlib import Path
import base64, hashlib, io, json, zipfile
FILES = ['install-upbit-sync.cmd','sync-upbit-now.cmd','Setup-UpbitSync.ps1','Sync-UpbitPortfolio.ps1','Launch-UpbitSync.ps1','Upbit-Api.ps1','README.md']
def package():
    source=Path('tools/upbit-local-sync');buffer=io.BytesIO()
    with zipfile.ZipFile(buffer,'w',zipfile.ZIP_DEFLATED) as archive:
        for name in FILES:
            item=zipfile.ZipInfo(name,(2026,11,28,0,0,0));item.compress_type=zipfile.ZIP_DEFLATED
            archive.writestr(item,(source/name).read_bytes())
    data=buffer.getvalue();Path('docs/downloads').mkdir(exist_ok=True)
    Path('docs/downloads/upbit-browser-sync.zip').write_bytes(data)
    Path('docs/data/upbit-sync-package.json').write_text(json.dumps({'encoding':'base64','sha256':hashlib.sha256(data).hexdigest(),'content':base64.b64encode(data).decode()},separators=(',',':'))+'\n')
if __name__=='__main__':package()
