import unittest
from unittest.mock import patch
import recovery

class RecoveryTests(unittest.TestCase):
    def test_snapshot_roundtrip(self):
        room={"id":"test","score":[3,2],"hands":[["copas:A"],["paus:7"]],"table":[{"seat":0,"card":"ouros:2"}],"turn":1,"bot_seen":{"ouros:2"},"trick_deadline":104,"next_deadline":None,"paused":False,"call":{"secret":"temporary"}}
        with patch("recovery.time.monotonic",return_value=100):
            state=recovery.encode(room)
        with patch("recovery.time.monotonic",return_value=500):
            restored=recovery.decode(state)
        self.assertEqual(restored["score"],[3,2])
        self.assertEqual(restored["hands"],room["hands"])
        self.assertEqual(restored["table"],room["table"])
        self.assertEqual(restored["turn"],1)
        self.assertEqual(restored["bot_seen"],room["bot_seen"])
        self.assertEqual(restored["trick_deadline"],504)
        self.assertNotIn("call",state)
    def test_paused_timer(self):
        room={"paused":True,"pause_start":100,"trick_deadline":104}
        with patch("recovery.time.monotonic",return_value=150):
            state=recovery.encode(room)
        with patch("recovery.time.monotonic",return_value=900):
            restored=recovery.decode(dict(state, next_deadline=10))
        self.assertNotIn("next_deadline",restored)
        self.assertEqual(restored["trick_deadline"],904)
        self.assertEqual(restored["pause_start"],900)

if __name__=="__main__":
    unittest.main()
