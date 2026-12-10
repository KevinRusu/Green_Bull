"""Check that the keys a feature needs are actually set.

`Settings` lets every key be empty so the app can load without all of them.
Code that needs a key calls a `require_*` function here and gets a clear
error naming the missing variable. Error messages never contain key values.
"""

from green_bull.settings import Settings


class MissingSettingError(Exception):
    """One or more required settings are empty. The message names them."""


def require_alpaca_keys(settings: Settings) -> tuple[str, str]:
    """Return (api_key, secret_key) as plain strings, or raise MissingSettingError.

    Empty or whitespace-only values count as missing.
    """
    key = settings.alpaca_api_key.get_secret_value().strip()
    secret = settings.alpaca_secret_key.get_secret_value().strip()

    missing = [
        name
        for name, value in (("ALPACA_API_KEY", key), ("ALPACA_SECRET_KEY", secret))
        if not value
    ]
    if missing:
        raise MissingSettingError(
            f"Missing in .env: {', '.join(missing)}. "
            "Copy .env.example to .env and fill in your Alpaca PAPER keys."
        )
    return key, secret
