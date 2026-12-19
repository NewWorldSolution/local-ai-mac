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
    def test_optional_paths(self):
        worker.optional_engines({})
        self.assertFalse(worker.mag_present())
        with self.assertRaises(ValueError):
            worker.optional_engines(dict(enableMagnitude=True,magnitude={'home':'relative'}))
        with self.assertRaises(ValueError):
            worker.optional_engines(dict(enableStrata=True))
        worker.optional_engines(dict(enableStrata=True,strata=dict(resources='/fiction/Resources',profile='/fiction/split.json',tokenizer='/fiction/tokenizer',tag='Example')))
        self.assertEqual(worker.MODELS['4'][0],'Example')
        worker.optional_engines({})
        self.assertIsNone(worker.STRATA_PROFILE)
    def test_public_limits(self):
        import plistlib
        root=Path(__file__).resolve().parents[1]
        for doc in ('README.md','docs/MAC.md'):
            text=(root/doc).read_text()
            for item in ('no OS sandbox for the worker or engine','no app-level encryption at rest','no hardened runtime','runs a local web server'):
                self.assertIn(item,text)
        info=plistlib.loads((root/'src/Info.plist').read_bytes())
        self.assertIn('NewWorldSolution',info['NSHumanReadableCopyright'])
