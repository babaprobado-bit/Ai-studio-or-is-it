import sys
import unittest
from email.message import Message
from pathlib import Path
from unittest.mock import patch

LIB = Path(__file__).parents[1] / "config/includes.chroot/usr/local/lib/pocketpc-ai"
sys.path.insert(0, str(LIB))
import pocketpc_ai_kernel as kernel

class LocalApiBoundaryTests(unittest.TestCase):
    def make_api(self, peer="127.0.0.1", host="127.0.0.1:8765", origin=None, content_type="application/json"):
        api=kernel.API.__new__(kernel.API)
        api.client_address=(peer,23456)
        api.headers=Message()
        api.headers["Host"]=host
        if origin is not None:api.headers["Origin"]=origin
        if content_type is not None:api.headers["Content-Type"]=content_type
        captured={}
        api.send_data=lambda status,data:captured.update(status=status,data=data)
        api._captured=captured
        return api

    def test_local_json_post_is_allowed(self):
        api=self.make_api(origin="http://localhost:5173")
        self.assertTrue(api.validate_local_request(require_json=True))
        self.assertEqual(api._cors_origin,"http://localhost:5173")

    def test_external_origin_is_rejected(self):
        api=self.make_api(origin="https://attacker.example")
        self.assertFalse(api.validate_local_request(require_json=True))
        self.assertEqual(api._captured["status"],403)

    def test_dns_rebinding_host_is_rejected(self):
        api=self.make_api(host="attacker.example:8765",origin="http://attacker.example")
        self.assertFalse(api.validate_local_request())
        self.assertEqual(api._captured["data"]["error"],"invalid_host")

    def test_simple_text_plain_post_is_rejected(self):
        api=self.make_api(origin="http://localhost:3000",content_type="text/plain")
        self.assertFalse(api.validate_local_request(require_json=True))
        self.assertEqual(api._captured["status"],415)

    def test_non_loopback_peer_is_rejected(self):
        api=self.make_api(peer="192.0.2.4")
        self.assertFalse(api.validate_local_request())
        self.assertEqual(api._captured["status"],403)

    def test_null_origin_is_rejected(self):
        api=self.make_api(origin="null")
        self.assertFalse(api.validate_local_request())
        self.assertEqual(api._captured["data"]["error"],"invalid_origin")

    def test_originless_cli_request_remains_allowed(self):
        api=self.make_api(origin=None)
        self.assertTrue(api.validate_local_request(require_json=True))

if __name__ == "__main__":
    unittest.main()
