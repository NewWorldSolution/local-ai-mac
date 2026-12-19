import unittest
from unittest.mock import patch
from portable import server

class Portable(unittest.TestCase):
    def test_code(self):
        with patch.object(server.time,'monotonic',return_value=1):
            code=server.issue_code()
            self.assertIsNone(server.exchange('fictional'))
            self.assertEqual(server.exchange(code),server.TOKEN)
            self.assertIsNone(server.exchange(code))
            expired=server.issue_code()
        with patch.object(server.time,'monotonic',return_value=181):
            self.assertIsNone(server.exchange(expired))
    def test_launcher_enter(self):
        old=server.issue_code()
        inputs=iter(['ignore','','other'])
        def read():
            try:return next(inputs)
            except StopIteration:raise EOFError
        with patch('builtins.print') as output:
            server.refresh_codes(read)
            output.assert_called_once()
            fresh=output.call_args.args[1]
        self.assertIsNone(server.exchange(old))
        self.assertEqual(server.exchange(fresh),server.TOKEN)
        self.assertIsNone(server.exchange(fresh))

    def test_removal(self):
        import tempfile,contextlib
        from pathlib import Path
        statements=[]
        with patch.object(server,'STORE',Path(tempfile.mkdtemp())):
            real=server.database
            def tracked():
                db=real()
                db.set_trace_callback(statements.append)
                return db
            with contextlib.closing(real()) as db:
                self.assertEqual(db.execute('PRAGMA secure_delete').fetchone()[0],1)
            with patch.object(server,'database',tracked):
                cid='1'*32
                record=dict(name='Fable',picks=[1],turns=[{'prompt':'Meadow','outputs':[]}])
                item=server.request(dict(action='saveSession',id=cid,record=record))['item']
                delete=dict(action='deleteSession',id=cid,previous=item['updated'])
                self.assertEqual(server.request(delete)['kind'],'sessionError')
                self.assertEqual(server.request(dict(delete,confirmed=True))['kind'],'chatDeleted')
                self.assertFalse(server.request(dict(action='searchSessions',query='Meadow',key='test'))['results'])
                state=dict(version=1,settings={},drafts=[],projects=[dict(id='fiction')])
                req=dict(action='storeWorkspace',state=state,rev=0)
                self.assertEqual(server.request(req)['rev'],1)
                state['projects']=[]
                req['rev']=1
                self.assertEqual(server.request(req)['kind'],'workspaceError')
                self.assertEqual(server.request(dict(req,removal=True,projectID='fiction'))['rev'],2)
                self.assertEqual(statements.count('VACUUM'),2)
    def test_failed_delete_then_settings(self):
        import tempfile
        from pathlib import Path
        with patch.object(server,'STORE',Path(tempfile.mkdtemp())):
            state=dict(version=1,settings={},drafts=[],projects=[dict(id='fiction')])
            request=dict(action='storeWorkspace',state=state,rev=0)
            self.assertEqual(server.request(request)['rev'],1)
            state['projects']=[]
            request.update(removal=True,projectID='fiction',rev=1)
            with patch.object(server,'LIMIT',1):
                self.assertEqual(server.request(request)['kind'],'workspaceError')
            self.assertEqual(server.request(dict(action='loadWorkspace'))['state']['projects'],[dict(id='fiction')])
            state['settings']['theme']='dark'
            self.assertEqual(server.request(request)['kind'],'workspaceStored')
            self.assertEqual(server.request(dict(action='loadWorkspace'))['state'],state)

    def test_release_docs(self):
        from portable import package
        self.assertIn('LICENSE',package.FILES)
        self.assertIn('2026 NewWorldSolution',(package.ROOT/'LICENSE').read_text())
        for file,name in [('MAC.md','Gatekeeper'),('PORTABLE.md','SmartScreen'),('PORTABLE.md','LocalCache')]:
            self.assertIn(name,(package.ROOT/'docs'/file).read_text())
    def test_version_gate(self):
        with patch.object(server,'memory',return_value=(10,5,0)),patch.object(server,'local_api',return_value={'version':'unknown'}) as api:
            self.assertIn('version',server.status()['setup'])
            api.assert_called_once_with('version')
        self.assertFalse(server.chat_candidate(dict(name='example:small',capabilities=['embedding'])))
    def test_compare_wait(self):
        states=[dict(conflict='busy',setup='',models={'example':{'fits':False}})]*13+[dict(conflict='',setup='done',models={})]
        phases=[]
        with patch.object(server,'status',side_effect=states),patch.object(server.CANCEL,'wait',return_value=False):
            with self.assertRaisesRegex(server.Problem,'done'):
                server.infer({'id':'example'},[],8192,2048,lambda kind,**data:phases.append(data['text']),False)
        self.assertTrue(any('Waiting' in text for text in phases))
    def test_release_links(self):
        import package_mac
        from portable import package
        notes=(package.ROOT/package.FILES['RELEASE.md']).read_text()
        readme=(package.ROOT/'README.md').read_text()
        for name,doc in [(package.PACKAGE,'PORTABLE.md'),(package_mac.MAC_PACKAGE,'MAC.md')]:
            for content in [notes,readme,(package.ROOT/'docs'/doc).read_text()]:
                self.assertIn(name,content)
                self.assertIn('v1.8.0-preview.3',content)
                self.assertNotIn('/v1.8.0-preview.2',content)
        for content in [readme,notes,(package.ROOT/'docs/PORTABLE.md').read_text()]:
            warning=next((line for line in content.splitlines() if 'Avoid the old portable ZIP' in line),'')
            self.assertIn('preview.2',warning)
            self.assertIn('Local-AI-Desk-Windows-Linux-preview.zip',warning)
            self.assertNotIn(package.PACKAGE,warning)
        self.assertIn('Apple could not verify',(package.ROOT/'docs/MAC.md').read_text())
