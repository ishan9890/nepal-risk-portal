"""Turn an admin password into the value for ADMIN_PASSWORD_HASH.

Run from the backend folder: python -m app.hash_password
The password itself is never stored or shown.
"""
import getpass

from app.services.auth import MIN_PASSWORD_LENGTH, hash_password


def main() -> None:
    password = getpass.getpass("New admin password (nothing appears while you type): ")
    if len(password) < MIN_PASSWORD_LENGTH:
        raise SystemExit(f"Use at least {MIN_PASSWORD_LENGTH} characters.")
    if getpass.getpass("Type it again: ") != password:
        raise SystemExit("The two passwords are different. Nothing was created.")
    print("\nADMIN_PASSWORD_HASH value:\n")
    print(hash_password(password))


if __name__ == "__main__":
    main()
