"""Check the first-run path from a source download without using the network."""
import re
import unittest
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
DOWNLOAD = 'https://github.com/NewWorldSolution/local-ai-mac/archive/refs/heads/main.zip'


class Showcase(unittest.TestCase):
    def test_source_download(self):
        for name in ('README.md', 'docs/MAC.md', 'docs/PORTABLE.md',
                     'docs/RELEASE-1.8-preview.3.md', 'examples/open-studio/README.md'):
            with self.subTest(page=name):
                contents = (ROOT / name).read_text(encoding='utf-8')
                self.assertIn(DOWNLOAD, contents)
                self.assertNotRegex(contents, r'/releases/(download|tag)/v1\.8\.0-preview\.3\b')

    def test_local_links(self):
        pages = [ROOT / 'README.md', *ROOT.glob('docs/*.md'), *ROOT.glob('examples/*/*.md')]
        for page in pages:
            for href in re.findall(r'\]\(([^)]+)\)', page.read_text(encoding='utf-8')):
                link = urlsplit(href)
                if link.scheme == 'https':
                    continue
                with self.subTest(page=page.name, link=href):
                    self.assertFalse(link.scheme or link.netloc)
                    target = (page.parent / unquote(link.path)).resolve() if link.path else page
                    self.assertTrue(target.is_relative_to(ROOT) and target.exists())
                    if link.fragment:
                        if target.is_dir():
                            target = target / 'README.md'
                        headings = re.findall(r'^#+ (.+)$', target.read_text(encoding='utf-8'), re.M)
                        self.assertIn(link.fragment, [h.lower().replace(' ', '-') for h in headings])

    def test_example_inputs(self):
        folder = ROOT / 'examples' / 'open-studio'
        for name in ('index.html', 'preview.svg', 'room.md', 'hosts.md'):
            self.assertTrue((folder / name).is_file())
        for name in ('room.md', 'hosts.md'):
            text = (folder / name).read_text(encoding='utf-8')
            self.assertIn('guests', text)
            self.assertNotIn('48', text)
