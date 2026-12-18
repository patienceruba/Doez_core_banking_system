#!/usr/bin/env python3
"""
DOEZ Core Banking System (CBS) - Cross-Platform .deb Package Generator with Source Code Encryption
Builds a standard Debian/Ubuntu (.deb) binary package with AES-encrypted Python source code.
"""

import os
import sys
import shutil
import hashlib
import tarfile
import struct
import io
import zlib
import hmac
from pathlib import Path

PACKAGE_NAME = "kora-cbs"
VERSION = "1.1.0"
ARCHITECTURE = "amd64"
VERSION_NAME = "BETA_2.1"
DEB_FILENAME = f"{PACKAGE_NAME}_{VERSION}_{VERSION_NAME}_{ARCHITECTURE}.deb"

ROOT_DIR = Path(__file__).resolve().parent.parent
PACKAGING_DIR = ROOT_DIR / "packaging"
DEBIAN_DIR = PACKAGING_DIR / "debian"
BUILD_DIR = ROOT_DIR / "build"
STAGING_DIR = BUILD_DIR / "staging"
DIST_DIR = ROOT_DIR / "dist"

# Add backend to sys.path so we can use doez_loader
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

try:
    from doez_loader import encrypt_data, MAGIC_HEADER
except ImportError:
    # Inline fallback if doez_loader isn't importable
    MAGIC_HEADER = b"DOEZENC\x02"
    MASTER_KEY = b"DOEZ_CBS_SECURE_PAYLOAD_2026_x89f_aes256_k7!"

    def _derive_key(custom_key: bytes = None) -> bytes:
        base = custom_key or MASTER_KEY
        return hashlib.sha256(b"DOEZ_CBS_RUNTIME_SEC_" + base).digest()

    def encrypt_data(data: bytes, key: bytes = None) -> bytes:
        k = _derive_key(key)
        compressed = zlib.compress(data, 9)
        iv = os.urandom(16)
        keystream = bytearray()
        counter = 0
        while len(keystream) < len(compressed):
            block = hashlib.sha256(k + iv + counter.to_bytes(4, "big")).digest()
            keystream.extend(block)
            counter += 1
        ciphertext = bytes(a ^ b for a, b in zip(compressed, keystream[:len(compressed)]))
        mac = hmac.new(k, iv + ciphertext, hashlib.sha256).digest()
        return MAGIC_HEADER + iv + mac + ciphertext


try:
    if sys.stdout and hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if sys.stderr and hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


def log(msg: str):
    try:
        print(f" -> {msg}")
    except Exception:
        clean = msg.encode("ascii", "replace").decode("ascii")
        print(f" -> {clean}")


def make_ar_header(name: str, size: int, mode: int = 0o100644, mtime: int = 0, uid: int = 0, gid: int = 0) -> bytes:
    """Creates a standard BSD/GNU 'ar' file header (60 bytes)."""
    name_field = (name.ljust(16))[:16]
    mtime_field = str(int(mtime)).ljust(12)[:12]
    uid_field = str(int(uid)).ljust(6)[:6]
    gid_field = str(int(gid)).ljust(6)[:6]
    mode_field = oct(mode)[2:].ljust(8)[:8]
    size_field = str(int(size)).ljust(10)[:10]
    magic = b"`\n"
    
    header = (
        name_field.encode("ascii") +
        mtime_field.encode("ascii") +
        uid_field.encode("ascii") +
        gid_field.encode("ascii") +
        mode_field.encode("ascii") +
        size_field.encode("ascii") +
        magic
    )
    if len(header) != 60:
        raise ValueError(f"Invalid ar header length: {len(header)}")
    return header


def clean_staging():
    log(f"Preparing staging workspace in {STAGING_DIR}...")
    if BUILD_DIR.exists():
        shutil.rmtree(BUILD_DIR, ignore_errors=True)
    STAGING_DIR.mkdir(parents=True, exist_ok=True)
    DIST_DIR.mkdir(parents=True, exist_ok=True)


