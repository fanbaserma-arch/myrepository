import sys
import types
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

if "requests" not in sys.modules:
    sys.modules["requests"] = types.ModuleType("requests")

sys.path.insert(0, str(Path(__file__).resolve().parent))
import instagram_publisher  # noqa: E402


class TestInstagramPublisher(unittest.TestCase):
    def test_compose_instagram_caption_deduplicates_and_caps(self) -> None:
        cap = instagram_publisher.compose_instagram_caption(
            "Test caption #reels",
            ["reels", "psychologie", "Mindset"],
        )
        self.assertEqual(cap, "Test caption #reels\n\n#psychologie #Mindset")

        long_cap = instagram_publisher.compose_instagram_caption("x" * 2400, ["reels", "test"])
        self.assertLessEqual(len(long_cap), 2200)
        self.assertTrue(long_cap.endswith("#reels #test"))

    def test_redact_secret_strips_token(self) -> None:
        secret = "EAAGm0PX4ZCps_very_secret_token_12345"
        msg = f"API error with access_token={secret} failed"
        cleaned = instagram_publisher._redact_secret(msg, secret)
        self.assertNotIn(secret, cleaned)
        self.assertIn("[REDACTED]", cleaned)

    def test_derive_overall_status(self) -> None:
        self.assertEqual(
            instagram_publisher.derive_overall_status(["youtube", "instagram"], "posted", "posted"),
            "posted",
        )
        self.assertEqual(
            instagram_publisher.derive_overall_status(["youtube", "instagram"], "scheduled", "pending"),
            "scheduled",
        )
        self.assertEqual(
            instagram_publisher.derive_overall_status(["youtube", "instagram"], "scheduled", "failed"),
            "partial",
        )
        self.assertEqual(
            instagram_publisher.derive_overall_status(["youtube", "instagram"], "failed", "failed"),
            "failed",
        )

    def test_is_due_for_instagram(self) -> None:
        now = datetime(2026, 12, 28, 12, 0, tzinfo=timezone.utc)
        self.assertTrue(instagram_publisher._is_due_for_instagram("", True, now))
        self.assertTrue(
            instagram_publisher._is_due_for_instagram(
                (now - timedelta(minutes=1)).isoformat(), False, now
            )
        )
        self.assertTrue(
            instagram_publisher._is_due_for_instagram(
                (now + timedelta(seconds=90)).isoformat(), False, now
            )
        )
        self.assertFalse(
            instagram_publisher._is_due_for_instagram(
                (now + timedelta(minutes=30)).isoformat(), False, now
            )
        )

    def test_autopilot_imports_without_heavy_deps(self) -> None:
        import autopilot  # noqa: F401
        self.assertTrue(hasattr(autopilot, "run_autopilot"))


if __name__ == "__main__":
    unittest.main()
