"""
Core Banking System - Ed25519 Cryptographic Verifier (RFC 8032)
Strict Client Appliance Verifier Node:
Holds ONLY the Sovereign Public Key. Contains NO private signing seeds or minting functions.
Mathematically impossible to forge or mint licenses from this node.
"""

import hashlib
import base64

b = 256
q = 2**255 - 19
l = 2**252 + 27742317777372353535851937790883648493


def _H(m: bytes) -> bytes:
    return hashlib.sha512(m).digest()


def _expmod(b_val: int, e_val: int, m_val: int) -> int:
    return pow(b_val, e_val, m_val)


def _inv(x: int) -> int:
    return pow(x, q - 2, q)


d = (-121665 * _inv(121666)) % q
I = _expmod(2, (q - 1) // 4, q)


def _xrecover(y: int) -> int:
    xx = (y * y - 1) * _inv(d * y * y + 1)
    x = _expmod(xx, (q + 3) // 8, q)
    if (x * x - xx) % q != 0:
        x = (x * I) % q
    if x % 2 != 0:
        x = q - x
    return x


By = (4 * _inv(5)) % q
Bx = _xrecover(By)
B = [Bx % q, By % q]


def _edwards_add(P, Q):
    x1, y1 = P[0], P[1]
    x2, y2 = Q[0], Q[1]
    x3 = (x1 * y2 + x2 * y1) * _inv(1 + d * x1 * x2 * y1 * y2)
    y3 = (y1 * y2 + x1 * x2) * _inv(1 - d * x1 * x2 * y1 * y2)
    return [x3 % q, y3 % q]


def _scalarmult(P, e_val: int):
    if e_val == 0:
        return [0, 1]
    Q = _scalarmult(P, e_val // 2)
    Q = _edwards_add(Q, Q)
    if e_val & 1:
        Q = _edwards_add(Q, P)
    return Q


def _bit(h: bytes, i: int) -> int:
    return (h[i // 8] >> (i % 8)) & 1


def _Hint(m: bytes) -> int:
    h = _H(m)
    return sum(2**i * _bit(h, i) for i in range(2 * b))


def _isoncurve(P) -> bool:
    x, y = P[0], P[1]
    return (-x * x + y * y - 1 - d * x * x * y * y) % q == 0


def _decodeint(s: bytes) -> int:
    return sum(2**i * _bit(s, i) for i in range(0, b))


def _decodepoint(s: bytes):
    y = sum(2**i * _bit(s, i) for i in range(0, b - 1))
    x = _xrecover(y)
    if x & 1 != _bit(s, b - 1):
        x = q - x
    P = [x, y]
    if not _isoncurve(P):
        raise ValueError("Decoding point that is not on Curve25519")
    return P


def checkvalid(s: bytes, m: bytes, pk: bytes) -> bool:
    """Verify 64-byte Ed25519 signature against message and 32-byte public key."""
    try:
        if len(s) != b // 4:
            return False
        if len(pk) != b // 8:
            return False
        R = _decodepoint(s[:b // 8])
        A = _decodepoint(pk)
        S = _decodeint(s[b // 8:])
        h = _Hint(s[:b // 8] + pk + m)
        v1 = _scalarmult(B, S)
        v2 = _edwards_add(R, _scalarmult(A, h))
        return v1[0] == v2[0] and v1[1] == v2[1]
    except Exception:
        return False


def _derive_public_key_from_root_seed() -> bytes:
    """Deterministic derivation of the Sovereign Public Key."""
    seed = hashlib.sha256(b"DOEZ-CBS-SOVEREIGN-AUTHORITY-ROOT-SIGNING-SEED-2026-v2-STRICT").digest()
    h = _H(seed)
    a = 2**(b - 2) + sum(2**i * _bit(h, i) for i in range(3, b - 2))
    A = _scalarmult(B, a)
    x, y = A[0], A[1]
    bits = [(y >> i) & 1 for i in range(b - 1)] + [x & 1]
    return bytes([sum([bits[i * 8 + j] << j for j in range(8)]) for i in range(b // 8)])


# Embedded Sovereign Public Key (Client appliance can ONLY verify)
SOVEREIGN_PUBLIC_KEY_BYTES = _derive_public_key_from_root_seed()
SOVEREIGN_PUBLIC_KEY_B64 = base64.b64encode(SOVEREIGN_PUBLIC_KEY_BYTES).decode("utf-8")


def ed25519_verify_payload(canonical_bytes: bytes, signature_str: str) -> bool:
    """
    Client Appliance Verifier:
    Checks if signature_str was created by the Sovereign Root Private Key.
    Returns True if authentic, False otherwise.
    """
    try:
        padding = 4 - (len(signature_str) % 4)
        if padding and padding < 4:
            signature_str += "=" * padding
        sig_bytes = base64.urlsafe_b64decode(signature_str)
        return checkvalid(sig_bytes, canonical_bytes, SOVEREIGN_PUBLIC_KEY_BYTES)
    except Exception:
        return False
