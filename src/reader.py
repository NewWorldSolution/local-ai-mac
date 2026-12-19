"""Read-only, session-only library. The native picker alone creates grants.

One background thread builds and queries contentless in-memory indexes. The
main thread handles revocation, cancellation and shutdown even during a scan.
"""
import contextlib
import csv
import io
import json
import os
import posixpath
import queue
import re
import secrets
import sqlite3
import stat
import subprocess
import sys
import threading
import time
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from dataclasses import dataclass

MIB = 1024 * 1024
MAX_SOURCES = 16
MAX_DOCUMENTS = 10000
MAX_FILE = 32 * MIB
MAX_TEXT = 8 * MIB
MAX_LIBRARY = 160 * MIB
MAX_CHUNKS = 160000
MAX_PIECE = 1050  # UTF-8 bytes, before the prompt wrapper
MAX_RESULTS = 12
PDF_TOOL = next((p for p in ('/opt/homebrew/bin/pdftotext', '/usr/local/bin/pdftotext')
                 if os.access(p, os.X_OK)), '/opt/homebrew/bin/pdftotext')
TEXT = set('''txt text md markdown mdx rst org tex log srt vtt json jsonl ndjson yaml yml
toml ini conf cfg properties xml svg html htm css scss less sass sql graphql gql ipynb
py pyw pyi js mjs cjs jsx ts mts cts tsx vue svelte java kt kts scala c cc cpp h hh hpp
cs m mm swift rs go php rb lua r jl dart sh bash zsh fish ps1 bat pl pm ex exs erl fs
hs clj groovy gradle proto asm sol vb vba lock diff patch cmake dockerfile'''.split())
OFFICE = {'docx', 'xlsx', 'pdf', 'doc', 'rtf', 'csv', 'tsv'}
PLAIN = {'readme','license','dockerfile','makefile','gemfile','procfile','cmakelists.txt'}
SKIP_DIRS = {'node_modules', '__pycache__', 'venv', 'vendor', 'deriveddata', 'dist', 'build',
             'target', 'pods', 'bower_components', 'coverage', 'caches', 'site-packages'}
SKIP_FILES = {'credentials.json', 'secrets.json', 'secrets.yaml', 'secrets.yml', 'auth.json',
              'id_rsa', 'id_ed25519', 'service-account.json', 'privatekey.txt'}
BLOCKED_FLAGS = 0x40000000 | 0x00008000  # macOS dataless or hidden
READ = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC


class Unavailable(Exception):
    pass


class Stopped(Exception):
    pass


def check(cancel):
    if cancel.is_set():
        raise Stopped()


def extension(name):
    name = name.casefold()
    if name in PLAIN:
        return 'txt'
    return name.rsplit('.', 1)[-1] if '.' in name else ''


def allowed_name(name):
    return (name not in ('', '.', '..') and '/' not in name and not name.startswith(('.', '~$'))
            and name.casefold() not in SKIP_FILES and not any(ord(c) < 32 for c in name)
            and not any(0xd800 <= ord(c) <= 0xdfff for c in name))


def identity(st):
    return str(st.st_dev & 0xFFFFFFFF), str(st.st_ino)


def stamp(st):
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns


@contextlib.contextmanager
def opened(parent, name, directory, device=None):
    """No alias, mount, special-file or symlink traversal, including on re-read."""
    if not allowed_name(name):
        raise Unavailable('Hidden or excluded item')
    before = os.stat(name, dir_fd=parent, follow_symlinks=False)
    if getattr(before, 'st_flags', 0) & BLOCKED_FLAGS:
        raise Unavailable('Hidden or not downloaded')
    if device is not None and before.st_dev != device:
        raise Unavailable('Other volume')
    if not (stat.S_ISDIR(before.st_mode) if directory else stat.S_ISREG(before.st_mode)):
        raise Unavailable('Link or unsupported item')
    if not directory:
        if before.st_nlink != 1:
            raise Unavailable('Linked file')
        if before.st_size > MAX_FILE:
            raise Unavailable('Over 32 MB')
        if extension(name) not in TEXT | OFFICE:
            raise Unavailable('Unsupported type')
    fd = os.open(name, READ | (os.O_DIRECTORY if directory else 0), dir_fd=parent)
    try:
        current = os.fstat(fd)
        if stamp(before) != stamp(current) or getattr(current, 'st_flags', 0) & BLOCKED_FLAGS:
            raise Unavailable('Changed during scan')
        yield fd, current
    finally:
        os.close(fd)


