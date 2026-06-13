# MNP Management System — Hostinger Deployment Guide
## Botad District, Gujarat

**Package version:** 2.0 (June 2026)  
**Node.js required:** 18+ (LTS recommended)  
**Database:** PostgreSQL (Neon, Supabase, or Railway — Hostinger MySQL is NOT supported)

---

## What's Included

| File/Folder | Purpose |
|-------------|---------|
| `start.mjs` | Main entry point — serves everything |
| `admin-auth.mjs` | Email OTP logic for admin login |
| `package.json` | App manifest |
| `server/` | Bundled Express API (all deps bundled in — no npm install needed) |
| `public/` | Pre-built React frontend (SPA + assets) |
| `public/admin-login.html` | Email OTP admin login page |
| `public/index.html` | Main SPA shell |
| `.env.example` | Environment variable template |
| `ecosystem.config.cjs` | PM2 process manager config (for VPS) |
| `nginx.conf` | Nginx reverse proxy template (for VPS) |

---

## Option A — Hostinger Node.js Hosting (Recommended)

### Step 1 — Get a PostgreSQL Database

Use one of these free providers:

| Provider | Free Tier | URL |
|----------|-----------|-----|
| Neon | ✅ Free | [neon.tech](https://neon.tech) |
| Supabase | ✅ Free | [supabase.com](https://supabase.com) |
| Railway | ✅ Free trial | [railway.app](https://railway.app) |

Copy the **Connection String** — it looks like:
`postgresql://user:password@host:5432/database?sslmode=require`

### Step 2 — Run the Database Schema

In your PostgreSQL provider's SQL editor, paste and run:

```sql
CREATE TABLE IF NOT EXISTS admins (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  email TEXT,
  address TEXT,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  current_latitude REAL,
  current_longitude REAL,
  last_location_update TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS operators (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mnp_requests (
  id SERIAL PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  operator_id INTEGER NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  gps_accuracy REAL NOT NULL,
  address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  assigned_staff_id INTEGER,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS access_logs (
  id SERIAL PRIMARY KEY,
  mobile TEXT NOT NULL,
  user_name TEXT,
  role TEXT,
  action TEXT NOT NULL,
  device_info TEXT,
  browser TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS settings (
  id SERIAL PRIMARY KEY,
  portal_name TEXT NOT NULL DEFAULT 'MNP Management System',
  theme TEXT NOT NULL DEFAULT 'blue',
  logo_url TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed default admin
INSERT INTO admins (name, mobile, is_active)
VALUES ('Admin', '0000000000', TRUE)
ON CONFLICT (mobile) DO NOTHING;

-- Seed telecom operators
INSERT INTO operators (name, code, is_enabled) VALUES
  ('Jio', 'JIO', TRUE),
  ('Airtel', 'AIR', TRUE),
  ('Vi (Vodafone Idea)', 'VI', TRUE),
  ('BSNL', 'BSN', TRUE)
ON CONFLICT (code) DO NOTHING;
```

### Step 3 — Upload Files to Hostinger

1. Log into [hPanel](https://hpanel.hostinger.com)
2. Go to **Hosting → Manage → File Manager**
3. Navigate to your Node.js app root folder
4. **Upload all files from this ZIP** — maintain folder structure exactly:
   ```
   start.mjs
   admin-auth.mjs
   package.json
   ecosystem.config.cjs
   nginx.conf
   .env.example
   server/   (entire folder)
   public/   (entire folder)
   ```

### Step 4 — Set Environment Variables

In hPanel → **Node.js** → **Environment Variables**:

| Variable | Value |
|----------|-------|
| `DATABASE_URL` | Your PostgreSQL connection string |
| `SESSION_SECRET` | Any 64-character random string |
| `NODE_ENV` | `production` |
| `ADMIN_EMAIL` | `vijaymanasuriya1@gmail.com` |

Generate a secret: visit [randomkeygen.com](https://randomkeygen.com) → copy a "504-bit WPA Key"

### Step 5 — Set Startup File

In hPanel → **Node.js** settings:
- **Startup file:** `start.mjs`
- **Node.js version:** 18.x or 20.x (LTS)

### Step 6 — Start the App

Click **Restart** (or **Start**) in the Node.js panel. Wait 10–15 seconds, then visit your domain.

---

## Option B — VPS with PM2 + Nginx

### Install Node.js & PM2

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
npm install -g pm2
```

### Upload & Configure

```bash
cd /var/www/mnp-app
cp .env.example .env
nano .env   # Fill in DATABASE_URL and SESSION_SECRET
```

### Start with PM2

```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup   # run the printed command to enable auto-start on reboot
```

### Configure Nginx

```bash
sudo cp nginx.conf /etc/nginx/sites-available/mnp-app
# Edit server_name in the file to your actual domain
sudo ln -s /etc/nginx/sites-available/mnp-app /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl restart nginx
```

### Enable HTTPS

```bash
sudo apt install certbot python3-certbot-nginx -y
sudo certbot --nginx -d yourdomain.com
```

---

## URLs After Deployment

| Page | URL |
|------|-----|
| Customer Portal / Home | `yourdomain.com/` |
| **Admin Login** (Email OTP) | `yourdomain.com/admin-login` |
| Admin Dashboard | `yourdomain.com/admin/dashboard` |
| Staff Login | `yourdomain.com/staff/login` |
| Staff Dashboard | `yourdomain.com/staff/dashboard` |

---

## Admin Login

1. Visit `yourdomain.com/admin-login`
2. Enter email: `vijaymanasuriya1@gmail.com`
3. Click **Send OTP** — the OTP appears on screen (demo mode)
4. Enter OTP → redirected to Admin Dashboard

> To send real OTP emails, configure `SMTP_*` variables in `.env` (see below).

---

## Staff Login & Activation

**Staff login:** `yourdomain.com/staff/login` → enter mobile number

**Status messages:**
- Active staff → Dashboard opens immediately
- Inactive staff → "Your account is inactive. Please ask the admin to activate your account."
- Unregistered mobile → "This mobile number is not registered as staff."

### ✅ Auto-Activation (v2.0 fix)

When admin creates a new staff member, the system **automatically sets the account to Active**. Staff can login immediately — no manual activation step needed.

To manually activate/deactivate staff: Admin Panel → Staff Management → click Activate/Deactivate button.

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `DATABASE_URL must be set` | Add `DATABASE_URL` env variable in hPanel |
| White screen / blank page | Check Node.js startup log in hPanel |
| Admin login fails | Visit `/admin-login`, not `/admin/login` |
| Staff 401 Unauthorized | Admin must activate the staff in the admin panel |
| Port errors | Do not hardcode ports — `start.mjs` reads `process.env.PORT` automatically |
| Static assets 404 | Ensure the `public/` folder is uploaded with its full contents |
| App crashes on start | Verify `DATABASE_URL` is correct and the database is accessible |

---

## Environment Variables Reference

```env
# ── Required ────────────────────────────────────────────────────────
DATABASE_URL=postgresql://user:password@host:5432/database?sslmode=require
SESSION_SECRET=replace-with-64-char-random-string
NODE_ENV=production

# ── Admin access ────────────────────────────────────────────────────
# Only this email can access the admin panel via OTP
ADMIN_EMAIL=vijaymanasuriya1@gmail.com

# ── Optional: Real email OTP delivery ───────────────────────────────
# Leave blank to use demo mode (OTP shown on screen)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-gmail@gmail.com
SMTP_PASS=your-gmail-app-password
SMTP_FROM=noreply@yourdomain.com
```

---

## Package Structure

```
hostinger-deploy/
├── start.mjs                    ← Set this as your startup file
├── admin-auth.mjs               ← Email OTP module
├── package.json
├── ecosystem.config.cjs         ← PM2 config (VPS only)
├── nginx.conf                   ← Nginx template (VPS only)
├── .env.example                 ← Copy to .env and fill in values
├── server/
│   ├── index.mjs                ← Bundled Express API
│   ├── pino-file.mjs
│   ├── pino-pretty.mjs
│   ├── pino-worker.mjs
│   └── thread-stream-worker.mjs
└── public/
    ├── index.html               ← React SPA shell
    ├── admin-login.html         ← Standalone admin login page
    ├── favicon.svg
    ├── robots.txt
    ├── .htaccess
    └── assets/
        ├── index-*.js           ← Bundled React JavaScript
        └── index-*.css          ← Styles
```

---

*MNP Management System — Botad District, Gujarat*  
*Deployment package v2.0 — June 2026*
