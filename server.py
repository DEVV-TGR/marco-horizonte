#!/usr/bin/env python3
"""Compatible command-line entry point. HTTP implementation lives in backend/."""
from backend.http import AuthConfig, AuthState, COOKIE_NAME, create_server, main

if __name__ == "__main__":
    main()