@contextlib.contextmanager
def root_fd(grant):
    # Picker paths are absolute. Walk each parent independently without resolving links.
    path = grant.path
    parts = path.split('/')[1:]
    if not path.startswith('/') or not parts or any(x in ('', '.', '..') for x in parts):
        raise Unavailable('Choose a specific local folder or file')
    with contextlib.ExitStack() as stack:
        parent = os.open('/', READ | os.O_DIRECTORY)
        stack.callback(os.close, parent)
        for part in parts[:-1]:
            parent = os.open(part, READ | os.O_DIRECTORY, dir_fd=parent)
            stack.callback(os.close, parent)
        fd, st = stack.enter_context(opened(parent, parts[-1], grant.folder))
        if identity(st) != grant.identity:
            raise Unavailable('Item moved or replaced. Revoke and choose it again')
        yield fd, st


def read_bytes(fd, original, cancel):
    buf = bytearray()
    while len(buf) <= MAX_FILE:
        check(cancel)
        block = os.read(fd, 128 * 1024)
        if not block:
            break
        buf.extend(block)
    if len(buf) > MAX_FILE or len(buf) != original.st_size or stamp(os.fstat(fd)) != stamp(original):
        raise Unavailable('File changed. Refresh the source')
    return bytes(buf)


def decode(raw):
    try:
        if raw.startswith((b'\xff\xfe', b'\xfe\xff')):
            return raw.decode('utf-16')
        if b'\x00' not in raw:
            return raw.decode('utf-8-sig')
    except UnicodeError:
        pass
    raise Unavailable('Use UTF-8 or UTF-16 text')


def convert(raw, command, cancel):
    # The converter inherits the read-only, offline profile. Input and output use pipes.
    try:
        proc = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=None, cwd='/', env={'PATH':'/usr/bin:/bin', 'LANG':'en_US.UTF-8'})
    except OSError:
        raise Unavailable('Local document converter unavailable') from None
    def write_input():
        with contextlib.suppress(OSError), proc.stdin:
            proc.stdin.write(raw)
    sender = threading.Thread(target=write_input, daemon=True)
    sender.start()
    output = bytearray()
    deadline = time.monotonic() + 24
    try:
        os.set_blocking(proc.stdout.fileno(), False)
        while True:
            check(cancel)
            if time.monotonic() > deadline:
                raise Unavailable('Document took too long to read')
            piece = proc.stdout.read(65536)
            if piece is None:
                cancel.wait(0.02)
            elif not piece:
                if proc.poll() is not None:
                    break
                cancel.wait(0.02)
            else:
                output.extend(piece)
                if len(output) > MAX_TEXT:
                    raise Unavailable('Over 8 MB of text')
        if proc.returncode:
            raise Unavailable('Locked or unreadable document')
        return output.decode('utf-8-sig')
    finally:
        if proc.poll() is None:
            proc.kill()
        proc.wait()
        proc.stdout.close()
        sender.join(timeout=1)


def tag(node):
    return node.tag.rsplit('}', 1)[-1]


def xml_part(book, name):
    info = book.getinfo(name)
    if info.file_size > 16 * MIB or info.flag_bits & 1:
        raise Unavailable('Large or locked Office document')
    raw = book.read(info)
    if b'<!DOCTYPE' in raw.replace(b'\x00', b'').upper():
        raise Unavailable('Unsupported document markup')
    return raw


def elements(raw, kind, cancel):
    for _, node in ET.iterparse(io.BytesIO(raw), events=('end',)):
        if tag(node) == kind:
            check(cancel)
            yield node
            node.clear()


def text_runs(node):
    return ''.join(t.text or '' for t in node.iter() if tag(t) == 't')


