const sb = window.supabase.createClient(
  window.SUPABASE_CONFIG.url,
  window.SUPABASE_CONFIG.publishableKey
);

const FINE_PER_DAY = 5;

const state = {
  user: null,
  currentPage: "home",
  booksView: "grid",
  categories: [],
  books: [],
  issues: [],
  users: [],
  latestReport: null,
};

const PAGE_META = {
  home: ["Home", "Digital Library Portal for Students, Librarians & Admins"],
  login: ["Login", "Sign in as Admin, Librarian, or Student"],
  register: ["Register", "Create a new Student library account"],
  dashboard: ["Dashboard", "Library overview, analytics, user accounts & live activity"],
  books: ["Books Catalog", "Search books by title, author, category, or ISBN"],
  "add-book": ["Add Book", "Add new books and organize library categories"],
  "issue-book": ["Issue Book", "Assign available books to students with 7-day loan tracking"],
  "return-book": ["Return Book", "Record returns and calculate ₹5/day late fines"],
  "my-books": ["My Books & Profile", "View borrowed books, due dates, fines & update profile"],
  contact: ["Contact Library", "Hours, campus location, borrowing rules & inquiries"],
};

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(message, type = "success") {
  const container = document.getElementById("toastContainer");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function computeLateDays(dueDateStr, compareDateStr) {
  const due = new Date(`${dueDateStr}T00:00:00`).getTime();
  const cmp = new Date(`${compareDateStr}T00:00:00`).getTime();
  return Math.max(0, Math.round((cmp - due) / 86400000));
}

function decorateIssue(row) {
  const today = todayISO();
  const finePerDay = Number(row.fine_per_day ?? FINE_PER_DAY);
  let lateDays = 0;
  let fineAmount = Number(row.fine_amount ?? 0);

  if (row.status === "issued") {
    lateDays = computeLateDays(row.due_date, today);
    fineAmount = lateDays * finePerDay;
  } else if (row.return_date) {
    lateDays = computeLateDays(row.due_date, row.return_date);
  }

  return {
    id: row.id,
    book_id: row.book_id,
    book_title: row.books?.title || "Unknown Book",
    book_author: row.books?.author || "",
    student_id: row.student_id,
    student_name: row.student?.full_name || state.user?.full_name || "Student",
    student_email: row.student?.email || state.user?.email || "",
    roll_no: row.student?.roll_no || state.user?.roll_no || "",
    issue_date: row.issue_date,
    due_date: row.due_date,
    return_date: row.return_date,
    fine_per_day: finePerDay,
    fine_amount: fineAmount,
    fine_paid: Boolean(row.fine_paid),
    late_days: lateDays,
    is_overdue: row.status === "issued" && lateDays > 0,
    status: row.status,
    notes: row.notes || "",
  };
}

async function logActivity(action, details) {
  if (!state.user) return;
  await sb.from("activity_logs").insert({
    user_id: state.user.id,
    user_name: state.user.full_name,
    action,
    details,
  });
}

async function callEdgeFunction(slug, payload, withAuth = true) {
  const headers = {
    "Content-Type": "application/json",
    apikey: window.SUPABASE_CONFIG.publishableKey,
  };
  if (withAuth) {
    const { data: { session } } = await sb.auth.getSession();
    if (!session?.access_token) {
      throw new Error("Session expired. Please sign in again.");
    }
    headers.Authorization = `Bearer ${session.access_token}`;
  }
  const res = await fetch(`${window.SUPABASE_CONFIG.url}/functions/v1/${slug}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.msg || `Request failed (${res.status})`);
  }
  return data;
}

function isStaff() {
  return state.user && (state.user.role === "admin" || state.user.role === "librarian");
}

function isAdmin() {
  return state.user && state.user.role === "admin";
}

function updateAuthUI() {
  const loggedIn = Boolean(state.user);
  const staff = isStaff();

  document.querySelectorAll(".staff-only, .staff-only-label").forEach((el) => {
    el.classList.toggle("hidden", !staff);
  });
  document.querySelectorAll(".guest-only, .guest-only-label").forEach((el) => {
    el.classList.toggle("hidden", loggedIn);
  });

  document.getElementById("sidebarUserCard").classList.toggle("hidden", !loggedIn);
  document.getElementById("logoutBtn").classList.toggle("hidden", !loggedIn);
  document.getElementById("topbarAuthActions").classList.toggle("hidden", loggedIn);
  document.getElementById("topbarUserBadge").classList.toggle("hidden", !loggedIn);

  const heroAuthBtn = document.getElementById("heroAuthBtn");
  if (heroAuthBtn) {
    heroAuthBtn.textContent = loggedIn ? "Open Dashboard" : "Portal Login";
    heroAuthBtn.onclick = () => navigateTo(loggedIn ? "dashboard" : "login");
  }

  if (loggedIn) {
    document.getElementById("userAvatar").textContent = state.user.full_name.charAt(0).toUpperCase();
    document.getElementById("sidebarUserName").textContent = state.user.full_name;
    document.getElementById("sidebarUserRole").textContent = state.user.role;
    document.getElementById("topbarUserText").textContent = `${state.user.full_name} (${state.user.role})`;
  }
}

function toggleSidebar(open) {
  document.getElementById("sidebar").classList.toggle("open", open);
  document.getElementById("sidebarBackdrop").classList.toggle("hidden", !open);
}

function navigateTo(page) {
  if (!PAGE_META[page]) page = "home";

  const authPages = ["dashboard", "my-books"];
  const staffPages = ["add-book", "issue-book", "return-book"];

  if (authPages.includes(page) && !state.user) {
    showToast("Please log in first to access this page.", "error");
    page = "login";
  }
  if (staffPages.includes(page) && !isStaff()) {
    showToast("Librarian or Admin access required.", "error");
    page = state.user ? "dashboard" : "login";
  }

  state.currentPage = page;
  if (window.location.hash !== `#${page}`) {
    history.replaceState(null, "", `#${page}`);
  }

  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  document.getElementById(`page-${page}`).classList.add("active");

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.page === page);
  });

  const [title, sub] = PAGE_META[page];
  document.getElementById("topbarTitle").textContent = title;
  document.getElementById("topbarSubtitle").textContent = sub;

  toggleSidebar(false);
  loadPageData(page);
}

