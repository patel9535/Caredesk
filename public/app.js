const state = {
  token: localStorage.getItem("societyCareDeskToken") || "",
  ownerToken: localStorage.getItem("societyCareDeskOwnerToken") || "",
  ownerFlat: localStorage.getItem("societyCareDeskOwnerFlat") || "",
  roleView: localStorage.getItem("societyCareDeskRoleView") || "owner",
  ownerRegisterOpen: false,
  complaints: [],
  providers: []
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const pageParams = new URLSearchParams(window.location.search);

function toast(message) {
  const element = $("#toast");
  element.textContent = message;
  element.classList.add("show");
  setTimeout(() => element.classList.remove("show"), 2400);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function serialize(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function setFormMessage(element, message, type = "error") {
  element.textContent = message;
  element.classList.toggle("success-message", type === "success");
}

function updateSession() {
  const adminView = state.roleView === "admin";
  const ownerView = state.roleView === "owner";
  const ownerLoggedIn = Boolean(state.ownerToken);
  const adminLoggedIn = Boolean(state.token);
  $("#sessionLabel").textContent = adminView && adminLoggedIn
    ? "Admin unlocked"
    : ownerView && ownerLoggedIn
      ? `Owner ${state.ownerFlat}`
      : ownerView
        ? "Flat owner mode"
        : "Admin mode";
  $("#logoutButton").classList.toggle("hidden", adminView ? !adminLoggedIn : !ownerLoggedIn);
  $("#loginForm").classList.toggle("dimmed", Boolean(state.token));
  $("#ownerRegisterForm").classList.toggle("hidden", !ownerView || ownerLoggedIn || !state.ownerRegisterOpen);
  $("#ownerLoginForm").classList.toggle("hidden", !ownerView || ownerLoggedIn || state.ownerRegisterOpen);
  $("#ownerComplaintForm").classList.toggle("hidden", !ownerView || !ownerLoggedIn);
  $("#ownerComplaintFlat").value = state.ownerFlat;
  $("#ownerPage").classList.toggle("hidden", !ownerView);
  $("#adminPage").classList.toggle("hidden", !adminView || adminLoggedIn);
  $("#adminArea").classList.toggle("hidden", !adminView);
  $("#lockedMessage").classList.toggle("hidden", !adminView || Boolean(state.token));
  $("#adminContent").classList.toggle("hidden", !adminView || !state.token);
  $("#ownerModeButton").classList.toggle("active", ownerView);
  $("#adminModeButton").classList.toggle("active", adminView);
}

function consumeRedirectParams() {
  const adminToken = pageParams.get("admin_token");
  const appIdError = pageParams.get("appid_error");
  if (adminToken) {
    state.token = adminToken;
    state.roleView = "admin";
    localStorage.setItem("societyCareDeskToken", state.token);
    localStorage.setItem("societyCareDeskRoleView", "admin");
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("admin_token");
    cleanUrl.searchParams.delete("admin_view");
    window.history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search);
  }
  if (appIdError) {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("appid_error");
    window.history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search);
    state.roleView = "admin";
    localStorage.setItem("societyCareDeskRoleView", "admin");
    setFormMessage($("#loginMessage"), decodeURIComponent(appIdError));
  }
}

async function setRoleView(roleView) {
  state.roleView = roleView;
  if (roleView !== "owner") state.ownerRegisterOpen = false;
  localStorage.setItem("societyCareDeskRoleView", roleView);
  updateSession();
  if (roleView === "admin" && state.token) {
    await loadAll();
  }
}

function priorityClass(priority) {
  return `priority-${String(priority).toLowerCase()}`;
}

function renderStats(stats) {
  $("#totalComplaints").textContent = stats.totalComplaints;
  $("#openComplaints").textContent = stats.openComplaints;
  $("#providerCount").textContent = stats.providers;
  $("#resolvedCount").textContent = stats.byStatus.Resolved || 0;
}

function renderComplaints() {
  const filter = $("#statusFilter").value;
  const records = state.complaints.filter((complaint) => !filter || complaint.status === filter);
  $("#complaintsList").innerHTML = records.map((complaint) => `
    <article class="record">
      <div class="record-main">
        <div>
          <span class="pill ${priorityClass(complaint.priority)}">${complaint.priority}</span>
          <span class="pill">${complaint.status}</span>
        </div>
        <h3>${escapeHtml(complaint.title)}</h3>
        <p>${escapeHtml(complaint.description)}</p>
        <dl>
          <div><dt>Flat</dt><dd>${escapeHtml(complaint.flat)}</dd></div>
          <div><dt>Category</dt><dd>${escapeHtml(complaint.category)}</dd></div>
          <div><dt>Owner</dt><dd>${escapeHtml(complaint.ownerName || "Registered owner")}</dd></div>
          <div><dt>Phone</dt><dd>${escapeHtml(complaint.ownerPhone || "Not provided")}</dd></div>
          <div><dt>Assigned</dt><dd>${escapeHtml(complaint.assignedTo || "Pending")}</dd></div>
        </dl>
      </div>
      <div class="record-actions">
        <div class="assign-controls">
          <select data-worker-select="${complaint.id}" aria-label="Assign worker to complaint ${escapeHtml(complaint.title)}">
            <option value="">Select worker</option>
            ${state.providers.map((provider) => `<option value="${escapeHtml(provider.name)}" ${provider.name === complaint.assignedTo ? "selected" : ""}>${escapeHtml(provider.name)}</option>`).join("")}
          </select>
          <button class="icon-button" title="Assign worker" data-assign-complaint="${complaint.id}" ${state.providers.length ? "" : "disabled"}>Assign Worker</button>
        </div>
        ${complaint.status === "In Progress" || complaint.status === "Resolved" ? "" : `<button class="icon-button warning" title="Mark complaint in progress" data-progress-complaint="${complaint.id}">In Progress</button>`}
        ${complaint.status === "In Progress" ? `<button class="icon-button success" title="Mark complaint resolved" data-resolve-complaint="${complaint.id}">Resolve</button>` : ""}
        <button class="icon-button danger" title="Delete complaint" data-delete-complaint="${complaint.id}">Delete</button>
      </div>
    </article>
  `).join("") || '<p class="empty">No complaints match this filter.</p>';
}

function renderProviders() {
  $("#providersList").innerHTML = state.providers.map((provider) => `
    <article class="record provider-card">
      <div class="worker-icon" aria-hidden="true">${escapeHtml(provider.skill.slice(0, 1).toUpperCase())}</div>
      <div class="record-main">
        <h3>${escapeHtml(provider.name)}</h3>
        <p>${escapeHtml(provider.notes || "Available for society maintenance requests.")}</p>
        <dl>
          <div><dt>Skill</dt><dd>${escapeHtml(provider.skill)}</dd></div>
          <div><dt>Phone</dt><dd>${escapeHtml(provider.phone)}</dd></div>
          <div><dt>Time</dt><dd>${escapeHtml(provider.availability)}</dd></div>
          <div><dt>Rating</dt><dd>${Number(provider.rating).toFixed(1)}</dd></div>
        </dl>
      </div>
      <div class="record-actions">
        <button class="icon-button" title="Edit worker" data-edit-provider="${provider.id}">Edit</button>
        <button class="icon-button danger" title="Delete worker" data-delete-provider="${provider.id}">Delete</button>
      </div>
    </article>
  `).join("") || '<p class="empty">No workers saved yet.</p>';
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function loadAll() {
  if (!state.token) return;
  const [complaints, providers, stats] = await Promise.all([
    api("/api/complaints"),
    api("/api/providers"),
    api("/api/stats")
  ]);
  state.complaints = complaints;
  state.providers = providers;
  renderStats(stats);
  renderComplaints();
  renderProviders();
}

function fillForm(form, record) {
  Object.entries(record).forEach(([key, value]) => {
    if (form.elements[key]) form.elements[key].value = value;
  });
  form.scrollIntoView({ behavior: "smooth", block: "center" });
}

function resetForm(form) {
  form.reset();
  if (form.elements.id) form.elements.id.value = "";
}

function bindEvents() {
  $("#ownerModeButton").addEventListener("click", () => setRoleView("owner"));
  $("#adminModeButton").addEventListener("click", () => setRoleView("admin"));

  $("#showOwnerRegister").addEventListener("click", () => {
    state.ownerRegisterOpen = true;
    updateSession();
  });

  $("#cancelOwnerRegister").addEventListener("click", () => {
    state.ownerRegisterOpen = false;
    updateSession();
  });

  $$("[data-toggle-password]").forEach((toggle) => {
    toggle.addEventListener("change", () => {
      const passwordInput = $(`#${toggle.dataset.togglePassword}`);
      passwordInput.type = toggle.checked ? "text" : "password";
    });
  });

  $("#ownerRegisterForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const message = $("#ownerRegisterMessage");
    try {
      const result = await api("/api/auth/owner-register", {
        method: "POST",
        body: JSON.stringify(serialize(form))
      });
      setFormMessage(message, result.message, "success");
      $("#ownerLoginForm").elements.flat.value = result.owner.flat;
      form.reset();
      state.ownerRegisterOpen = false;
      updateSession();
      toast("Owner registered");
    } catch (error) {
      setFormMessage(message, error.message);
      toast(error.message);
    }
  });

  $("#ownerLoginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const result = await api("/api/auth/owner-login", {
        method: "POST",
        body: JSON.stringify(serialize(event.currentTarget))
      });
      state.ownerToken = result.token;
      state.ownerFlat = result.user.flat;
      localStorage.setItem("societyCareDeskOwnerToken", state.ownerToken);
      localStorage.setItem("societyCareDeskOwnerFlat", state.ownerFlat);
      setFormMessage($("#ownerLoginMessage"), "");
      updateSession();
      toast("Owner login successful");
    } catch (error) {
      setFormMessage($("#ownerLoginMessage"), error.message);
    }
  });

  $("#ownerComplaintForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const message = $("#ownerComplaintMessage");
    try {
      const result = await api("/api/public/complaints", {
        method: "POST",
        headers: { Authorization: `Bearer ${state.ownerToken}` },
        body: JSON.stringify(serialize(form))
      });
      resetForm(form);
      $("#ownerComplaintFlat").value = state.ownerFlat;
      setFormMessage(message, `Submitted. Complaint ID: ${result.complaintId}`, "success");
      if (state.token) await loadAll();
      toast("Complaint sent to admin");
    } catch (error) {
      setFormMessage(message, error.message);
      toast(error.message);
    }
  });

  $("#logoutButton").addEventListener("click", () => {
    if (state.roleView === "admin") {
      state.token = "";
      state.complaints = [];
      state.providers = [];
      localStorage.removeItem("societyCareDeskToken");
    } else {
      state.ownerToken = "";
      state.ownerFlat = "";
      localStorage.removeItem("societyCareDeskOwnerToken");
      localStorage.removeItem("societyCareDeskOwnerFlat");
      resetForm($("#ownerComplaintForm"));
      $("#ownerComplaintFlat").value = "";
    }
    updateSession();
    toast("Signed out");
  });

  $$(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      $$(".tab").forEach((item) => item.classList.remove("active"));
      $$(".view").forEach((view) => view.classList.remove("active"));
      tab.classList.add("active");
      $(`#${tab.dataset.view}`).classList.add("active");
    });
  });

  $("#statusFilter").addEventListener("change", renderComplaints);

  $("#providerForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = serialize(form);
    const editing = Boolean(body.id);
    try {
      await api(editing ? `/api/providers/${body.id}` : "/api/providers", {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(body)
      });
      resetForm(form);
      await loadAll();
      toast(editing ? "Worker updated" : "Worker added");
    } catch (error) {
      toast(error.message);
    }
  });

  $("#resetProvider").addEventListener("click", () => resetForm($("#providerForm")));

  document.body.addEventListener("click", async (event) => {
    const assignComplaint = event.target.closest("[data-assign-complaint]");
    const progressComplaint = event.target.closest("[data-progress-complaint]");
    const resolveComplaint = event.target.closest("[data-resolve-complaint]");
    const deleteComplaint = event.target.closest("[data-delete-complaint]");
    const editProvider = event.target.closest("[data-edit-provider]");
    const deleteProvider = event.target.closest("[data-delete-provider]");

    if (editProvider) {
      const record = state.providers.find((item) => item.id === editProvider.dataset.editProvider);
      fillForm($("#providerForm"), record);
    }

    if (assignComplaint) {
      const record = state.complaints.find((item) => item.id === assignComplaint.dataset.assignComplaint);
      const workerSelect = document.querySelector(`[data-worker-select="${record.id}"]`);
      const assignedTo = workerSelect.value;
      if (!assignedTo) {
        toast("Select a worker first");
        return;
      }
      await api(`/api/complaints/${record.id}`, {
        method: "PUT",
        body: JSON.stringify({ ...record, assignedTo })
      });
      await loadAll();
      toast("Worker assigned");
    }

    if (progressComplaint) {
      const record = state.complaints.find((item) => item.id === progressComplaint.dataset.progressComplaint);
      await api(`/api/complaints/${record.id}`, {
        method: "PUT",
        body: JSON.stringify({ ...record, status: "In Progress" })
      });
      await loadAll();
      toast("Complaint marked in progress");
    }

    if (resolveComplaint) {
      const record = state.complaints.find((item) => item.id === resolveComplaint.dataset.resolveComplaint);
      await api(`/api/complaints/${record.id}`, {
        method: "PUT",
        body: JSON.stringify({ ...record, status: "Resolved" })
      });
      await loadAll();
      toast("Complaint marked resolved");
    }

    if (deleteComplaint && confirm("Delete this complaint?")) {
      await api(`/api/complaints/${deleteComplaint.dataset.deleteComplaint}`, { method: "DELETE" });
      await loadAll();
      toast("Complaint deleted");
    }

    if (deleteProvider && confirm("Delete this worker?")) {
      await api(`/api/providers/${deleteProvider.dataset.deleteProvider}`, { method: "DELETE" });
      await loadAll();
      toast("Worker deleted");
    }
  });
}

function loadWatsonAssistant() {
  window.watsonAssistantChatOptions = {
    integrationID: "7755793c-a105-482d-bd73-0f8f342e7d58",
    region: "https://integrations.au-syd.assistant.watson.appdomain.cloud",
    serviceInstanceID: "171707bb-92ac-4c8e-9ce2-11d51b796885",
    onLoad: async (instance) => { await instance.render(); }
  };
  setTimeout(() => {
    const script = document.createElement("script");
    script.src = `https://web-chat.global.assistant.watson.appdomain.cloud/versions/${window.watsonAssistantChatOptions.clientVersion || "latest"}/WatsonAssistantChatEntry.js`;
    document.head.appendChild(script);
  });
}

bindEvents();
consumeRedirectParams();
updateSession();
if (state.roleView === "admin" && state.token) {
  loadAll().catch(() => {
    state.token = "";
    localStorage.removeItem("societyCareDeskToken");
    updateSession();
    toast("Please login again");
  });
}
loadWatsonAssistant();
