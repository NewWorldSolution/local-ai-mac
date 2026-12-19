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