async function loadPageData(page) {
  try {
    if (page === "home") await loadHomePage();
    if (page === "dashboard") await loadDashboardPage();
    if (page === "books") await loadBooksPage();
    if (page === "add-book") await loadAddBookPage();
    if (page === "issue-book") await loadIssueBookPage();
    if (page === "return-book") await loadReturnBookPage();
    if (page === "my-books") await loadMyBooksPage();
  } catch (err) {
    showToast(err.message || "Error loading data", "error");
  }
}

// ---------------- HOME ----------------
async function loadHomePage() {
  const [{ data: books, error: bErr }, { count: catCount, error: cErr }] = await Promise.all([
    sb.from("books").select("*, categories(name)").order("id", { ascending: true }),
    sb.from("categories").select("id", { count: "exact", head: true }),
  ]);
  if (bErr) throw bErr;
  if (cErr) throw cErr;

  const totalTitles = books.length;
  const totalCopies = books.reduce((s, b) => s + b.total_copies, 0);
  const availableCopies = books.reduce((s, b) => s + b.available_copies, 0);
  const issuedCopies = totalCopies - availableCopies;

  document.getElementById("homeStatTitles").textContent = totalTitles;
  document.getElementById("homeStatAvailable").textContent = `${availableCopies} / ${totalCopies}`;
  document.getElementById("homeStatIssued").textContent = issuedCopies;
  document.getElementById("homeStatStudents").textContent = catCount ?? 0;

  document.getElementById("homeFeaturedBooksBody").innerHTML = books
    .slice(0, 4)
    .map(
      (b) => `
      <tr>
        <td><strong>${escapeHtml(b.title)}</strong></td>
        <td>${escapeHtml(b.author)}</td>
        <td><span class="badge badge-neutral">${escapeHtml(b.categories?.name || "")}</span></td>
        <td>${escapeHtml(b.shelf_location || "—")}</td>
        <td>
          <span class="badge ${b.available_copies > 0 ? "badge-success" : "badge-danger"}">
            ${b.available_copies} Available
          </span>
        </td>
      </tr>`
    )
    .join("");
}

// ---------------- AUTH ----------------
async function loadCurrentProfile(userId) {
  const { data, error } = await sb.from("profiles").select("*").eq("id", userId).single();
  if (error) throw error;
  return data;
}

function fillDemoLogin(email, password) {
  document.getElementById("loginEmail").value = email;
  document.getElementById("loginPassword").value = password;
  document.getElementById("loginForm").requestSubmit();
}

async function handleLogout() {
  try {
    if (state.user) {
      await logActivity("LOGOUT", `${state.user.role} signed out.`);
    }
    await sb.auth.signOut();
  } catch (_) {}
  state.user = null;
  updateAuthUI();
  showToast("Signed out successfully.");
  navigateTo("home");
}

// ---------------- DASHBOARD ----------------
function switchDashboardTab(tabName) {
  document.querySelectorAll("#dashboardTabs .tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.querySelectorAll(".dash-tab").forEach((t) => {
    t.classList.toggle("active", t.id === `dashTab-${tabName}`);
  });
  if (tabName === "users") loadUsersTable();
  if (tabName === "reports") loadReportsTab();
  if (tabName === "inquiries") loadInquiriesTab();
}

async function fetchStaffReportData() {
  const [booksRes, catsRes, issuesRes, profilesRes] = await Promise.all([
    sb.from("books").select("*"),
    sb.from("categories").select("*").order("name"),
    sb.from("issues").select("*, books(title, author)"),
    sb.from("profiles").select("id, role"),
  ]);
  if (booksRes.error) throw booksRes.error;
  if (catsRes.error) throw catsRes.error;
  if (issuesRes.error) throw issuesRes.error;
  if (profilesRes.error) throw profilesRes.error;

  const books = booksRes.data;
  const cats = catsRes.data;
  const issues = issuesRes.data;
  const profiles = profilesRes.data;
  const today = todayISO();

  const totalTitles = books.length;
  const totalCopies = books.reduce((s, b) => s + b.total_copies, 0);
  const availableCopies = books.reduce((s, b) => s + b.available_copies, 0);
  const issuedCopies = totalCopies - availableCopies;

  const activeIssues = issues.filter((i) => i.status === "issued");
  const returnedIssues = issues.filter((i) => i.status === "returned");

  let overdueCount = 0;
  let pendingAccrued = 0;
  for (const i of activeIssues) {
    const ld = computeLateDays(i.due_date, today);
    if (ld > 0) {
      overdueCount += 1;
      pendingAccrued += ld * Number(i.fine_per_day ?? FINE_PER_DAY);
    }
  }

  const collectedFines = returnedIssues
    .filter((i) => i.fine_paid)
    .reduce((s, i) => s + Number(i.fine_amount ?? 0), 0);
  const unpaidReturnedFines = returnedIssues
    .filter((i) => !i.fine_paid)
    .reduce((s, i) => s + Number(i.fine_amount ?? 0), 0);

  const byCategory = cats.map((c) => {
    const cb = books.filter((b) => b.category_id === c.id);
    return {
      category: c.name,
      titles: cb.length,
      total_copies: cb.reduce((s, b) => s + b.total_copies, 0),
      available_copies: cb.reduce((s, b) => s + b.available_copies, 0),
    };
  });

  const borrowCounts = new Map();
  for (const i of issues) {
    borrowCounts.set(i.book_id, (borrowCounts.get(i.book_id) || 0) + 1);
  }
  const topBooks = books
    .map((b) => ({
      title: b.title,
      author: b.author,
      borrow_count: borrowCounts.get(b.id) || 0,
    }))
    .sort((a, b) => b.borrow_count - a.borrow_count)
    .slice(0, 5);

  return {
    summary: {
      total_titles: totalTitles,
      total_copies: totalCopies,
      available_copies: availableCopies,
      issued_copies: issuedCopies,
      active_issues: activeIssues.length,
      returned_issues: returnedIssues.length,
      overdue_count: overdueCount,
      total_students: profiles.filter((p) => p.role === "student").length,
      total_librarians: profiles.filter((p) => p.role === "librarian").length,
      collected_fines: Number(collectedFines.toFixed(2)),
      unpaid_fines: Number((unpaidReturnedFines + pendingAccrued).toFixed(2)),
    },
    by_category: byCategory,
    top_books: topBooks,
  };
}