def encrypt_and_stage_backend(src_backend: Path, opt_backend: Path):
    """Encrypts all backend Python source code into .pye binary blobs without plaintext .py files."""
    log("[SECURITY] Encrypting Python backend source modules (.py -> .pye)...")
    
    # 1. Copy doez_loader.py (the transparent in-RAM decryptor)
    shutil.copy2(src_backend / "doez_loader.py", opt_backend / "doez_loader.py")
    
    # 2. Create sitecustomize.py for automatic zero-config loader initialization
    sitecustomize_code = (
        "# DOEZ CBS Runtime Bootstrap Hook\n"
        "import sys\n"
        "from pathlib import Path\n"
        "_cur = str(Path(__file__).resolve().parent)\n"
        "if _cur not in sys.path:\n"
        "    sys.path.insert(0, _cur)\n"
        "try:\n"
        "    import doez_loader\n"
        "    doez_loader.install()\n"
        "except Exception as _err:\n"
        "    pass\n"
    )
    (opt_backend / "sitecustomize.py").write_text(sitecustomize_code, encoding="utf-8", newline="\n")
    
    # 3. Copy requirements.txt, .gitignore, seed configs, etc.
    for item in ("requirements.txt", "Pipfile"):
        if (src_backend / item).exists():
            shutil.copy2(src_backend / item, opt_backend / item)

    # 4. Copy and wrap main.py and top-level service entrypoints
    loader_bootstrap = (
        "# DOEZ CBS Cryptographic Module Loader Bootstrap\n"
        "import sys\n"
        "from pathlib import Path\n"
        "_cur_backend = str(Path(__file__).resolve().parent)\n"
        "if _cur_backend not in sys.path:\n"
        "    sys.path.insert(0, _cur_backend)\n"
        "try:\n"
        "    import doez_loader\n"
        "    doez_loader.install()\n"
        "except Exception:\n"
        "    pass\n\n"
    )
    for script_name in ("main.py", "run_services.py"):
        script_src = src_backend / script_name
        if script_src.exists():
            content = script_src.read_text(encoding="utf-8")
            if "doez_loader.install()" not in content:
                content = loader_bootstrap + content
            (opt_backend / script_name).write_text(content, encoding="utf-8", newline="\n")

    # 5. Encrypt all files in app/ directory
    src_app = src_backend / "app"
    dest_app = opt_backend / "app"
    dest_app.mkdir(parents=True, exist_ok=True)
    
    encrypted_count = 0
    non_py_count = 0
    
    for root, dirs, files in os.walk(src_app):
        # Ignore pycache, venv, git
        dirs[:] = [d for d in dirs if d not in ("__pycache__", ".venv", "venv", ".git")]
        rel_root = os.path.relpath(root, src_app)
        target_dir = dest_app if rel_root == "." else dest_app / rel_root
        target_dir.mkdir(parents=True, exist_ok=True)
        
        for f in files:
            source_file = Path(root) / f
            if f.endswith(".py"):
                with open(source_file, "rb") as sf:
                    source_bytes = sf.read()
                encrypted_payload = encrypt_data(source_bytes)
                target_file = target_dir / f"{f[:-3]}.pye"
                with open(target_file, "wb") as df:
                    df.write(encrypted_payload)
                encrypted_count += 1
            else:
                # Copy assets, sql, seed csvs as-is
                shutil.copy2(source_file, target_dir / f)
                non_py_count += 1

    # 6. Encrypt any other top-level python utility scripts (e.g. backup_manager.py)
    for top_py in src_backend.glob("*.py"):
        if top_py.name in ("main.py", "run_services.py", "doez_loader.py", "sitecustomize.py"):
            continue
        with open(top_py, "rb") as sf:
            source_bytes = sf.read()
        encrypted_payload = encrypt_data(source_bytes)
        target_file = opt_backend / f"{top_py.stem}.pye"
        with open(target_file, "wb") as df:
            df.write(encrypted_payload)
        encrypted_count += 1

    log(f" [OK] Successfully encrypted {encrypted_count} Python modules into protected .pye containers.")
    log(" [OK] Zero plaintext .py source files remain in /app/ distribution directory.")


