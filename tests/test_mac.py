from pathlib import Path
import tempfile,unittest,json
from unittest.mock import patch
from src import worker

class Discovery(unittest.TestCase):
    def test_registries(self):
        base=Path(tempfile.mkdtemp()).resolve()
        m=base/'models'
        for registry,name,caps in [('registry.ollama.ai','fable',[]),('local.example','fable',[]),('local.example','hidden',['embedding']),('local.example','bge-large',[])]:
            p=m/'manifests'/registry/'library'/name/'small'
            p.parent.mkdir(parents=True,exist_ok=True)
            p.write_text(json.dumps({'capabilities':caps}))
        with patch.object(worker,'ROOT',base),patch.dict(worker.os.environ,OLLAMA_MODELS=str(m)):
            worker.discover()
            self.assertEqual(set(worker.MODELS),{'model:fable:small','model:local.example/library/fable:small'})
        self.assertEqual(worker.local_version({'version':'1.2.3-rc1'}),'1.2.3-rc1')
        with self.assertRaises(RuntimeError):worker.local_version({})
