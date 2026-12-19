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
    def test_mac_package(self):
        import hashlib, os, package_mac
        from zipfile import ZipFile
        root=Path(tempfile.mkdtemp()).resolve()
        bundle=root/'build'/'Local AI Mac.app'
        contents=bundle/'Contents'
        with self.assertRaises(ValueError):
            package_mac.package(root)
        for part in ('Info.plist','MacOS/LocalAI','_CodeSignature/CodeResources','Resources/fiction.txt'):
            path=contents/part
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_bytes(b'fictional fixture')
        (root/'build'/'outside.txt').write_text('must stay outside')
        executable=contents/'MacOS'/'LocalAI'
        executable.chmod(0o755)
        archive,checksum=package_mac.package(root)
        self.assertEqual(archive,root/'dist'/package_mac.MAC_PACKAGE)
        self.assertEqual(checksum.name,package_mac.MAC_PACKAGE+'.sha256')
        data=archive.read_bytes()
        expected=hashlib.sha256(data).hexdigest()+'  '+archive.name+'\n'
        self.assertEqual(checksum.read_text(),expected)
        with ZipFile(archive) as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(set(z.namelist()),{p.relative_to(bundle.parent).as_posix()
                                               for p in contents.rglob('*') if p.is_file()})
            name=executable.relative_to(bundle.parent).as_posix()
            self.assertEqual(z.read(name),b'fictional fixture')
            if os.name=='posix':
                self.assertTrue(z.getinfo(name).external_attr >> 16 & 0o100)
        with self.assertRaises(FileExistsError):
            package_mac.package(root)
        self.assertEqual(archive.read_bytes(),data)
        self.assertEqual(checksum.read_text(),expected)

    def test_public_limits(self):
        import plistlib
        root=Path(__file__).resolve().parents[1]
        limit=next(line for line in (root/'README.md').read_text().splitlines() if line.startswith('**Public edition limits**'))
        for doc in ('README.md','docs/MAC.md','docs/PORTABLE.md'):
            text=(root/doc).read_text()
            self.assertIn(limit,text,doc)
            for item in ('no OS sandbox for the worker or engine','no app-level encryption at rest','no hardened runtime','runs a local web server'):
                self.assertIn(item,text)
        info=plistlib.loads((root/'src/Info.plist').read_bytes())
        self.assertIn('NewWorldSolution',info['NSHumanReadableCopyright'])
    def test_chat_config(self):
        folder=Path(tempfile.mkdtemp()).resolve()
        manifest=folder/'fiction'
        digest='a'*64
        manifest.write_text(json.dumps({'config':{'digest':'sha256:'+digest}}))
        blob=folder/'blobs'/('sha256-'+digest)
        blob.parent.mkdir()
        with patch.object(worker,'M',folder):
            for config,expect in [({'capabilities':['embedding']},False),({'capabilities':['completion']},True),
                ({'model_families':['bert']},False),({'model_family':'fiction'},True),
                ({'capabilities':'completion'},False),({'remote_host':'example'},False)]:
                blob.write_text(json.dumps(config))
                self.assertEqual(worker.chat_manifest(manifest,'fiction'),expect)
        worker.require_chat([dict(name='fiction',capabilities=['completion'])],'fiction')
        with self.assertRaisesRegex(RuntimeError,'chat support'):
            worker.require_chat([dict(name='fiction',capabilities=['embedding'])],'fiction')
    def test_require_chat_manifest_fallback(self):
        folder=Path(tempfile.mkdtemp()).resolve()
        name='fiction.example/library/garden:tiny'
        row={'name':name}
        manifest=folder/'garden'
        other=folder/'other'
        other.write_text(json.dumps({'capabilities':['completion']}))
        manifests={'model:'+name:manifest,'model:garden:tiny':other}
        with patch.object(worker,'M',folder),patch.dict(worker.MANIFESTS,manifests,clear=True):
            for caps in (None,[],['embedding']):
                manifest.write_text(json.dumps({'capabilities':['embedding']}))
                request=row if caps is None else dict(row,capabilities=caps)
                with self.assertRaisesRegex(RuntimeError,'chat support'):
                    worker.require_chat([request],name)
            manifest.write_text(json.dumps({'capabilities':['completion']}))
            with patch.object(worker,'chat_manifest',wraps=worker.chat_manifest) as check:
                worker.require_chat([row],name)
                check.assert_called_once_with(manifest,name)
                worker.require_chat([dict(row,capabilities=[])],name)
                self.assertEqual(check.call_count,2)
                with self.assertRaisesRegex(RuntimeError,'chat support'):
                    worker.require_chat([dict(row,capabilities=['embedding'])],name)
                worker.require_chat([dict(row,capabilities=['completion'])],name)
                self.assertEqual(check.call_count,2)
            manifest.write_text('{')
            with self.assertRaisesRegex(RuntimeError,'chat support'):
                worker.require_chat([row],name)
            with self.assertRaisesRegex(RuntimeError,'chat support'):
                worker.require_chat([{'name':'absent:latest'}],'absent:latest')
            with self.assertRaisesRegex(RuntimeError,'not found'):
                worker.require_chat([row],'garden:tiny')

    def test_require_chat_config_family_without_capabilities(self):
        import hashlib
        folder=Path(tempfile.mkdtemp()).resolve()
        (folder/'blobs').mkdir()
        tag='garden:tiny'
        row={'name':tag}
        manifest=folder/'manifest'
        with patch.object(worker,'M',folder),patch.dict(worker.MANIFESTS,{'model:'+tag:manifest},clear=True):
            for family in ('llama','nomic-bert'):
                with self.subTest(model_family=family):
                    config=json.dumps({'model_family':family}).encode()
                    digest=hashlib.sha256(config).hexdigest()
                    (folder/'blobs'/('sha256-'+digest)).write_bytes(config)
                    manifest.write_text(json.dumps({'config':{'digest':'sha256:'+digest}}))
                    if family=='llama':
                        worker.require_chat([row],tag)
                    else:
                        with self.assertRaisesRegex(RuntimeError,'chat support'):
                            worker.require_chat([row],tag)

    def test_deletion_disclosure(self):
        for doc in ('docs/MAC.md','docs/PORTABLE.md','src/help.js','src/workspace.js'):
            self.assertIn('Deleted text can remain on disk',(Path(__file__).resolve().parents[1]/doc).read_text())