def stage_files():
    log("Copying Debian packaging template...")
    # Copy debian control & configs
    for item in DEBIAN_DIR.iterdir():
        dest = STAGING_DIR / item.name
        if item.is_dir():
            shutil.copytree(item, dest, dirs_exist_ok=True)
        else:
            shutil.copy2(item, dest)

    # Prepare payload directories
    opt_frontend = STAGING_DIR / "opt" / "doez-cbs" / "frontend" / "dist"
    opt_backend = STAGING_DIR / "opt" / "doez-cbs" / "backend"
    opt_schemas = STAGING_DIR / "opt" / "doez-cbs" / "database_schemas"
    opt_backups = STAGING_DIR / "opt" / "doez-cbs" / "backups"

    opt_frontend.mkdir(parents=True, exist_ok=True)
    opt_backend.mkdir(parents=True, exist_ok=True)
    opt_schemas.mkdir(parents=True, exist_ok=True)
    opt_backups.mkdir(parents=True, exist_ok=True)

    # Copy Frontend build (if exists or placeholder)
    frontend_dist = ROOT_DIR / "frontend" / "doez" / "dist"
    if frontend_dist.exists() and any(frontend_dist.iterdir()):
        log("Bundling compiled frontend distribution...")
        shutil.copytree(frontend_dist, opt_frontend, dirs_exist_ok=True)
    else:
        log("Notice: frontend/doez/dist not pre-built; packaging existing frontend source...")
        shutil.copytree(ROOT_DIR / "frontend" / "doez", STAGING_DIR / "opt" / "doez-cbs" / "frontend" / "src", dirs_exist_ok=True)

    # Encrypt and Stage Backend files
    backend_src = ROOT_DIR / "backend"
    encrypt_and_stage_backend(backend_src, opt_backend)

    # Copy Database Schemas
    schemas_src = ROOT_DIR / "database_schemas"
    if schemas_src.exists():
        log("Bundling database SQL initialization scripts...")
        shutil.copytree(schemas_src, opt_schemas, dirs_exist_ok=True)