async function loadDashboardPage() {
  const staff = isStaff();
  document.getElementById("dashboardStaffView").classList.toggle("hidden", !staff);
  document.getElementById("dashboardStudentView").classList.toggle("hidden", staff);

  if (staff) {
    document.getElementById("addStaffBtn").classList.toggle("hidden", !isAdmin());
    document.getElementById("userRoleFilter").classList.toggle("hidden", !isAdmin());

    const [reportData, activityRes] = await Promise.all([
      fetchStaffReportData(),
      sb.from("activity_logs").select("*").order("id", { ascending: false }).limit(40),
    ]);
    if (activityRes.error) throw activityRes.error;
    state.latestReport = reportData;
    const s = reportData.summary;

    document.getElementById("staffKpiGrid").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Total Catalog Copies</div>
        <div class="kpi-value">${s.total_copies}</div>
        <div class="kpi-sub">${s.total_titles} distinct titles &bull; ${s.available_copies} available</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Active Issued Books</div>
        <div class="kpi-value">${s.active_issues}</div>
        <div class="kpi-sub">${s.returned_issues} total returns recorded</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Overdue Loans</div>
        <div class="kpi-value" style="color:${s.overdue_count > 0 ? "var(--danger)" : "var(--primary)"}">${s.overdue_count}</div>
        <div class="kpi-sub">Accruing ₹5/day late fine</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Fines Collected / Pending</div>
        <div class="kpi-value">₹${s.collected_fines}</div>
        <div class="kpi-sub">₹${s.unpaid_fines} pending / accruing</div>
      </div>
    `;

    const maxCopies = Math.max(1, ...reportData.by_category.map((c) => c.total_copies));
    document.getElementById("categoryBarsWrap").innerHTML = reportData.by_category
      .map(
        (c) => `
        <div>
          <div class="bar-item-top">
            <span>${escapeHtml(c.category)} (${c.titles} titles)</span>
            <span>${c.available_copies} / ${c.total_copies} avail</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${Math.round((c.total_copies / maxCopies) * 100)}%"></div>
          </div>
        </div>`
      )
      .join("");

    document.getElementById("activityFeedList").innerHTML =
      activityRes.data
        .map(
          (l) => `
          <div class="activity-item">
            <strong>${escapeHtml(l.action)}</strong> — ${escapeHtml(l.details)}
            <div class="activity-meta">
              <span>By ${escapeHtml(l.user_name)}</span>
              <span>${escapeHtml(new Date(l.created_at).toLocaleString())}</span>
            </div>
          </div>`
        )
        .join("") || `<p class="muted-text">No activity logged yet.</p>`;

    const activeTab = document.querySelector("#dashboardTabs .tab-btn.active")?.dataset.tab;
    if (activeTab === "users") await loadUsersTable();
    if (activeTab === "reports") await loadReportsTab();
    if (activeTab === "inquiries") await loadInquiriesTab();
  } else {
    const [issuesRes, booksRes] = await Promise.all([
      sb.from("issues").select("*, books(title, author)").eq("student_id", state.user.id).order("id", { ascending: false }),
      sb.from("books").select("*, categories(name)").gt("available_copies", 0).order("id", { ascending: true }),
    ]);
    if (issuesRes.error) throw issuesRes.error;
    if (booksRes.error) throw booksRes.error;

    const myIssues = issuesRes.data.map(decorateIssue);
    const active = myIssues.filter((i) => i.status === "issued");
    const overdue = active.filter((i) => i.is_overdue);
    const totalFines = myIssues.reduce((acc, i) => acc + (i.fine_paid ? 0 : i.fine_amount), 0);

    document.getElementById("studentKpiGrid").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Currently Borrowed</div>
        <div class="kpi-value">${active.length}</div>
        <div class="kpi-sub">Active issued books</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Overdue Books</div>
        <div class="kpi-value" style="color:${overdue.length ? "var(--danger)" : "var(--primary)"}">${overdue.length}</div>
        <div class="kpi-sub">Return on time to avoid ₹5/day</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pending Fines</div>
        <div class="kpi-value">₹${totalFines}</div>
        <div class="kpi-sub">₹5/day late return rate</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Books Ready to Borrow</div>
        <div class="kpi-value">${booksRes.data.length}</div>
        <div class="kpi-sub">Titles currently in stock</div>
      </div>
    `;

    document.getElementById("studentCurrentBooksSummary").innerHTML =
      active.length === 0
        ? `<p class="muted-text">You have no books currently issued. Visit the catalog to explore available titles.</p>`
        : `<div class="activity-list">${active
            .map(
              (i) => `
            <div class="activity-item">
              <strong>${escapeHtml(i.book_title)}</strong> by ${escapeHtml(i.book_author)}
              <div class="activity-meta">
                <span>Due: <strong>${escapeHtml(i.due_date)}</strong></span>
                <span class="badge ${i.is_overdue ? "badge-danger" : "badge-success"}">
                  ${i.is_overdue ? `Overdue ${i.late_days}d (₹${i.fine_amount})` : "On Time"}
                </span>
              </div>
            </div>`
            )
            .join("")}</div>`;

    document.getElementById("studentQuickCatalog").innerHTML = booksRes.data
      .slice(0, 4)
      .map(
        (b) => `
        <div class="activity-item" style="margin-bottom:.6rem;">
          <strong>${escapeHtml(b.title)}</strong> — ${escapeHtml(b.author)}
          <div class="activity-meta">
            <span>${escapeHtml(b.categories?.name || "")}</span>
            <span class="badge badge-success">${b.available_copies} avail</span>
          </div>
        </div>`
      )
      .join("");
  }
}

