"""Send a signed Twilio webhook locally to demo incoming and status call flows.

Usage (from backend/):
    .venv/bin/python scripts/simulate_twilio_call.py --from +919876543210
    .venv/bin/python scripts/simulate_twilio_call.py --event status --call-sid CA... --status completed --duration 45
"""

import argparse
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

from twilio.request_validator import RequestValidator


def load_env(env_path: Path) -> None:
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        key, sep, value = line.partition("=")
        key = key.strip()
        if not sep or not key:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        os.environ.setdefault(key, value)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Simulate a signed Twilio incoming or status webhook request."
    )
    parser.add_argument(
        "--event",
        choices=("incoming", "status"),
        default="incoming",
        help="Webhook endpoint to trigger (default: incoming).",
    )
    parser.add_argument(
        "--from",
        dest="caller",
        default="+15551234567",
        help="Caller phone number for incoming events.",
    )
    parser.add_argument(
        "--call-sid",
        default="",
        help="Twilio CallSid (required for status events; auto-generated for incoming).",
    )
    parser.add_argument(
        "--status",
        default="completed",
        choices=("answered", "in-progress", "completed", "busy", "canceled", "no-answer", "failed"),
        help="DialCallStatus for status events.",
    )
    parser.add_argument(
        "--duration",
        type=int,
        default=30,
        help="DialCallDuration in seconds for completed status events.",
    )
    parser.add_argument(
        "--target",
        default="http://127.0.0.1:8000",
        help="Local or remote Django base URL where the POST is sent.",
    )
    parser.add_argument(
        "--signature-base",
        default="",
        help="Origin used to compute X-Twilio-Signature (defaults to TWILIO_WEBHOOK_BASE_URL or --target).",
    )
    args = parser.parse_args()

    backend_dir = Path(__file__).resolve().parent.parent
    load_env(backend_dir / ".env")

    auth_token = os.environ.get("TWILIO_AUTH_TOKEN", "")
    if not auth_token:
        print("Error: TWILIO_AUTH_TOKEN is missing from env and backend/.env.", file=sys.stderr)
        return 1

    path = "/api/telephony/incoming/" if args.event == "incoming" else "/api/telephony/status/"
    target_base = args.target.rstrip("/")
    signature_base = (
        args.signature_base.strip().rstrip("/")
        or os.environ.get("TWILIO_WEBHOOK_BASE_URL", "").strip().rstrip("/")
        or target_base
    )

    if args.event == "incoming":
        call_sid = args.call_sid or f"CA-demo-{uuid.uuid4().hex[:16]}"
        payload = {
            "CallSid": call_sid,
            "From": args.caller,
            "To": os.environ.get("TWILIO_PHONE_NUMBER", "+15550000000"),
            "CallStatus": "ringing",
        }
    else:
        if not args.call_sid:
            print("Error: --call-sid is required when --event status is used.", file=sys.stderr)
            return 1
        call_sid = args.call_sid
        payload = {
            "CallSid": call_sid,
            "DialCallStatus": args.status,
        }
        if args.status == "completed":
            payload["DialCallDuration"] = str(max(0, args.duration))

    validator = RequestValidator(auth_token)
    signed_url = f"{signature_base}{path}"
    signature = validator.compute_signature(signed_url, payload)

    encoded = urllib.parse.urlencode(payload).encode("utf-8")
    request = urllib.request.Request(
        f"{target_base}{path}",
        data=encoded,
        method="POST",
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "X-Twilio-Signature": signature,
        },
    )

    print(f"Sending {args.event} webhook: CallSid={call_sid} target={target_base}{path}")
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            body = response.read().decode("utf-8", errors="replace")
            print(f"HTTP {response.status}")
            if body:
                print(body)
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        print(f"HTTP {exc.code}: {body}", file=sys.stderr)
        return 1
    except urllib.error.URLError as exc:
        print(f"Connection failed: {exc.reason}", file=sys.stderr)
        return 1

    if args.event == "incoming":
        print(f"Next: .venv/bin/python scripts/simulate_twilio_call.py --event status --call-sid {call_sid} --status completed --duration 45")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