def office_units(data, ext, cancel):
    # Read a few named XML parts in memory. Never unpack archives, run formulas,
    # fetch relationships or load embedded objects.
    with zipfile.ZipFile(io.BytesIO(data)) as book:
        if len(book.filelist) > 4000 or sum(f.file_size for f in book.filelist) > 96 * MIB:
            raise Unavailable('Large Office archive')
        if ext == 'docx':
            raw = xml_part(book, 'word/document.xml')
            for n, node in enumerate(elements(raw, 'p', cancel), 1):
                line = ''.join((t.text or '') if tag(t) == 't' else ' '
                               for t in node.iter() if tag(t) in ('t', 'br', 'tab', 'cr'))
                yield 'Paragraph', n, line
            return
        shared = []
        if 'xl/sharedStrings.xml' in book.namelist():
            for item in elements(xml_part(book, 'xl/sharedStrings.xml'), 'si', cancel):
                if len(shared) >= 300000:
                    raise Unavailable('Too many spreadsheet values')
                shared.append(text_runs(item))
        rels = ET.fromstring(xml_part(book, 'xl/_rels/workbook.xml.rels'))
        sheets = {r.get('Id'): posixpath.normpath(posixpath.join('xl', r.get('Target', ''))).lstrip('/')
                  for r in rels if r.get('TargetMode') != 'External'
                  and r.get('Type', '').endswith('/worksheet')}
        workbook = ET.fromstring(xml_part(book, 'xl/workbook.xml'))
        seen = set()
        for sheet in workbook.iter():
            if tag(sheet) != 'sheet' or sheet.get('state', 'visible') != 'visible':
                continue
            rid = next((v for k,v in sheet.attrib.items() if k.endswith('}id')), None)
            path = sheets.get(rid, '')
            if not path.startswith('xl/worksheets/') or path in seen:
                continue
            seen.add(path)
            title = sheet.get('name', 'Sheet')[:64]
            headers = {}
            for number, row in enumerate(elements(xml_part(book, path), 'row', cancel), 1):
                if row.get('hidden') in ('1', 'true'):
                    continue
                values = []
                first = not headers
                for index, cell in enumerate(row):
                    if tag(cell) != 'c':
                        continue
                    col = re.sub('[^A-Z]', '', cell.get('r','')) or str(index + 1)
                    kind = cell.get('t', '')
                    value = next((t.text for t in cell if tag(t) == 'v'), None)
                    if kind == 'inlineStr':
                        value = text_runs(cell)
                    elif kind == 's' and value is not None:
                        value = shared[int(value)]
                    elif kind == 'b' and value is not None:
                        value = 'TRUE' if value == '1' else 'FALSE'
                    if not value:
                        continue
                    if first and kind in ('s','str','inlineStr'):
                        headers[col] = value[:48]
                    label = col if first else headers.get(col, col)
                    values.append(f'{label}={value}')
                yield f'{title} · Row', int(row.get('r', number)), ' | '.join(values)


def units(data, ext, cancel):
    if ext in ('docx', 'xlsx'):
        yield from office_units(data, ext, cancel)
    elif ext == 'pdf':
        text = convert(data, [PDF_TOOL, '-layout', '-enc', 'UTF-8', '-', '-'], cancel)
        for n, page in enumerate(text.split('\f'), 1):
            yield 'PDF page', n, page
    elif ext in ('csv','tsv'):
        text = decode(data)
        delim = '\t' if ext == 'tsv' else ','
        if ext == 'csv':
            with contextlib.suppress(csv.Error):
                delim = csv.Sniffer().sniff(text[:4096], delimiters=',;\t|').delimiter
        rows = csv.reader(io.StringIO(text, newline=''), delimiter=delim)
        header = []
        for n, row in enumerate(rows, 1):
            if n == 1:
                header = [s[:48] for s in row]
                line = ' | '.join(row)
            else:
                line = ' | '.join((header[i] if i < len(header) and header[i] else str(i+1))+'='+v
                                  for i,v in enumerate(row) if v)
            yield 'Row', n, line
    else:
        text = (convert(data, ['/usr/bin/textutil', '-convert', 'txt', '-format', ext,
                               '-encoding', 'UTF-8', '-noload', '-nostore', '-stdin', '-stdout'], cancel)
                if ext in ('doc','rtf') else decode(data))
        for n, line in enumerate(io.StringIO(text, newline=None), 1):
            yield 'Line', n, line