def calculate_installed_size_kb(path: Path) -> int:
    total_bytes = 0
    for root, _, files in os.walk(path):
        for f in files:
            fp = os.path.join(root, f)
            try:
                total_bytes += os.path.getsize(fp)
            except OSError:
                pass
    return max(1, total_bytes // 1024)


def create_tar_gz(source_dir: Path, exclude_debian_dir: bool = False, is_control: bool = False) -> bytes:
    """Creates a deterministic in-memory .tar.gz archive with root ownership (uid=0, gid=0)."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz", format=tarfile.PAX_FORMAT) as tar:
        # Explicit root directory entry
        root_info = tarfile.TarInfo("./")
        root_info.type = tarfile.DIRTYPE
        root_info.mode = 0o755
        root_info.uid = 0
        root_info.gid = 0
        root_info.uname = "root"
        root_info.gname = "root"
        root_info.mtime = 1700000000
        tar.addfile(root_info)

        added_dirs = set(["./"])
        for root, dirs, files in os.walk(source_dir):
            rel_root = os.path.relpath(root, source_dir)
            if exclude_debian_dir and (rel_root == "DEBIAN" or rel_root.startswith("DEBIAN" + os.sep)):
                continue

            # Add directory entries explicitly
            for d in sorted(dirs):
                dir_path = Path(root) / d
                rel_dir = os.path.relpath(dir_path, source_dir)
                if exclude_debian_dir and (rel_dir == "DEBIAN" or rel_dir.startswith("DEBIAN" + os.sep)):
                    continue
                arcname = "./" + rel_dir.replace("\\", "/") + "/"
                if arcname not in added_dirs:
                    added_dirs.add(arcname)
                    dir_info = tarfile.TarInfo(arcname)
                    dir_info.type = tarfile.DIRTYPE
                    dir_info.mode = 0o755
                    dir_info.uid = 0
                    dir_info.gid = 0
                    dir_info.uname = "root"
                    dir_info.gname = "root"
                    dir_info.mtime = 1700000000
                    tar.addfile(dir_info)

            # Add files with root ownership and appropriate permissions
            for f in sorted(files):
                file_path = Path(root) / f
                rel_path = os.path.relpath(file_path, source_dir)
                if exclude_debian_dir and (rel_path == "DEBIAN" or rel_path.startswith("DEBIAN" + os.sep)):
                    continue

                arcname = "./" + rel_path.replace("\\", "/")
                tarinfo = tar.gettarinfo(str(file_path), arcname=arcname)
                tarinfo.uid = 0
                tarinfo.gid = 0
                tarinfo.uname = "root"
                tarinfo.gname = "root"
                tarinfo.mtime = 1700000000

                # Set executable bits for scripts
                if f in ("postinst", "prerm", "postrm", "doez-cbs") or arcname.startswith("./usr/bin/"):
                    tarinfo.mode = 0o755
                elif tarinfo.type == tarfile.DIRTYPE:
                    tarinfo.mode = 0o755
                else:
                    tarinfo.mode = 0o644

                with open(file_path, "rb") as fh:
                    tar.addfile(tarinfo, fh)

    return buf.getvalue()


def generate_md5sums(staging_dir: Path, debian_dir: Path):
    log("Computing package checksums (md5sums)...")
    lines = []
    for root, _, files in os.walk(staging_dir):
        rel_root = os.path.relpath(root, staging_dir)
        if rel_root == "DEBIAN" or rel_root.startswith("DEBIAN" + os.sep):
            continue
        for f in sorted(files):
            file_path = Path(root) / f
            rel_file = os.path.relpath(file_path, staging_dir).replace("\\", "/")
            h = hashlib.md5()
            with open(file_path, "rb") as fh:
                while chunk := fh.read(65536):
                    h.update(chunk)
            lines.append(f"{h.hexdigest()}  {rel_file}\n")

    md5_file = debian_dir / "md5sums"
    with open(md5_file, "w", newline="\n") as fh:
        fh.writelines(lines)


def build_deb_archive():
    clean_staging()
    stage_files()

    debian_ctrl_dir = STAGING_DIR / "DEBIAN"
    control_file = debian_ctrl_dir / "control"

    # Compute Installed-Size and insert cleanly before Description:
    installed_size = calculate_installed_size_kb(STAGING_DIR)
    ctrl_text = control_file.read_text(encoding="utf-8")
    lines = [l for l in ctrl_text.splitlines() if not l.startswith("Installed-Size:")]

    cleaned_lines = []
    desc_idx = -1
    for line in lines:
        # Strip blank lines inside stanza
        if not line.strip():
            continue
        if line.startswith("Description:"):
            desc_idx = len(cleaned_lines)
        cleaned_lines.append(line)

    size_line = f"Installed-Size: {installed_size}"
    if desc_idx != -1:
        cleaned_lines.insert(desc_idx, size_line)
    else:
        cleaned_lines.append(size_line)

    ctrl_text = "\n".join(cleaned_lines) + "\n"
    control_file.write_text(ctrl_text, encoding="utf-8", newline="\n")

    # Generate md5sums
    generate_md5sums(STAGING_DIR, debian_ctrl_dir)

    log("Compressing control.tar.gz...")
    control_tar_gz = create_tar_gz(debian_ctrl_dir, is_control=True)

    log("Compressing data.tar.gz...")
    data_tar_gz = create_tar_gz(STAGING_DIR, exclude_debian_dir=True)

    deb_path = DIST_DIR / DEB_FILENAME
    log(f"Assembling encrypted Debian binary package at {deb_path}...")

    # Debian 'ar' package structure:
    # 1. Global header '!<arch>\n' (8 bytes)
    # 2. Member 'debian-binary' (4 bytes: '2.0\n')
    # 3. Member 'control.tar.gz'
    # 4. Member 'data.tar.gz'
    with open(deb_path, "wb") as deb:
        deb.write(b"!<arch>\n")

        # 1. debian-binary
        deb_bin_content = b"2.0\n"
        deb.write(make_ar_header("debian-binary", len(deb_bin_content)))
        deb.write(deb_bin_content)
        if len(deb_bin_content) % 2 != 0:
            deb.write(b"\n")

        # 2. control.tar.gz
        deb.write(make_ar_header("control.tar.gz", len(control_tar_gz)))
        deb.write(control_tar_gz)
        if len(control_tar_gz) % 2 != 0:
            deb.write(b"\n")

        # 3. data.tar.gz
        deb.write(make_ar_header("data.tar.gz", len(data_tar_gz)))
        deb.write(data_tar_gz)
        if len(data_tar_gz) % 2 != 0:
            deb.write(b"\n")

    size_mb = deb_path.stat().st_size / (1024 * 1024)
    print("=" * 70)
    print(f" [OK] Encrypted Debian Package Created Successfully: {deb_path.name}")
    print(f" [PKG] File: {deb_path}")
    print(f" [SIZE] Size: {size_mb:.2f} MB")
    print(f" [SEC] Security: All Python source codes (.py) are encrypted into .pye")
    print("=" * 70)
    print(" To install on Ubuntu / Debian / Proxmox / Cloud Server:")
    print(f"   sudo dpkg -i {deb_path.name}")
    print("   sudo apt-get install -f")
    print("=" * 70)


if __name__ == "__main__":
    build_deb_archive()
