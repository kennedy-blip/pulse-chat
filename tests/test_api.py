import unittest

from api.pulse_chat import dispatch


class ApiDispatchTests(unittest.TestCase):
    def test_health_reports_optional_capabilities_honestly(self):
        status, body = dispatch("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(body["capabilities"]["crdtMerge"])
        self.assertFalse(body["capabilities"]["persistentSync"])
        self.assertFalse(body["capabilities"]["websocketSignaling"])

    def test_rewritten_vercel_path(self):
        status, body = dispatch("POST", "/api/pulse_chat.py?path=search", {
            "documents": [{"id": "a", "text": "launch Friday"}],
            "query": "launch",
        })
        self.assertEqual(status, 200)
        self.assertEqual(body["results"][0]["document"]["id"], "a")

    def test_summary_validation(self):
        self.assertEqual(dispatch("POST", "/summarize", {"messages": [], "count": 9})[0], 400)

    def test_crdt_merge_is_idempotent(self):
        operation = {
            "type": "post", "siteId": "device-a", "opId": "op-1",
            "msgId": "msg-1", "channelId": "general", "lamport": 1,
            "text": "offline message",
        }
        status, body = dispatch("POST", "/crdt/merge", {
            "replicas": [[operation], [operation]],
        })
        self.assertEqual(status, 200)
        self.assertEqual(len(body["operations"]), 1)
        self.assertEqual(body["messages"][0]["text"], "offline message")

    def test_sync_is_explicitly_stateless(self):
        status, body = dispatch("POST", "/sync", {"operations": [], "remoteOperations": []})
        self.assertEqual(status, 200)
        self.assertFalse(body["persisted"])
        self.assertEqual(body["mode"], "stateless-merge")

    def test_unknown_and_wrong_method(self):
        self.assertEqual(dispatch("GET", "/missing")[0], 404)
        self.assertEqual(dispatch("GET", "/search")[0], 405)


if __name__ == "__main__":
    unittest.main()