def fragments(s):
    raw = s.encode()
    offset = 0
    while offset < len(raw):
        end = min(offset + MAX_PIECE, len(raw))
        if end < len(raw):
            boundary = max(raw.rfind(b' ', end-270, end), raw.rfind(b'\n', end-270, end))
            if boundary > offset:
                end = boundary + 1
            while raw[end] & 192 == 128:
                end -= 1
        yield raw[offset:end].decode()
        offset = end


def chunks(data, ext, cancel):
    kind, first, last, buf, size = '', 0, 0, [], 0
    total = 0
    def emit():
        place = f'{kind} {first}' + (f'–{last}' if first != last else '')
        return place, '\n'.join(buf)
    for label, number, value in units(data, ext, cancel):
        check(cancel)
        value = value.rstrip()
        if not value.strip():
            continue
        total += len(value.encode())
        if total > MAX_TEXT:
            raise Unavailable('Over 8 MB of text')
        for piece in fragments(value):
            amount = len(piece.encode()) + 1
            if buf and (kind != label or size + amount > MAX_PIECE or label == 'PDF page'):
                yield emit()
                buf, size = [], 0
            if not buf:
                first, kind = number, label
            last = number
            buf.append(piece)
            size += amount
    if buf:
        yield emit()


# Search ordinary words and identifiers without passing query syntax to SQLite.
IGNORE = set('''i a an the and or if is are was were been be to at it this that these those
in from for of by on as with do did does can could should would shall will about what where
when who why which how then any some has have had has my your we you us me our into out tell
show give use using look read please list provide find get explain summarize summarise summary
compare review analyze analyse check key important main points based only sources source all
files file folder documents document attached attachment attachments here there their they
pdf docx xlsx txt csv md yes no more details'''.split())


def normalized(text):
    text = re.sub(r'([a-z0-9])([A-Z])', r'\1 \2', text.replace('_', ' '))
    return unicodedata.normalize('NFKC', text).casefold()


def query_terms(query, automatic):
    words = re.findall(r'[^\W_]+', normalized(query))
    return list(dict.fromkeys(w[:64] for w in words if not automatic or w not in IGNORE))[:20]


@dataclass
class Document:
    parts: tuple
    version: tuple
    count: int