async function loadUsersTable() {
  const role = isAdmin() ? document.getElementById("userRoleFilter").value : "student";
  let query = sb.from("profiles").select("*").order("role", { ascending: true }).order("full_name", { ascending: true });
  if (role) query = query.eq("role", role);

  const [usersRes, activeIssuesRes] = await Promise.all([
    query,
    sb.from("issues").select("student_id").eq("status", "issued"),
  ]);
  if (usersRes.error) throw usersRes.error;
  if (activeIssuesRes.error) throw activeIssuesRes.error;

  const borrowCountMap = new Map();
  for (const row of activeIssuesRes.data) {
    borrowCountMap.set(row.student_id, (borrowCountMap.get(row.student_id) || 0) + 1);
  }

  state.users = usersRes.data;
  document.getElementById("usersTableBody").innerHTML = usersRes.data
    .map((u) => {
      const canModify = isAdmin() && u.id !== state.user.id;
      const activeBorrows = borrowCountMap.get(u.id) || 0;
      return `
      <tr>
        <td><strong>${escapeHtml(u.full_name)}</strong><br><small class="muted-text">${escapeHtml(u.email)}</small></td>
        <td><span class="role-badge role-${escapeHtml(u.role)}">${escapeHtml(u.role)}</span></td>
        <td>${escapeHtml(u.roll_no || "—")}</td>
        <td>${escapeHtml(u.department || "—")}</td>
        <td>${activeBorrows}</td>
        <td><span class="badge ${u.status === "active" ? "badge-success" : "badge-danger"}">${escapeHtml(u.status)}</span></td>
        <td>
          ${
            canModify
              ? `<div class="inline-controls">
                  <button class="btn btn-outline btn-sm" onclick="toggleUserStatus('${u.id}', '${u.status === "active" ? "inactive" : "active"}')">
                    ${u.status === "active" ? "Suspend" : "Activate"}
                  </button>
                  <button class="btn btn-danger btn-sm" onclick="deleteUser('${u.id}', '${escapeHtml(u.full_name)}')">Delete</button>
                </div>`
              : `<span class="muted-text">${u.id === state.user.id ? "Current User" : "View Only"}</span>`
          }
        </td>
      </tr>`;
    })
    .join("");
}

