# Run only against a disposable, network-isolated PostgreSQL container.
from pathlib import Path
import subprocess,time,secrets,uuid
root=Path(__file__).resolve().parents[1]
name='moulaplanner-web-test-'+uuid.uuid4().hex[:12]
def run(args,**kw):return subprocess.run(args,capture_output=True,check=True,**kw)
try:
 run(['docker','run','--rm','--detach','--network','none','--name',name,'-e','POSTGRES_PASSWORD='+secrets.token_urlsafe(24),'postgres:17.11'])
 for _ in range(100):
  if subprocess.run(['docker','exec',name,'pg_isready','-h','127.0.0.1','-U','postgres'],capture_output=True).returncode==0:break
  time.sleep(.25)
 else:raise RuntimeError('Isolated PostgreSQL did not become ready')
 for path in [root/'tests/sql-fixture.sql',root/'server/web-access-PROPOSE.sql',root/'tests/sql-assertions.sql']:
  result=subprocess.run(['docker','exec','-i',name,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres'],input=path.read_bytes(),capture_output=True)
  stdout=result.stdout.decode('utf-8','replace');stderr=result.stderr.decode('utf-8','replace')
  if result.returncode:print(path.name,stdout,stderr);raise RuntimeError('SQL check failed')
  if path.name=='sql-assertions.sql':print(stderr);print(stdout[-180:])
 print('Disposable PostgreSQL security and native regression checks passed')
finally:
 if name.startswith('moulaplanner-web-test-'):subprocess.run(['docker','stop','--time','3',name],capture_output=True)