class Grant:
    def __init__(self, selection):
        self.selection = selection
        self.key = selection['id']
        self.path = selection['path']
        self.name = os.path.basename(self.path)
        self.folder = selection['folder']
        self.identity = selection['dev'], selection['ino']
        self.revision = secrets.token_hex(8)
        self.cancel = threading.Event()
        self.state = 'queued'
        self.db = None
        self.docs = []
        self.rows = []
        self.locations = []
        self.skipped = Counter()
        self.size = 0
        self.visited = 0
        self.reason = ''
        self.tick = 0.0

    def info(self):
        return dict(id=self.key, revision=self.revision, name=self.name, folder=self.folder,
                    path=self.path, state=self.state, files=len(self.docs), skipped=sum(self.skipped.values()),
                    reasons=' · '.join(f'{k} ({v:,})' for k,v in self.skipped.most_common(8)),
                    message=self.reason)

    def close(self):
        if self.db is not None:
            self.db.close()
            self.db = None
        self.docs.clear()
        self.rows.clear()
        self.locations.clear()
        self.size = 0

    def scan(self, byte_budget, row_budget, progress):
        self.state = 'reading'
        progress()
        self.db = sqlite3.connect(':memory:')
        self.db.execute('PRAGMA temp_store=MEMORY')
        self.db.execute("CREATE VIRTUAL TABLE idx USING fts5(body, name, content='')")
        self.byte_budget = byte_budget
        self.row_budget = row_budget
        with root_fd(self) as (fd, st):
            if self.folder:
                self.walk(fd, st.st_dev, (), progress)
            else:
                self.index_file(fd, st, ())
        self.db.commit()
        self.state = 'ready' if self.docs else 'empty'
        if not self.docs and not self.reason:
            self.reason = 'No readable text found. Check the format and local availability.'

    def walk(self, directory, device, parts, progress):
        if len(parts) >= 24:
            self.skipped['Folder depth limit'] += 1
            return
        with os.scandir(directory) as entries:
            for entry in entries:
                check(self.cancel)
                if self.reason:
                    return
                self.visited += 1
                if self.visited > 60000 or len(self.docs) >= MAX_DOCUMENTS:
                    self.reason = 'Scan limit reached. Choose a smaller folder.'
                    return
                name = entry.name
                if not allowed_name(name):
                    self.skipped['Hidden or excluded item'] += 1
                    continue
                try:
                    folder = entry.is_dir(follow_symlinks=False)
                    if folder and (name.casefold() in SKIP_DIRS or name.casefold().endswith(
                            ('.app','.bundle','.framework','.photoslibrary','.pkg','.xcodeproj','.app-backup'))):
                        self.skipped['Generated or package folder'] += 1
                        continue
                    if not folder and extension(name) not in TEXT | OFFICE:
                        self.skipped['Unsupported type'] += 1
                        continue
                    with opened(directory, name, folder, device) as (fd, st):
                        if folder:
                            self.walk(fd, device, parts + (name,), progress)
                        else:
                            self.index_file(fd, st, parts + (name,))
                except (Stopped, sqlite3.Error):
                    raise
                except Unavailable as e:
                    self.skipped[str(e)] += 1
                except Exception:
                    self.skipped['Unreadable item'] += 1
                if time.monotonic() - self.tick > .35:
                    self.tick = time.monotonic()
                    progress()

    def index_file(self, fd, st, parts):
        name = parts[-1] if parts else self.name
        data = read_bytes(fd, st, self.cancel)
        start = len(self.rows)
        used = 0
        self.db.execute('SAVEPOINT one_file')
        try:
            title = normalized('/'.join(parts) if parts else name)
            for number, (place, text) in enumerate(chunks(data, extension(name), self.cancel)):
                used += len(text.encode())
                if self.size + used > self.byte_budget or len(self.rows) >= self.row_budget:
                    self.reason = 'Library limit reached. Revoke a source or choose a smaller folder.'
                    raise Unavailable('Outside library limit')
                indexed_name = title
                if ' · Row' in place:
                    indexed_name += ' ' + normalized(place.split(' · Row')[0])
                self.db.execute('INSERT INTO idx(rowid,body,name) VALUES (?,?,?)',
                                (len(self.rows)+1, normalized(text), indexed_name))
                self.rows.append((len(self.docs), number))
                position = re.search(r'(page|Line|Row|Paragraph) (\d+)(?:–(\d+))?$', place)
                self.locations.append((position[1].casefold(), int(position[2]), int(position[3] or position[2])))
            if len(self.rows) == start:
                raise Unavailable('No selectable text')
            if stamp(os.fstat(fd)) != stamp(st):
                raise Unavailable('File changed. Refresh the source')
        except Exception:
            self.db.execute('ROLLBACK TO one_file')
            self.db.execute('RELEASE one_file')
            del self.rows[start:]
            del self.locations[start:]
            raise
        self.db.execute('RELEASE one_file')
        self.docs.append(Document(parts, stamp(st), len(self.rows)-start))
        self.size += used

    def candidates(self, terms, automatic, location):
        check(self.cancel)
        if location:
            kind, number = location
            # A requested page, line, paragraph or row is a constraint, even if
            # the same number is mentioned in unrelated parts of the text.
            exact = []
            for key, (title, first, last) in enumerate(self.locations, 1):
                if title == kind and first <= number <= last:
                    doc = self.docs[self.rows[key-1][0]]
                    path = normalized('/'.join((self.name,) + doc.parts))
                    exact.append((key, -1.-sum(w in path for w in terms)))
            return sorted(exact, key=lambda x:x[1])[:48]
        if terms:
            expr = ' OR '.join('"'+w+'"' for w in terms)
            matches = list(self.db.execute(
                'SELECT rowid, bm25(idx,1.0,2.0) AS score FROM idx WHERE idx MATCH ? '
                'ORDER BY score, rowid LIMIT 48', (expr,)))
            if matches:
                return matches
            if not automatic or self.folder:
                return []
        # Allow "summarize this" on an attachment, or preview a library without a keyword.
        keys = []
        start = 1
        for doc in self.docs:
            keys.append(start)
            start += doc.count
            if len(keys) >= MAX_RESULTS:
                break
        if not self.folder and len(self.rows) > 1:
            count = min(MAX_RESULTS, len(self.rows))
            keys = [1 + (len(self.rows)-1)*i//(count-1) for i in range(count)]
            # If the budget only fits a few passages, cover the document rather
            # than always sampling the first pages.
            if automatic and len(keys) >= 4:
                middle = keys[len(keys)//2]
                keys = [keys[0], keys[-1], middle] + [k for k in keys[1:-1] if k != middle]
        return [(key, 0.) for key in keys]

    def read_hits(self, keys, cancel):
        by_doc = defaultdict(dict)
        for key in keys:
            if type(key) is not int or not 1 <= key <= len(self.rows):
                raise Unavailable('Select the passage again.')
            doc_id, number = self.rows[key-1]
            by_doc[doc_id][number] = key
        hits = {}
        for doc_id, wanted in by_doc.items():
            check(cancel)
            check(self.cancel)
            doc = self.docs[doc_id]
            with contextlib.ExitStack() as stack:
                fd, st = stack.enter_context(root_fd(self))
                for i, part in enumerate(doc.parts):
                    fd, st = stack.enter_context(opened(fd, part, i < len(doc.parts)-1, st.st_dev))
                if stamp(st) != doc.version:
                    raise Unavailable('Source changed. Refresh it before asking again.')
                data = read_bytes(fd, st, cancel)
            name = '/'.join((self.name,)+doc.parts)
            for number, (location, text) in enumerate(chunks(data, extension(name), cancel)):
                check(self.cancel)
                if number in wanted:
                    key = wanted.pop(number)
                    hits[key] = dict(id=self.key, revision=self.revision, key=key, name=name,
                                     location=location, text=text, parts=doc.count)
                    if not wanted:
                        break
            if wanted:
                raise Unavailable('Could not locate that passage. Refresh the source.')
        return hits


def choose(grants, query, automatic, pins):
    selected = []
    if pins:
        if not isinstance(pins, list) or len(pins) > 6:
            raise Unavailable('Choose up to six passages.')
        for pin in pins:
            source = next((g for g in grants if g.key == pin['id'] and g.revision == pin['revision']), None)
            if source is None:
                raise Unavailable('The passage is no longer available. Search again.')
            selected.append((source, pin['key']))
        return selected
    terms = query_terms(query, automatic)
    match = re.search(r'\b(page|line|row|paragraph)\s*#?\s+(\d{1,8})\b', query, re.I)
    location = (match[1].casefold(), int(match[2])) if match else None
    extra = []
    for grant in grants:
        ranked = grant.candidates(terms, automatic, location)
        if not ranked:
            continue
        # Include a match from each selected source before repeating a file.
        best = abs(ranked[0][1]) or 1
        seen = Counter()
        for rank, (key, score) in enumerate(ranked):
            doc, _ = grant.rows[key-1]
            seen[doc] += 1
            if not rank:
                selected.append((grant, key))
            else:
                extra.append((score/best + .025*rank + .08*seen[doc], grant, key))
    selected.extend((source, key) for _, source, key in sorted(extra, key=lambda x:x[0]))
    return selected[:MAX_RESULTS]


def search(grants, request, cancel):
    automatic = request.get('purpose') == 'answer'
    pins = request.get('pins', [])
    if not grants or any(g.state != 'ready' or g.cancel.is_set() for g in grants):
        raise Unavailable('Select a ready source first.')
    query = request.get('query', '')
    order = choose(grants, query[:4000], automatic, pins)
    if not order:
        raise Unavailable('No matching passages. Try a filename or a keyword, or uncheck the sources.')
    grouped = defaultdict(list)
    for grant, key in order:
        grouped[grant].append(key)
    results = {}
    for grant, keys in grouped.items():
        check(cancel)
        results[grant] = grant.read_hits(keys, cancel)
    check(cancel)
    if any(g.cancel.is_set() for g in grants):
        raise Stopped()
    return [results[g][k] for g,k in order]


def main():
    grants = {}
    requests = {}
    jobs = queue.Queue()
    lock = threading.RLock()

    def emit(kind, **fields):
        with lock:
            print(json.dumps(dict(kind=kind, **fields), ensure_ascii=True), flush=True)

    def progress(grant):
        with lock:
            if grants.get(grant.key) is grant:
                emit('sourceUpdate', source=grant.info())

    def work():
        while True:
            job = jobs.get()
            if job is None:
                return
            action, obj = job
            if action == 'close':
                obj.close()
                continue
            if action == 'scan':
                with lock:
                    if obj.cancel.is_set():
                        continue
                    budget = MAX_LIBRARY - sum(g.size for g in grants.values() if g is not obj)
                    room = MAX_CHUNKS - sum(len(g.rows) for g in grants.values() if g is not obj)
                try:
                    obj.scan(budget, room, lambda: progress(obj))
                except Stopped:
                    obj.close()
                    continue
                except Exception as e:
                    obj.close()
                    obj.state = 'empty'
                    obj.reason = str(e) if isinstance(e, Unavailable) else 'Cannot read this item. Check the file format and access.'
                progress(obj)
                continue
            rid, data, sources, cancel = obj
            try:
                hits = search(sources, data, cancel)
                with lock:
                    if not cancel.is_set() and all(grants.get(g.key) is g for g in sources):
                        emit('sourceResults', request=rid, hits=hits)
                    else:
                        raise Stopped()
            except Exception as e:
                reason = (str(e) if isinstance(e, Unavailable) else 'Search stopped.' if isinstance(e, Stopped)
                          else 'Source unavailable. Refresh it or choose it again.')
                emit('sourceResults', request=rid, error=reason)
            finally:
                with lock:
                    requests.pop(rid, None)
                hits = None

    thread = threading.Thread(target=work, daemon=True)
    thread.start()
    for line in sys.stdin:
        try:
            data = json.loads(line)
            action = data['action']
            with lock:
                if action == 'sourceGrant':
                    old = next((g for g in grants.values() if g.path == data['path']), None)
                    if old:
                        emit('sourceAdded', source=old.info(), target=data.get('target'))
                    elif len(grants) >= MAX_SOURCES:
                        emit('sourceWarning', text='Up to 16 sources can be connected. Revoke one before adding another.')
                    else:
                        new = Grant(data)
                        grants[new.key] = new
                        emit('sourceAdded', source=new.info(), target=data.get('target'))
                        jobs.put(('scan', new))
                elif action in ('sourceRefresh', 'sourceRevoke'):
                    old = grants.pop(data['id'], None)
                    if old:
                        old.cancel.set()
                        for stop in requests.values():
                            stop.set()
                        jobs.put(('close', old))
                        if action == 'sourceRefresh':
                            new = Grant(old.selection)
                            grants[new.key] = new
                            progress(new)
                            jobs.put(('scan', new))
                        else:
                            emit('sourceRemoved', id=old.key)
                elif action == 'sourceCancel':
                    if data['request'] in requests:
                        requests[data['request']].set()
                elif action == 'sourceSearch':
                    rid = data['request']
                    keys = data['ids']
                    if not isinstance(keys, list) or len(keys) > MAX_SOURCES or not all(k in grants for k in keys):
                        emit('sourceResults', request=rid, error='Choose a connected source.')
                        continue
                    cancel = threading.Event()
                    requests[rid] = cancel
                    jobs.put(('search', (rid, data, [grants[k] for k in dict.fromkeys(keys)], cancel)))
        except (ValueError, KeyError, TypeError, AttributeError):
            emit('sourceWarning', text='Could not process that source selection.')
    with lock:
        for obj in [*grants.values(), *requests.values()]:
            (obj.cancel if isinstance(obj, Grant) else obj).set()
    jobs.put(None)
    thread.join(timeout=3)


if __name__ == '__main__':
    main()
