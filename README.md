# Bookary — Library Management System Website (Supabase Backend)

A full-stack **Library Management System Website** built for colleges, schools, and academic departments using **HTML, CSS, JavaScript**, backed by **Supabase** (**PostgreSQL + Row Level Security + Supabase Auth + Postgres RPCs + Edge Functions**), plus a local static server (`server.py`) and MySQL reference schema (`database/mysql_schema.sql`).

---

## 1. Quick Start

Run the static server from `d:\lib`:

```powershell
python server.py
```

Then open **http://127.0.0.1:8000** in your browser. All database, auth, and backend logic connects directly to the live **Supabase** project (`https://xndosirplgopkktfnudv.supabase.co`).

---

## 2. Supabase Backend Architecture

- **Database (`public` schema)**: `profiles`, `categories`, `books`, `issues`, `activity_logs`, `contact_messages` with foreign-key indexes and strict `CHECK` constraints.
- **Security (`private` schema + RLS)**:
  - Explicit `GRANT`s for `anon`, `authenticated`, and `service_role`.
  - Row Level Security enabled on every `public` table (`is_active_staff()`, `is_active_admin()` in non-exposed `private` schema).
  - Privilege-escalation trigger (`trg_guard_profile_privileges`) prevents non-admins from altering `role` or `status`.
- **Atomic RPCs (`SECURITY INVOKER`)**:
  - `public.issue_book(...)` — checks stock, inserts issue record, decrements `available_copies`, and logs activity atomically.
  - `public.return_book(...)` — computes `₹5/day` late fines, records return, increments `available_copies`, and logs activity atomically.
- **Edge Functions**:
  - `student-register` (`verify_jwt: false`) — registers new Student accounts with immediate confirmation and enforced `student` role.
  - `admin-users` (`verify_jwt: true`) — Admin-only creation, suspension/activation, and deletion of Librarians & Students via `SUPABASE_SERVICE_ROLE_KEY`.

---

## 3. Demo Accounts (Pre-seeded in Supabase Auth)

| Role | Email | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@library.edu` | `admin123` | Full catalog, issue/return, student & librarian management, reports/CSV export, activity logs, inquiries |
| **Librarian** | `librarian@library.edu` | `lib123` | Manage books & categories, issue/return books, view students, reports & activity logs |
| **Student** | `student@library.edu` | `student123` | Search books, check availability, view issued books (`My Books`), return dates, fines, update profile |

---

## 4. Project Structure

```text
d:\lib\
├── server.py                               # Static web server for public/ (port 8000)
├── database/
│   └── mysql_schema.sql                    # Optional MySQL reference schema
├── supabase/
│   └── functions/
│       ├── student-register/index.ts       # Student self-registration Edge Function
│       └── admin-users/index.ts            # Admin user management Edge Function
└── public/
    ├── index.html                          # All 10 pages + modals
    ├── css/style.css                       # Responsive UI styling
    └── js/
        ├── supabase-config.js              # Supabase URL & publishable key
        └── app.js                          # Supabase Auth, Data API, RPCs & UI logic
```
