import re

import phonenumbers
from django.conf import settings
from phonenumbers import PhoneNumberFormat


def normalize_phone(value):
    value = (value or "").strip()
    if not value:
        return ""
    try:
        parsed = phonenumbers.parse(value, getattr(settings, "PHONE_DEFAULT_REGION", "US"))
        if phonenumbers.is_valid_number(parsed):
            return phonenumbers.format_number(parsed, PhoneNumberFormat.E164)
    except phonenumbers.NumberParseException:
        pass
    digits = re.sub(r"\D", "", value)
    return f"+{digits}" if value.startswith("+") and digits else digits