async function toggleUserStatus(userId, newStatus) {
  try {
    await callEdgeFunction("admin-users", {
      action: "update_status",
      user_id: userId,
      status: newStatus,
    });
    showToast(`Account updated to ${newStatus}.`);
    loadUsersTable();
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function deleteUser(userId, name) {
  if (!confirm(`Delete account for ${name}?`)) return;
  try {
    await callEdgeFunction("admin-users", {
      action: "delete_user",
      user_id: userId,
    });
    showToast("User account removed.");
    loadUsersTable();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function openUserModal() {
  document.getElementById("userModalForm").reset();
  document.getElementById("modalUserId").value = "";
  document.getElementById("userModal").classList.remove("hidden");
}

async function loadReportsTab() {
  const data = await fetchStaffReportData();
  state.latestReport = data;
  const s = data.summary;

  document.getElementById("reportSummaryGrid").innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Registered Students</div><div class="kpi-value">${s.total_students}</div></div>
    <div class="kpi-card"><div class="kpi-label">Librarians</div><div class="kpi-value">${s.total_librarians}</div></div>
    <div class="kpi-card"><div class="kpi-label">Issued Copies Out</div><div class="kpi-value">${s.issued_copies}</div></div>
    <div class="kpi-card"><div class="kpi-label">Total Unpaid/Accruing Fines</div><div class="kpi-value">₹${s.unpaid_fines}</div></div>
  `;

  document.getElementById("topBooksTableBody").innerHTML = data.top_books
    .map((b) => `<tr><td><strong>${escapeHtml(b.title)}</strong></td><td>${escapeHtml(b.author)}</td><td>${b.borrow_count}</td></tr>`)
    .join("");

  document.getElementById("categoryReportTableBody").innerHTML = data.by_category
    .map(
      (c) => `
      <tr>
        <td><strong>${escapeHtml(c.category)}</strong></td>
        <td>${c.titles}</td>
        <td>${c.total_copies}</td>
        <td>${c.available_copies}</td>
      </tr>`
    )
    .join("");
}

function exportReportCSV() {
  if (!state.latestReport) return;
  const { summary, by_category } = state.latestReport;
  const rows = [
    ["Metric", "Value"],
    ["Total Book Titles", summary.total_titles],
    ["Total Copies", summary.total_copies],
    ["Available Copies", summary.available_copies],
    ["Active Issues", summary.active_issues],
    ["Overdue Issues", summary.overdue_count],
    ["Returned Issues", summary.returned_issues],
    ["Registered Students", summary.total_students],
    ["Collected Fines (INR)", summary.collected_fines],
    ["Unpaid/Accruing Fines (INR)", summary.unpaid_fines],
    [],
    ["Category", "Titles", "Total Copies", "Available Copies"],
    ...by_category.map((c) => [c.category, c.titles, c.total_copies, c.available_copies]),
  ];
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `library-report-${todayISO()}.csv`;
  a.click();
  showToast("CSV report exported.");
}

async function loadInquiriesTab() {
  const { data, error } = await sb
    .from("contact_messages")
    .select("*")
    .order("id", { ascending: false })
    .limit(30);
  if (error) throw error;

  const wrap = document.getElementById("inquiriesList");
  wrap.innerHTML =
    data.length === 0
      ? `<p class="muted-text">No contact inquiries submitted yet.</p>`
      : data
          .map(
            (m) => `
        <div class="inquiry-card">
          <div class="inline-controls" style="justify-content:space-between;">
            <strong>${escapeHtml(m.subject)}</strong>
            <small class="muted-text">${escapeHtml(new Date(m.created_at).toLocaleString())}</small>
          </div>
          <p style="margin:.4rem 0; font-size:.9rem;">${escapeHtml(m.message)}</p>
          <small class="muted-text">From: ${escapeHtml(m.name)} (${escapeHtml(m.email)})</small>
        </div>`
          )
          .join("");
}

// ---------------- BOOKS ----------------
async function refreshCategories() {
  const [catsRes, booksRes] = await Promise.all([
    sb.from("categories").select("*").order("name", { ascending: true }),
    sb.from("books").select("category_id"),
  ]);
  if (catsRes.error) throw catsRes.error;
  if (booksRes.error) throw booksRes.error;

  const counts = new Map();
  for (const b of booksRes.data) {
    counts.set(b.category_id, (counts.get(b.category_id) || 0) + 1);
  }

  state.categories = catsRes.data.map((c) => ({
    ...c,
    book_count: counts.get(c.id) || 0,
  }));

  const opts = state.categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
  const booksFilter = document.getElementById("booksCategoryFilter");
  const prevFilter = booksFilter.value;
  booksFilter.innerHTML = `<option value="">All Categories</option>${opts}`;
  booksFilter.value = prevFilter;

  document.getElementById("bookCategory").innerHTML = opts;
  document.getElementById("editBookCategory").innerHTML = opts;

  const chipList = document.getElementById("addBookCategoryList");
  if (chipList) {
    chipList.innerHTML = state.categories
      .map((c) => `<span class="chip">${escapeHtml(c.name)} (${c.book_count})</span>`)
      .join("");
  }

  const modalList = document.getElementById("modalCategoriesList");
  if (modalList) {
    modalList.innerHTML = state.categories
      .map(
        (c) => `
        <div class="category-row">
          <div><strong>${escapeHtml(c.name)}</strong> <small class="muted-text">(${c.book_count} books)</small></div>
          <button class="btn btn-danger btn-sm" onclick="deleteCategory(${c.id}, '${escapeHtml(c.name)}')" ${c.book_count > 0 ? "disabled" : ""}>Delete</button>
        </div>`
      )
      .join("");
  }
}

function setBooksView(view) {
  state.booksView = view;
  document.getElementById("viewGridBtn").classList.toggle("active", view === "grid");
  document.getElementById("viewTableBtn").classList.toggle("active", view === "table");
  document.getElementById("booksGridContainer").classList.toggle("hidden", view !== "grid");
  document.getElementById("booksTableContainer").classList.toggle("hidden", view !== "table");
}

async function loadBooksPage() {
  await refreshCategories();
  const q = document.getElementById("booksSearchInput").value.trim().toLowerCase();
  const cat = document.getElementById("booksCategoryFilter").value;
  const avail = document.getElementById("booksAvailableOnly").checked;

  let query = sb.from("books").select("*, categories(name)").order("id", { ascending: true });
  if (cat) query = query.eq("category_id", Number(cat));
  if (avail) query = query.gt("available_copies", 0);

  const { data, error } = await query;
  if (error) throw error;

  const filtered = data
    .map((b) => ({ ...b, category_name: b.categories?.name || "" }))
    .filter((b) => {
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.category_name.toLowerCase().includes(q) ||
        (b.isbn || "").toLowerCase().includes(q)
      );
    });

  state.books = filtered;
  const staff = isStaff();

  const grid = document.getElementById("booksGridContainer");
  grid.innerHTML =
    filtered.length === 0
      ? `<div class="card"><p class="muted-text">No books matched your search criteria.</p></div>`
      : filtered
          .map(
            (b) => `
        <article class="book-card">
          <div>
            <div class="book-cover-strip">
              <span class="badge badge-neutral">${escapeHtml(b.category_name)}</span>
              <span class="badge ${b.available_copies > 0 ? "badge-success" : "badge-danger"}">
                ${b.available_copies > 0 ? `${b.available_copies} / ${b.total_copies} Avail` : "Out of Stock"}
              </span>
            </div>
            <h4 class="book-title" style="margin-top:.65rem;">${escapeHtml(b.title)}</h4>
            <p class="book-author">by ${escapeHtml(b.author)}</p>
            <p class="book-desc" style="margin-top:.45rem;">${escapeHtml(b.description || "Academic reference textbook.")}</p>
          </div>
          <div>
            <div class="book-meta-row">
              <span>Shelf: ${escapeHtml(b.shelf_location || "N/A")}</span>
              <span>ISBN: ${escapeHtml(b.isbn || "N/A")}</span>
            </div>
            ${
              staff
                ? `<div class="book-actions" style="margin-top:.75rem;">
                    ${b.available_copies > 0 ? `<button class="btn btn-primary btn-sm" onclick="quickIssueBook(${b.id})">Issue</button>` : ""}
                    <button class="btn btn-outline btn-sm" onclick="openEditBookModal(${b.id})">Edit</button>
                    <button class="btn btn-danger btn-sm" onclick="deleteBook(${b.id}, '${escapeHtml(b.title)}')">Delete</button>
                  </div>`
                : ""
            }
          </div>
        </article>`
          )
          .join("");

  document.getElementById("booksTableBody").innerHTML = filtered
    .map(
      (b) => `
      <tr>
        <td><strong>${escapeHtml(b.title)}</strong><br><small class="muted-text">${escapeHtml(b.isbn || "")}</small></td>
        <td>${escapeHtml(b.author)}</td>
        <td><span class="badge badge-neutral">${escapeHtml(b.category_name)}</span></td>
        <td>${escapeHtml(b.shelf_location || "—")}</td>
        <td><strong>${b.available_copies}</strong> / ${b.total_copies}</td>
        <td><span class="badge ${b.available_copies > 0 ? "badge-success" : "badge-danger"}">${b.available_copies > 0 ? "Available" : "Issued Out"}</span></td>
        <td>
          ${
            staff
              ? `<div class="inline-controls">
                  ${b.available_copies > 0 ? `<button class="btn btn-primary btn-sm" onclick="quickIssueBook(${b.id})">Issue</button>` : ""}
                  <button class="btn btn-outline btn-sm" onclick="openEditBookModal(${b.id})">Edit</button>
                  <button class="btn btn-danger btn-sm" onclick="deleteBook(${b.id}, '${escapeHtml(b.title)}')">Delete</button>
                </div>`
              : `<span class="muted-text">${b.available_copies > 0 ? "Ready to borrow" : "Waitlist"}</span>`
          }
        </td>
      </tr>`
    )
    .join("");
}

function quickIssueBook(bookId) {
  navigateTo("issue-book");
  setTimeout(() => {
    const sel = document.getElementById("issueBookSelect");
    if (sel) sel.value = String(bookId);
  }, 200);
}

function openEditBookModal(bookId) {
  const b = state.books.find((x) => x.id === bookId);
  if (!b) return;
  document.getElementById("editBookId").value = b.id;
  document.getElementById("editBookTitle").value = b.title;
  document.getElementById("editBookAuthor").value = b.author;
  document.getElementById("editBookCategory").value = b.category_id;
  document.getElementById("editBookIsbn").value = b.isbn || "";
  document.getElementById("editBookShelf").value = b.shelf_location || "";
  document.getElementById("editBookCopies").value = b.total_copies;
  document.getElementById("editBookDesc").value = b.description || "";
  document.getElementById("editBookModal").classList.remove("hidden");
}

async function deleteBook(bookId, title) {
  if (!confirm(`Delete "${title}" from catalog?`)) return;
  try {
    const { count, error: cntErr } = await sb
      .from("issues")
      .select("id", { count: "exact", head: true })
      .eq("book_id", bookId)
      .eq("status", "issued");
    if (cntErr) throw cntErr;
    if ((count ?? 0) > 0) {
      throw new Error("Cannot delete a book that currently has issued copies.");
    }

    const { error } = await sb.from("books").delete().eq("id", bookId);
    if (error) throw error;

    await logActivity("DELETE_BOOK", `Deleted book "${title}".`);
    showToast(`Deleted "${title}".`);
    loadBooksPage();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function openCategoryModal() {
  refreshCategories();
  document.getElementById("categoryModal").classList.remove("hidden");
}

async function deleteCategory(catId, name) {
  try {
    const { error } = await sb.from("categories").delete().eq("id", catId);
    if (error) throw error;
    await logActivity("DELETE_CATEGORY", `Deleted category "${name}".`);
    showToast(`Category "${name}" deleted.`);
    await refreshCategories();
    if (state.currentPage === "books") loadBooksPage();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

// ---------------- ADD BOOK ----------------
async function loadAddBookPage() {
  await refreshCategories();
}

// ---------------- ISSUE & RETURN ----------------
function setIssueDuration(days) {
  const issueInput = document.getElementById("issueDateInput");
  const dueInput = document.getElementById("issueDueDateInput");
  const base = issueInput.value ? new Date(`${issueInput.value}T00:00:00`) : new Date();
  const due = new Date(base);
  due.setDate(due.getDate() + days);
  const y = due.getFullYear();
  const m = String(due.getMonth() + 1).padStart(2, "0");
  const d = String(due.getDate()).padStart(2, "0");
  dueInput.value = `${y}-${m}-${d}`;
}

async function loadIssueBookPage() {
  const [booksRes, studentsRes, issuesRes] = await Promise.all([
    sb.from("books").select("*").gt("available_copies", 0).order("id", { ascending: true }),
    sb.from("profiles").select("*").eq("role", "student").eq("status", "active").order("full_name", { ascending: true }),
    sb
      .from("issues")
      .select("*, books(title, author), student:profiles!issues_student_id_fkey(full_name, email, roll_no)")
      .eq("status", "issued")
      .order("id", { ascending: false }),
  ]);
  if (booksRes.error) throw booksRes.error;
  if (studentsRes.error) throw studentsRes.error;
  if (issuesRes.error) throw issuesRes.error;

  const activeIssues = issuesRes.data.map(decorateIssue);
  state.issues = activeIssues;

  document.getElementById("issueBookSelect").innerHTML =
    booksRes.data
      .map((b) => `<option value="${b.id}">${escapeHtml(b.title)} — ${escapeHtml(b.author)} (${b.available_copies} avail)</option>`)
      .join("") || `<option value="">No available books</option>`;

  document.getElementById("issueStudentSelect").innerHTML =
    studentsRes.data
      .map((s) => `<option value="${s.id}">${escapeHtml(s.full_name)} (${escapeHtml(s.roll_no || s.email)})</option>`)
      .join("") || `<option value="">No active students</option>`;

  document.getElementById("issueDateInput").value = todayISO();
  setIssueDuration(7);

  document.getElementById("activeIssuedTableBody").innerHTML =
    activeIssues.length === 0
      ? `<tr><td colspan="5" class="muted-text">No books currently issued.</td></tr>`
      : activeIssues
          .map(
            (i) => `
        <tr>
          <td><strong>${escapeHtml(i.book_title)}</strong></td>
          <td>${escapeHtml(i.student_name)}<br><small class="muted-text">${escapeHtml(i.roll_no || i.student_email)}</small></td>
          <td>${escapeHtml(i.issue_date)}</td>
          <td>${escapeHtml(i.due_date)}</td>
          <td>
            <span class="badge ${i.is_overdue ? "badge-danger" : "badge-warn"}">
              ${i.is_overdue ? `Overdue ${i.late_days}d (₹${i.fine_amount})` : "Issued"}
            </span>
          </td>
        </tr>`
          )
          .join("");
}

async function loadReturnBookPage() {
  const { data, error } = await sb
    .from("issues")
    .select("*, books(title, author), student:profiles!issues_student_id_fkey(full_name, email, roll_no)")
    .order("id", { ascending: false });
  if (error) throw error;

  state.issues = data.map(decorateIssue);
  const active = state.issues.filter((i) => i.status === "issued");
  const returned = state.issues.filter((i) => i.status === "returned");

  document.getElementById("returnIssueSelect").innerHTML =
    active.length === 0
      ? `<option value="">No pending books to return</option>`
      : active
          .map((i) => `<option value="${i.id}">#${i.id} — ${escapeHtml(i.book_title)} (${escapeHtml(i.student_name)})</option>`)
          .join("");

  document.getElementById("returnDateInput").value = todayISO();
  updateReturnFinePreview();

  document.getElementById("pendingReturnsTableBody").innerHTML =
    active.length === 0
      ? `<tr><td colspan="5" class="muted-text">All issued books have been returned.</td></tr>`
      : active
          .map(
            (i) => `
        <tr>
          <td><strong>${escapeHtml(i.book_title)}</strong></td>
          <td>${escapeHtml(i.student_name)}</td>
          <td>${escapeHtml(i.due_date)}</td>
          <td><span class="badge ${i.is_overdue ? "badge-danger" : "badge-success"}">₹${i.fine_amount}</span></td>
          <td><button class="btn btn-outline btn-sm" onclick="selectReturnIssue(${i.id})">Select</button></td>
        </tr>`
          )
          .join("");

  document.getElementById("returnedHistoryTableBody").innerHTML =
    returned.length === 0
      ? `<tr><td colspan="7" class="muted-text">No returned books yet.</td></tr>`
      : returned
          .map(
            (i) => `
        <tr>
          <td><strong>${escapeHtml(i.book_title)}</strong></td>
          <td>${escapeHtml(i.student_name)}</td>
          <td>${escapeHtml(i.issue_date)}</td>
          <td>${escapeHtml(i.due_date)}</td>
          <td>${escapeHtml(i.return_date)}</td>
          <td>₹${i.fine_amount}</td>
          <td>
            ${
              i.fine_amount === 0
                ? `<span class="badge badge-success">No Fine</span>`
                : i.fine_paid
                ? `<span class="badge badge-success">Paid</span>`
                : `<button class="btn btn-secondary btn-sm" onclick="markFinePaid(${i.id})">Mark Paid</button>`
            }
          </td>
        </tr>`
          )
          .join("");
}

function selectReturnIssue(issueId) {
  document.getElementById("returnIssueSelect").value = String(issueId);
  updateReturnFinePreview();
}

function updateReturnFinePreview() {
  const id = Number(document.getElementById("returnIssueSelect").value);
  const retDate = document.getElementById("returnDateInput").value;
  const issue = state.issues.find((x) => x.id === id);

  if (!issue || !retDate) {
    document.getElementById("prevDueDate").textContent = "—";
    document.getElementById("prevLateDays").textContent = "0 days";
    document.getElementById("prevFineAmount").textContent = "₹0";
    return;
  }
  const lateDays = computeLateDays(issue.due_date, retDate);
  const fine = lateDays * FINE_PER_DAY;

  document.getElementById("prevDueDate").textContent = issue.due_date;
  document.getElementById("prevLateDays").textContent = `${lateDays} days`;
  document.getElementById("prevFineAmount").textContent = `₹${fine}`;
}

async function markFinePaid(issueId) {
  try {
    const { error } = await sb.from("issues").update({ fine_paid: true }).eq("id", issueId);
    if (error) throw error;
    await logActivity("FINE_PAID", `Marked fine settled for issue #${issueId}.`);
    showToast("Fine marked as paid.");
    loadReturnBookPage();
  } catch (err) {
    showToast(err.message, "error");
  }
}

// ---------------- MY BOOKS & PROFILE ----------------
async function loadMyBooksPage() {
  const { data, error } = await sb
    .from("issues")
    .select("*, books(title, author)")
    .eq("student_id", state.user.id)
    .order("id", { ascending: false });
  if (error) throw error;

  const issues = data.map(decorateIssue);
  document.getElementById("myBooksTableBody").innerHTML =
    issues.length === 0
      ? `<tr><td colspan="7" class="muted-text">No borrowing history found for your account.</td></tr>`
      : issues
          .map(
            (i) => `
        <tr>
          <td><strong>${escapeHtml(i.book_title)}</strong></td>
          <td>${escapeHtml(i.book_author)}</td>
          <td>${escapeHtml(i.issue_date)}</td>
          <td>${escapeHtml(i.due_date)}</td>
          <td>${escapeHtml(i.return_date || "Not returned")}</td>
          <td>${i.fine_amount > 0 ? `<strong>₹${i.fine_amount}</strong> (${i.fine_paid ? "Paid" : "Due"})` : "₹0"}</td>
          <td>
            <span class="badge ${i.status === "returned" ? "badge-neutral" : i.is_overdue ? "badge-danger" : "badge-success"}">
              ${i.status === "returned" ? "Returned" : i.is_overdue ? `Overdue (${i.late_days}d)` : "Active"}
            </span>
          </td>
        </tr>`
          )
          .join("");

  if (state.user) {
    document.getElementById("profileRoleBadge").textContent = state.user.role;
    document.getElementById("profName").value = state.user.full_name;
    document.getElementById("profEmail").value = state.user.email;
    document.getElementById("profRoll").value = state.user.roll_no || "";
    document.getElementById("profDept").value = state.user.department || "";
    document.getElementById("profPhone").value = state.user.phone || "";
    document.getElementById("profPassword").value = "";
  }
}

// ---------------- FORM LISTENERS ----------------
function setupEventListeners() {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => navigateTo(btn.dataset.page));
  });

  document.getElementById("globalBookSearch").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      document.getElementById("booksSearchInput").value = e.target.value;
      navigateTo("books");
    }
  });

  document.getElementById("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const email = document.getElementById("loginEmail").value.trim();
      const password = document.getElementById("loginPassword").value;
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;

      const profile = await loadCurrentProfile(data.user.id);
      if (profile.status !== "active") {
        await sb.auth.signOut();
        throw new Error("Account is suspended. Contact library admin.");
      }

      state.user = profile;
      updateAuthUI();
      await logActivity("LOGIN", `${profile.role} signed in.`);
      showToast(`Welcome, ${profile.full_name}!`);
      navigateTo("dashboard");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("registerForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const full_name = document.getElementById("regName").value.trim();
      const email = document.getElementById("regEmail").value.trim().toLowerCase();
      const roll_no = document.getElementById("regRoll").value.trim();
      const department = document.getElementById("regDept").value.trim();
      const phone = document.getElementById("regPhone").value.trim();
      const password = document.getElementById("regPassword").value;

      await callEdgeFunction(
        "student-register",
        { full_name, email, roll_no, department, phone, password },
        false
      );

      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;

      state.user = await loadCurrentProfile(data.user.id);
      updateAuthUI();
      showToast("Student account registered!");
      navigateTo("dashboard");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("addBookForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const totalCopies = Number(document.getElementById("bookCopies").value);
      const title = document.getElementById("bookTitle").value.trim();
      const author = document.getElementById("bookAuthor").value.trim();
      const payload = {
        title,
        author,
        category_id: Number(document.getElementById("bookCategory").value),
        isbn: document.getElementById("bookIsbn").value.trim() || null,
        publisher: document.getElementById("bookPublisher").value.trim(),
        published_year: document.getElementById("bookYear").value
          ? Number(document.getElementById("bookYear").value)
          : null,
        shelf_location: document.getElementById("bookShelf").value.trim(),
        total_copies: totalCopies,
        available_copies: totalCopies,
        description: document.getElementById("bookDesc").value.trim(),
      };

      const { data, error } = await sb.from("books").insert(payload).select().single();
      if (error) throw error;

      await logActivity("ADD_BOOK", `Added "${data.title}" by ${data.author} (${totalCopies} copies).`);
      e.target.reset();
      document.getElementById("bookCopies").value = 3;
      showToast(`Added "${data.title}" to catalog.`);
      navigateTo("books");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("quickCategoryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const name = document.getElementById("quickCatName").value.trim();
      const description = document.getElementById("quickCatDesc").value.trim();
      const { error } = await sb.from("categories").insert({ name, description });
      if (error) throw error;
      await logActivity("ADD_CATEGORY", `Added category "${name}".`);
      e.target.reset();
      await refreshCategories();
      showToast("Category created.");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("modalCategoryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const name = document.getElementById("modalCatName").value.trim();
      const { error } = await sb.from("categories").insert({ name });
      if (error) throw error;
      await logActivity("ADD_CATEGORY", `Added category "${name}".`);
      e.target.reset();
      await refreshCategories();
      showToast("Category added.");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("editBookForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = Number(document.getElementById("editBookId").value);
    try {
      const existing = state.books.find((x) => x.id === id);
      const newTotal = Number(document.getElementById("editBookCopies").value);
      const issuedCount = existing ? existing.total_copies - existing.available_copies : 0;
      if (newTotal < issuedCount) {
        throw new Error(`Total copies cannot be less than currently issued copies (${issuedCount}).`);
      }

      const title = document.getElementById("editBookTitle").value.trim();
      const { error } = await sb
        .from("books")
        .update({
          title,
          author: document.getElementById("editBookAuthor").value.trim(),
          category_id: Number(document.getElementById("editBookCategory").value),
          isbn: document.getElementById("editBookIsbn").value.trim() || null,
          shelf_location: document.getElementById("editBookShelf").value.trim(),
          total_copies: newTotal,
          available_copies: newTotal - issuedCount,
          description: document.getElementById("editBookDesc").value.trim(),
        })
        .eq("id", id);
      if (error) throw error;

      await logActivity("UPDATE_BOOK", `Updated "${title}" (Total: ${newTotal}, Avail: ${newTotal - issuedCount}).`);
      closeModal("editBookModal");
      showToast("Book details updated.");
      loadBooksPage();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("issueBookForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const { error } = await sb.rpc("issue_book", {
        p_book_id: Number(document.getElementById("issueBookSelect").value),
        p_student_id: document.getElementById("issueStudentSelect").value,
        p_issue_date: document.getElementById("issueDateInput").value,
        p_due_date: document.getElementById("issueDueDateInput").value,
        p_notes: document.getElementById("issueNotes").value.trim(),
      });
      if (error) throw error;

      document.getElementById("issueNotes").value = "";
      showToast("Book issued successfully!");
      loadIssueBookPage();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("returnBookForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = Number(document.getElementById("returnIssueSelect").value);
    if (!id) {
      showToast("No issued book selected.", "error");
      return;
    }
    try {
      const { data, error } = await sb.rpc("return_book", {
        p_issue_id: id,
        p_return_date: document.getElementById("returnDateInput").value,
        p_fine_paid: document.getElementById("returnFinePaid").checked,
      });
      if (error) throw error;

      showToast(
        data.fine_amount > 0
          ? `Book returned (${data.late_days}d late, Fine ₹${data.fine_amount}).`
          : "Book returned on time!"
      );
      loadReturnBookPage();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("profileForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const { data, error } = await sb
        .from("profiles")
        .update({
          full_name: document.getElementById("profName").value.trim(),
          roll_no: document.getElementById("profRoll").value.trim(),
          department: document.getElementById("profDept").value.trim(),
          phone: document.getElementById("profPhone").value.trim(),
        })
        .eq("id", state.user.id)
        .select()
        .single();
      if (error) throw error;

      const newPassword = document.getElementById("profPassword").value;
      if (newPassword) {
        const { error: pwErr } = await sb.auth.updateUser({ password: newPassword });
        if (pwErr) throw pwErr;
      }

      state.user = data;
      updateAuthUI();
      await logActivity("UPDATE_PROFILE", "Updated profile information.");
      document.getElementById("profPassword").value = "";
      showToast("Profile updated.");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("userModalForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await callEdgeFunction("admin-users", {
        action: "create_user",
        full_name: document.getElementById("modalUserName").value.trim(),
        email: document.getElementById("modalUserEmail").value.trim().toLowerCase(),
        role: document.getElementById("modalUserRole").value,
        roll_no: document.getElementById("modalUserRoll").value.trim(),
        department: document.getElementById("modalUserDept").value.trim(),
        phone: document.getElementById("modalUserPhone").value.trim(),
        password: document.getElementById("modalUserPassword").value,
      });
      closeModal("userModal");
      showToast("User account created.");
      loadUsersTable();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("contactForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const { error } = await sb.from("contact_messages").insert({
        name: document.getElementById("contactName").value.trim(),
        email: document.getElementById("contactEmail").value.trim(),
        subject: document.getElementById("contactSubject").value.trim(),
        message: document.getElementById("contactMessage").value.trim(),
      });
      if (error) throw error;
      e.target.reset();
      showToast("Inquiry sent to the library desk.");
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

async function initApp() {
  setupEventListeners();
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (session?.user) {
      const profile = await loadCurrentProfile(session.user.id);
      if (profile.status === "active") {
        state.user = profile;
      } else {
        await sb.auth.signOut();
      }
    }
  } catch (_) {
    state.user = null;
  }
  updateAuthUI();
  const initialHash = window.location.hash.replace("#", "") || "home";
  navigateTo(initialHash);
}

window.addEventListener("DOMContentLoaded", initApp);
