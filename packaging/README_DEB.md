# DOEZ Core Banking System (CBS) - Debian (.deb) Packaging Guide

This directory contains the Debian packaging architecture for **DOEZ Core Banking System (CBS)**. It enables deploying the complete full-stack banking system onto **Ubuntu 20.04/22.04/24.04 LTS, Debian 11/12 Bullseye/Bookworm**, or any Debian-compatible Linux distribution with a single command:

```bash
sudo dpkg -i doez-cbs_1.0.0_amd64.deb
```

---

## 📦 What the Package Installs & Configures

| Component | Target Location | Description |
| :--- | :--- | :--- |
| **Backend Service** | `/opt/doez-cbs/backend` | FastAPI application, database models, seeders, and accounting engine. |
| **Frontend Static SPA** | `/opt/doez-cbs/frontend/dist` | Production Vite + React bundle. |
| **Database Schemas** | `/opt/doez-cbs/database_schemas` | Full SQL DDL migration files for initial provisioning. |
| **Python Virtualenv** | `/opt/doez-cbs/venv` | Dedicated, isolated Python environment with all required dependencies. |
| **System User** | `doez:doez` | Isolated, unprivileged system service account. |
| **Configuration** | `/etc/doez-cbs/doez-cbs.env` | Production database connection strings, JWT secret, and API keys. |
| **Nginx Reverse Proxy** | `/etc/nginx/sites-available/doez-cbs.conf` | High-performance reverse proxy for static assets, SPA routing, and backend `/api/` forwarding. |
| **Systemd Service** | `/lib/systemd/system/doez-cbs.service` | Auto-restarting background service managed by `systemctl`. |
| **Management CLI** | `/usr/bin/doez-cbs` | Command-line tool for starting, stopping, checking logs, and running database initializations. |

---

## 🛠️ How to Build the `.deb` Package

### Option A: Cross-Platform Build (Works on Windows, macOS, and Linux)
Requires only standard Python 3:

```bash
python packaging/build_deb.py
```

The output package will be generated inside the `dist/` folder:
`dist/doez-cbs_1.0.0_amd64.deb`

### Option B: Native Linux / CI/CD Build
Requires `dpkg-deb`, `npm`, and `rsync`:

```bash
chmod +x packaging/build_deb.sh
./packaging/build_deb.sh
```

---

## 🚀 Installation on Target Server

### 1. Copy and Install `.deb`
```bash
sudo dpkg -i doez-cbs_1.0.0_amd64.deb

# Fix any missing system dependencies (Python, Nginx, PostgreSQL client, etc.)
sudo apt-get update
sudo apt-get install -f
```

### 2. Configure Database Credentials
Edit `/etc/doez-cbs/doez-cbs.env` to point to your PostgreSQL instance:

```bash
sudo nano /etc/doez-cbs/doez-cbs.env
```

Example configuration:
```ini
DB_HOST=localhost
DB_PORT=5432
DB_USER=doez_cbs_user
DB_PASSWORD=YourSecurePassword123
DB_NAME=doez_cbs_db
DATABASE_URL=postgresql://doez_cbs_user:YourSecurePassword123@localhost:5432/doez_cbs_db
SECRET_KEY=generate-a-strong-random-hex-string-for-jwt
```

### 3. Initialize Database & Seed Catalog
Run the built-in initialization command:

```bash
sudo doez-cbs init-db
```

### 4. Start & Verify Service
```bash
# Check status
sudo doez-cbs status

# Start / restart
sudo doez-cbs restart

# View live logs
sudo doez-cbs logs -f
```

### 5. Access the Web Application
Open your web browser and navigate to:
`http://<server-ip-or-domain>/`

---

## 🧰 Management CLI Reference (`doez-cbs`)

| Command | Action |
| :--- | :--- |
| `sudo doez-cbs start` | Start the FastAPI backend service |
| `sudo doez-cbs stop` | Stop the backend service |
| `sudo doez-cbs restart` | Restart backend service |
| `sudo doez-cbs status` | Check status of backend & Nginx |
| `sudo doez-cbs logs` | Show the last 50 lines of logs |
| `sudo doez-cbs logs -f` | Follow live real-time logs |
| `sudo doez-cbs init-db` | Run table creations and permissions seeders |
| `sudo doez-cbs backup` | Create a timestamped PostgreSQL backup in `/opt/doez-cbs/backups` |
| `sudo doez-cbs shell` | Launch an interactive Python shell with database session `db` |
