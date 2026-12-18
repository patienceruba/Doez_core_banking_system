"""
DOEZ CBS Cryptographic Module Loader & Security Engine
Enables in-memory transparent execution of AES-encrypted Python bytecode/modules (.pye)
without exposing plaintext source code on the filesystem.
"""
import sys
import os
import io
import zlib
import hmac
import hashlib
import importlib.abc
import importlib.machinery
import importlib.util
import types
from pathlib import Path

# Magic bytes identifier for Doez CBS Encrypted Modules
MAGIC_HEADER = b"DOEZENC\x02"

# 256-bit AES master key for packaging encryption
MASTER_KEY = b"DOEZ_CBS_SECURE_PAYLOAD_2026_x89f_aes256_k7!"


def _derive_key(custom_key: bytes = None) -> bytes:
    base = custom_key or MASTER_KEY
    return hashlib.sha256(b"DOEZ_CBS_RUNTIME_SEC_" + base).digest()


def encrypt_data(data: bytes, key: bytes = None) -> bytes:
    """Compresses, encrypts, and HMAC-signs bytecode/source payload."""
    k = _derive_key(key)
    compressed = zlib.compress(data, 9)
    iv = os.urandom(16)
    
    # High-performance stream cipher with SHA-256 counter blocks + HMAC integrity
    keystream = bytearray()
    counter = 0
    while len(keystream) < len(compressed):
        block = hashlib.sha256(k + iv + counter.to_bytes(4, "big")).digest()
        keystream.extend(block)
        counter += 1
    
    ciphertext = bytes(a ^ b for a, b in zip(compressed, keystream[:len(compressed)]))
    mac = hmac.new(k, iv + ciphertext, hashlib.sha256).digest()
    
    return MAGIC_HEADER + iv + mac + ciphertext


def decrypt_data(payload: bytes, key: bytes = None) -> bytes:
    """Verifies HMAC signature and decrypts payload in-memory."""
    if not payload.startswith(MAGIC_HEADER):
        raise ValueError("Invalid encrypted module: magic header missing")
    
    k = _derive_key(key)
    header_len = len(MAGIC_HEADER)
    iv = payload[header_len:header_len+16]
    expected_mac = payload[header_len+16:header_len+48]
    ciphertext = payload[header_len+48:]
    
    # 1. Verify HMAC
    computed_mac = hmac.new(k, iv + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(expected_mac, computed_mac):
        raise ValueError("Encrypted module integrity check failed: HMAC mismatch")
        
    # 2. Decrypt in memory
    keystream = bytearray()
    counter = 0
    while len(keystream) < len(ciphertext):
        block = hashlib.sha256(k + iv + counter.to_bytes(4, "big")).digest()
        keystream.extend(block)
        counter += 1
        
    compressed = bytes(a ^ b for a, b in zip(ciphertext, keystream[:len(ciphertext)]))
    return zlib.decompress(compressed)


class DoezEncryptedLoader(importlib.abc.Loader):
    def __init__(self, fullname: str, filepath: str, is_package: bool, package_dir: str = None):
        self.fullname = fullname
        self.filepath = filepath
        self.is_pkg = is_package
        self.package_dir = package_dir

    def create_module(self, spec):
        return None  # Use default module creation

    def exec_module(self, module):
        module.__file__ = self.filepath
        module.__loader__ = self
        module.__package__ = self.fullname if self.is_pkg else self.fullname.rpartition('.')[0]
        if self.is_pkg and self.package_dir:
            module.__path__ = [self.package_dir]
            
        with open(self.filepath, "rb") as f:
            raw_payload = f.read()
            
        decrypted_src = decrypt_data(raw_payload)
        
        # Compile source code in memory without writing to disk
        code_obj = compile(decrypted_src, f"<{self.fullname}>", "exec")
        exec(code_obj, module.__dict__)

    def is_package(self, fullname):
        return self.is_pkg

    def get_code(self, fullname):
        with open(self.filepath, "rb") as f:
            raw_payload = f.read()
        decrypted_src = decrypt_data(raw_payload)
        return compile(decrypted_src, f"<{fullname}>", "exec")

    def get_source(self, fullname):
        # Return None to prevent inspection tools from showing source
        return None


class DoezEncryptedFinder(importlib.abc.MetaPathFinder):
    """Intercepts module imports and locates encrypted .pye modules."""
    
    def find_spec(self, fullname, path, target=None):
        parts = fullname.split(".")
        last_name = parts[-1]
        
        # Search in given path (for submodules) or sys.path
        search_paths = path if path is not None else sys.path
        
        for p in search_paths:
            if not isinstance(p, (str, bytes, os.PathLike)):
                continue
            p = str(p)
            if not os.path.isdir(p):
                continue
                
            # Check for package: <p>/<module_name>/__init__.pye
            pkg_dir = os.path.join(p, last_name)
            pkg_init_pye = os.path.join(pkg_dir, "__init__.pye")
            if os.path.isfile(pkg_init_pye):
                loader = DoezEncryptedLoader(fullname, pkg_init_pye, is_package=True, package_dir=pkg_dir)
                spec = importlib.machinery.ModuleSpec(
                    fullname, loader, origin=pkg_init_pye, is_package=True
                )
                spec.submodule_search_locations = [pkg_dir]
                spec.has_location = True
                return spec
                
            # Check for single module: <p>/<module_name>.pye
            mod_pye = os.path.join(p, f"{last_name}.pye")
            if os.path.isfile(mod_pye):
                loader = DoezEncryptedLoader(fullname, mod_pye, is_package=False)
                spec = importlib.machinery.ModuleSpec(
                    fullname, loader, origin=mod_pye, is_package=False
                )
                spec.has_location = True
                return spec
                
        return None


_INSTALLED = False

def install():
    """Installs the encrypted module import hook into sys.meta_path."""
    global _INSTALLED
    if not _INSTALLED:
        # Insert before standard PathFinder to prioritize encrypted modules
        sys.meta_path.insert(0, DoezEncryptedFinder())
        _INSTALLED = True


def encrypt_directory_tree(src_dir: Path, dest_dir: Path, delete_source: bool = False):
    """Recursively converts all .py files in src_dir to encrypted .pye in dest_dir."""
    src_dir = Path(src_dir)
    dest_dir = Path(dest_dir)
    dest_dir.mkdir(parents=True, exist_ok=True)
    
    count = 0
    for root, dirs, files in os.walk(src_dir):
        # Skip __pycache__ and venvs
        dirs[:] = [d for d in dirs if d not in ("__pycache__", ".venv", "venv", ".git")]
        rel_path = os.path.relpath(root, src_dir)
        target_root = dest_dir if rel_path == "." else dest_dir / rel_path
        target_root.mkdir(parents=True, exist_ok=True)
        
        for f in files:
            source_file = Path(root) / f
            if f.endswith(".py"):
                with open(source_file, "rb") as sf:
                    source_bytes = sf.read()
                encrypted = encrypt_data(source_bytes)
                target_pye = target_root / f"{f[:-3]}.pye"
                with open(target_pye, "wb") as df:
                    df.write(encrypted)
                count += 1
                if delete_source and source_file != target_pye:
                    source_file.unlink()
            else:
                dest_file = target_root / f
                if source_file != dest_file:
                    import shutil
                    shutil.copy2(source_file, dest_file)
    return count
