const http = require("http");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

loadEnvFile();

const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data", "store.json");
const PUBLIC_DIR = path.join(__dirname, "public");
const TOKEN_SECRET = process.env.TOKEN_SECRET || "development-secret";

const CLOUDANT_URL = process.env.CLOUDANT_URL || "";
const CLOUDANT_DB = process.env.CLOUDANT_DB || "";
const CLOUDANT_TYPES = ["owner", "complaint", "provider"];
const APPID_CLIENT_ID = process.env.APPID_CLIENT_ID || "";
const APPID_SECRET = process.env.APPID_SECRET || "";
const APPID_DISCOVERY_ENDPOINT = process.env.APPID_DISCOVERY_ENDPOINT || "";
const APPID_REDIRECT_URI = process.env.APPID_REDIRECT_URI || "";
const APPID_ALLOWED_ADMIN_EMAIL = (process.env.APPID_ALLOWED_ADMIN_EMAIL || "").toLowerCase();
const APPID_LOGOUT_REDIRECT_URI = process.env.APPID_LOGOUT_REDIRECT_URI || "http://localhost:3000";
const appIdStateStore = new Map();

const jsonHeaders = { "Content-Type": "application/json; charset=utf-8" };
const staticTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml"
};

const seedData = {
  owners: [
    {
      id: "own-3001",
      name: "Demo Owner",
      flat: "A-101",
      phone: "+91 90000 00000",
      password: "owner123",
      createdAt: "2026-04-20T10:00:00.000Z"
    }
  ],
  complaints: [
    {
      id: "cmp-1001",
      title: "Water leakage in B-204",
      flat: "B-204",
      category: "Plumbing",
      priority: "High",
      status: "Open",
      description: "Leakage near kitchen sink needs urgent plumber visit.",
      assignedTo: "Ramesh Plumbing Services",
      createdAt: "2026-04-20T10:00:00.000Z",
      updatedAt: "2026-04-20T10:00:00.000Z"
    },
    {
      id: "cmp-1002",
      title: "Lift light flickering",
      flat: "Common Area",
      category: "Electrical",
      priority: "Medium",
      status: "In Progress",
      description: "Lights inside Tower A lift are flickering.",
      assignedTo: "BrightFix Electricians",
      createdAt: "2026-04-21T12:30:00.000Z",
      updatedAt: "2026-04-22T09:15:00.000Z"
    }
  ],
  providers: [
    {
      id: "srv-2001",
      name: "Ramesh Plumbing Services",
      skill: "Plumber",
      phone: "+91 98765 43210",
      availability: "9 AM - 7 PM",
      rating: 4.7,
      notes: "Kitchen, bathroom, water tank and pipe repairs"
    },
    {
      id: "srv-2002",
      name: "BrightFix Electricians",
      skill: "Electrician",
      phone: "+91 91234 56780",
      availability: "10 AM - 8 PM",
      rating: 4.5,
      notes: "Wiring, switches, meters, lights and emergency checks"
    }
  ]
};

function loadEnvFile() {
  const envPath = path.join(__dirname, ".env");
  try {
    const content = require("fs").readFileSync(envPath, "utf8");
    content.split(/\r?\n/).forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
      const [key, ...valueParts] = trimmed.split("=");
      if (!process.env[key]) {
        process.env[key] = valueParts.join("=").replace(/^"|"$/g, "");
      }
    });
  } catch {
    // .env is optional. Cloud deployments usually provide real environment variables.
  }
}

function send(res, status, body, headers = jsonHeaders) {
  res.writeHead(status, headers);
  if (Buffer.isBuffer(body)) {
    res.end(body);
    return;
  }
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

function notFound(res) {
  send(res, 404, { error: "Route not found" });
}

function redirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}

function normalizePath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  return decoded === "/" ? "/index.html" : decoded;
}

async function ensureStore() {
  if (useCloudant()) {
    await ensureCloudantDatabase();
    const docs = await readCloudantDocs();
    if (docs.length === 0) await writeCloudantStore(seedData);
    return;
  }
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  try {
    await fs.access(DATA_FILE);
  } catch {
    await fs.writeFile(DATA_FILE, JSON.stringify(seedData, null, 2));
  }
}

async function readStore() {
  await ensureStore();
  const store = useCloudant()
    ? await readCloudantStore()
    : JSON.parse(await fs.readFile(DATA_FILE, "utf8"));
  let changed = false;
  if (!Array.isArray(store.owners)) {
    store.owners = seedData.owners;
    changed = true;
  }
  if (!Array.isArray(store.complaints)) {
    store.complaints = [];
    changed = true;
  }
  if (!Array.isArray(store.providers)) {
    store.providers = [];
    changed = true;
  }
  if (changed) await writeStore(store);
  return store;
}

async function writeStore(store) {
  if (useCloudant()) {
    await writeCloudantStore(store);
    return;
  }
  await fs.writeFile(DATA_FILE, JSON.stringify(store, null, 2));
}

function useCloudant() {
  return Boolean(CLOUDANT_URL && CLOUDANT_DB);
}

function getCloudantConfig() {
  const url = new URL(CLOUDANT_URL);
  const username = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  url.username = "";
  url.password = "";
  return {
    baseUrl: url.toString().replace(/\/$/, ""),
    authHeader: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`
  };
}

async function cloudantRequest(pathname, options = {}) {
  const { baseUrl, authHeader } = getCloudantConfig();
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  if (response.status === 404 && options.allow404) return null;
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  if (!response.ok) {
    throw new Error(data.reason || data.error || `Cloudant request failed with ${response.status}`);
  }
  return data;
}

async function ensureCloudantDatabase() {
  const dbPath = `/${encodeURIComponent(CLOUDANT_DB)}`;
  const existing = await cloudantRequest(dbPath, { method: "GET", allow404: true });
  if (!existing) await cloudantRequest(dbPath, { method: "PUT" });
}

function normalizeCloudantDoc(doc) {
  const { _id, _rev, type, ...rest } = doc;
  return { ...rest, id: rest.id || _id };
}

function asCloudantDoc(type, record, rev) {
  const { _rev, type: ignoredType, ...clean } = record;
  return {
    ...clean,
    _id: clean.id,
    ...(rev ? { _rev: rev } : {}),
    type
  };
}

async function readCloudantDocs() {
  const dbPath = `/${encodeURIComponent(CLOUDANT_DB)}`;
  const data = await cloudantRequest(`${dbPath}/_all_docs?include_docs=true`);
  return data.rows.map((row) => row.doc).filter((doc) => CLOUDANT_TYPES.includes(doc.type));
}

async function readCloudantStore() {
  const docs = await readCloudantDocs();
  const store = { owners: [], complaints: [], providers: [] };
  docs.forEach((doc) => {
    if (doc.type === "owner") store.owners.push(normalizeCloudantDoc(doc));
    if (doc.type === "complaint") store.complaints.push(normalizeCloudantDoc(doc));
    if (doc.type === "provider") store.providers.push(normalizeCloudantDoc(doc));
  });
  return store;
}

async function writeCloudantStore(store) {
  const dbPath = `/${encodeURIComponent(CLOUDANT_DB)}`;
  const existingDocs = await readCloudantDocs();
  const existingById = new Map(existingDocs.map((doc) => [doc._id, doc]));
  const nextRecords = [
    ...store.owners.map((record) => asCloudantDoc("owner", record, existingById.get(record.id)?._rev)),
    ...store.complaints.map((record) => asCloudantDoc("complaint", record, existingById.get(record.id)?._rev)),
    ...store.providers.map((record) => asCloudantDoc("provider", record, existingById.get(record.id)?._rev))
  ];
  const nextIds = new Set(nextRecords.map((doc) => doc._id));
  const deletes = existingDocs
    .filter((doc) => !nextIds.has(doc._id))
    .map((doc) => ({ _id: doc._id, _rev: doc._rev, _deleted: true }));
  if (!nextRecords.length && !deletes.length) return;
  await cloudantRequest(`${dbPath}/_bulk_docs`, {
    method: "POST",
    body: JSON.stringify({ docs: [...nextRecords, ...deletes] })
  });
}

async function parseBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Invalid JSON body");
    error.statusCode = 400;
    throw error;
  }
}

async function getAppIdConfig() {
  if (!APPID_DISCOVERY_ENDPOINT) {
    throw new Error("IBM App ID discovery endpoint is missing");
  }
  const response = await fetch(APPID_DISCOVERY_ENDPOINT);
  if (!response.ok) {
    throw new Error(`Unable to load App ID discovery document (${response.status})`);
  }
  return response.json();
}

function buildAppIdState() {
  const state = crypto.randomBytes(16).toString("hex");
  appIdStateStore.set(state, Date.now() + 10 * 60 * 1000);
  return state;
}

function consumeAppIdState(state) {
  const expiresAt = appIdStateStore.get(state);
  appIdStateStore.delete(state);
  return Boolean(expiresAt && expiresAt > Date.now());
}

async function exchangeAppIdCodeForTokens(code) {
  const config = await getAppIdConfig();
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: APPID_REDIRECT_URI,
    client_id: APPID_CLIENT_ID,
    client_secret: APPID_SECRET
  });
  const response = await fetch(config.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString()
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error_description || data.error || "Unable to exchange App ID code");
  }
  return { tokens: data, config };
}

async function fetchAppIdUser(accessToken, config) {
  const response = await fetch(config.userinfo_endpoint, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error_description || data.error || "Unable to fetch App ID user info");
  }
  return data;
}

function sign(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", TOKEN_SECRET).update(data).digest("base64url");
  return `${data}.${signature}`;
}

function verify(token) {
  try {
    if (!token || !token.includes(".")) return null;
    const [data, signature] = token.split(".");
    const expected = crypto.createHmac("sha256", TOKEN_SECRET).update(data).digest("base64url");
    if (Buffer.byteLength(signature) !== Buffer.byteLength(expected)) return null;
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

function requireAuth(req, res) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  const user = verify(token);
  if (!user) {
    send(res, 401, { error: "Login required" });
    return null;
  }
  return user;
}

function requireRole(req, res, role) {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (user.role !== role) {
    send(res, 403, { error: "Access denied" });
    return null;
  }
  return user;
}

function makeId(prefix) {
  return `${prefix}-${crypto.randomBytes(3).toString("hex")}`;
}

function validateComplaint(body) {
  const required = ["title", "flat", "category", "priority", "status", "description"];
  const missing = required.filter((field) => !String(body[field] || "").trim());
  if (missing.length) return `Missing complaint fields: ${missing.join(", ")}`;
  return null;
}

function validateProvider(body) {
  const required = ["name", "skill", "phone", "availability"];
  const missing = required.filter((field) => !String(body[field] || "").trim());
  if (missing.length) return `Missing provider fields: ${missing.join(", ")}`;
  return null;
}

function validateOwner(body) {
  const required = ["name", "flat", "phone", "password"];
  const missing = required.filter((field) => !String(body[field] || "").trim());
  if (missing.length) return `Missing owner fields: ${missing.join(", ")}`;
  if (String(body.password).length < 4) return "Password must be at least 4 characters";
  return null;
}

function stats(store) {
  const byStatus = store.complaints.reduce((acc, complaint) => {
    acc[complaint.status] = (acc[complaint.status] || 0) + 1;
    return acc;
  }, {});
  return {
    totalComplaints: store.complaints.length,
    openComplaints: store.complaints.filter((c) => c.status !== "Resolved").length,
    providers: store.providers.length,
    byStatus
  };
}

async function handleApi(req, res, pathname) {
  if (pathname === "/api/auth/login" && req.method === "POST") {
    const body = await parseBody(req);
    const username = process.env.ADMIN_USERNAME || "societyadmin";
    const password = process.env.ADMIN_PASSWORD || "admin123";
    if (body.username === username && body.password === password) {
      const token = sign({ username, role: "secretary", exp: Date.now() + 24 * 60 * 60 * 1000 });
      send(res, 200, { token, user: { username, role: "secretary" } });
      return;
    }
    send(res, 401, { error: "Wrong password or username" });
    return;
  }

  if (pathname === "/api/auth/owner-login" && req.method === "POST") {
    const body = await parseBody(req);
    const store = await readStore();
    const flat = String(body.flat || "").trim().toUpperCase();
    const owner = store.owners.find((item) => item.flat.toUpperCase() === flat);
    if (owner && body.password === owner.password) {
      const token = sign({
        flat: owner.flat,
        name: owner.name,
        phone: owner.phone,
        role: "owner",
        exp: Date.now() + 24 * 60 * 60 * 1000
      });
      send(res, 200, { token, user: { flat: owner.flat, name: owner.name, phone: owner.phone, role: "owner" } });
      return;
    }
    send(res, 401, { error: "Wrong password or username" });
    return;
  }

  if (pathname === "/api/me" && req.method === "GET") {
    const user = requireAuth(req, res);
    if (user) send(res, 200, { user: { username: user.username, role: user.role } });
    return;
  }

  const store = await readStore();

  if (pathname === "/api/auth/owner-register" && req.method === "POST") {
    const body = await parseBody(req);
    const error = validateOwner(body);
    if (error) return send(res, 400, { error });
    const flat = body.flat.trim().toUpperCase();
    const exists = store.owners.some((owner) => owner.flat.toUpperCase() === flat);
    if (exists) return send(res, 409, { error: "Owner already registered for this flat" });
    const owner = {
      id: makeId("own"),
      name: body.name.trim(),
      flat,
      phone: body.phone.trim(),
      password: body.password,
      createdAt: new Date().toISOString()
    };
    store.owners.push(owner);
    await writeStore(store);
    send(res, 201, {
      message: "Owner registered successfully. You can login now.",
      owner: { id: owner.id, name: owner.name, flat: owner.flat, phone: owner.phone }
    });
    return;
  }

  if (pathname === "/api/public/complaints" && req.method === "POST") {
    const owner = requireRole(req, res, "owner");
    if (!owner) return;
    const body = await parseBody(req);
    const publicComplaint = {
      title: body.title,
      flat: owner.flat,
      category: body.category,
      priority: body.priority,
      status: "Open",
      description: body.description,
      assignedTo: ""
    };
    const error = validateComplaint(publicComplaint);
    if (error) return send(res, 400, { error });
    const now = new Date().toISOString();
    const complaint = {
      id: makeId("cmp"),
      title: publicComplaint.title.trim(),
      flat: publicComplaint.flat.trim(),
      category: publicComplaint.category,
      priority: publicComplaint.priority,
      status: "Open",
      description: publicComplaint.description.trim(),
      ownerName: owner.name || "",
      ownerPhone: owner.phone || "",
      assignedTo: "",
      createdAt: now,
      updatedAt: now
    };
    store.complaints.push(complaint);
    await writeStore(store);
    send(res, 201, {
      message: "Complaint submitted successfully. Admin can now view it.",
      complaintId: complaint.id
    });
    return;
  }

  if (pathname === "/api/stats" && req.method === "GET") {
    if (!requireRole(req, res, "secretary")) return;
    send(res, 200, stats(store));
    return;
  }

  if (pathname === "/api/complaints" && req.method === "GET") {
    if (!requireRole(req, res, "secretary")) return;
    send(res, 200, store.complaints.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)));
    return;
  }

  if (pathname === "/api/complaints" && req.method === "POST") {
    if (!requireRole(req, res, "secretary")) return;
    const body = await parseBody(req);
    const error = validateComplaint(body);
    if (error) return send(res, 400, { error });
    const now = new Date().toISOString();
    const complaint = {
      id: makeId("cmp"),
      title: body.title.trim(),
      flat: body.flat.trim(),
      category: body.category,
      priority: body.priority,
      status: body.status,
      description: body.description.trim(),
      assignedTo: body.assignedTo || "",
      createdAt: now,
      updatedAt: now
    };
    store.complaints.push(complaint);
    await writeStore(store);
    send(res, 201, complaint);
    return;
  }

  if (pathname.startsWith("/api/complaints/")) {
    if (!requireRole(req, res, "secretary")) return;
    const id = pathname.split("/").pop();
    const index = store.complaints.findIndex((item) => item.id === id);
    if (index === -1) return send(res, 404, { error: "Complaint not found" });

    if (req.method === "PUT") {
      const body = await parseBody(req);
      const error = validateComplaint(body);
      if (error) return send(res, 400, { error });
      store.complaints[index] = {
        ...store.complaints[index],
        title: body.title.trim(),
        flat: body.flat.trim(),
        category: body.category,
        priority: body.priority,
        status: body.status,
        description: body.description.trim(),
        assignedTo: body.assignedTo || "",
        updatedAt: new Date().toISOString()
      };
      await writeStore(store);
      send(res, 200, store.complaints[index]);
      return;
    }

    if (req.method === "DELETE") {
      const [removed] = store.complaints.splice(index, 1);
      await writeStore(store);
      send(res, 200, removed);
      return;
    }
  }

  if (pathname === "/api/providers" && req.method === "GET") {
    if (!requireRole(req, res, "secretary")) return;
    send(res, 200, store.providers.sort((a, b) => a.name.localeCompare(b.name)));
    return;
  }

  if (pathname === "/api/providers" && req.method === "POST") {
    if (!requireRole(req, res, "secretary")) return;
    const body = await parseBody(req);
    const error = validateProvider(body);
    if (error) return send(res, 400, { error });
    const provider = {
      id: makeId("srv"),
      name: body.name.trim(),
      skill: body.skill.trim(),
      phone: body.phone.trim(),
      availability: body.availability.trim(),
      rating: Number(body.rating || 0),
      notes: body.notes || ""
    };
    store.providers.push(provider);
    await writeStore(store);
    send(res, 201, provider);
    return;
  }

  if (pathname.startsWith("/api/providers/")) {
    if (!requireRole(req, res, "secretary")) return;
    const id = pathname.split("/").pop();
    const index = store.providers.findIndex((item) => item.id === id);
    if (index === -1) return send(res, 404, { error: "Provider not found" });

    if (req.method === "PUT") {
      const body = await parseBody(req);
      const error = validateProvider(body);
      if (error) return send(res, 400, { error });
      store.providers[index] = {
        ...store.providers[index],
        name: body.name.trim(),
        skill: body.skill.trim(),
        phone: body.phone.trim(),
        availability: body.availability.trim(),
        rating: Number(body.rating || 0),
        notes: body.notes || ""
      };
      await writeStore(store);
      send(res, 200, store.providers[index]);
      return;
    }

    if (req.method === "DELETE") {
      const [removed] = store.providers.splice(index, 1);
      await writeStore(store);
      send(res, 200, removed);
      return;
    }
  }

  notFound(res);
}

async function handleAppIdLogin(res) {
  if (!APPID_CLIENT_ID || !APPID_SECRET || !APPID_REDIRECT_URI) {
    throw new Error("IBM App ID is not fully configured");
  }
  const config = await getAppIdConfig();
  const state = buildAppIdState();
  const authorizationUrl = new URL(config.authorization_endpoint);
  authorizationUrl.searchParams.set("client_id", APPID_CLIENT_ID);
  authorizationUrl.searchParams.set("response_type", "code");
  authorizationUrl.searchParams.set("redirect_uri", APPID_REDIRECT_URI);
  authorizationUrl.searchParams.set("scope", "openid email");
  authorizationUrl.searchParams.set("state", state);
  redirect(res, authorizationUrl.toString());
}

async function handleAppIdCallback(reqUrl, res) {
  const code = reqUrl.searchParams.get("code");
  const state = reqUrl.searchParams.get("state");
  if (!code || !state || !consumeAppIdState(state)) {
    redirect(res, "/?appid_error=Invalid%20App%20ID%20login%20state");
    return;
  }
  const { tokens, config } = await exchangeAppIdCodeForTokens(code);
  const user = await fetchAppIdUser(tokens.access_token, config);
  const email = String(user.email || user.sub || "").toLowerCase();
  if (!email || (APPID_ALLOWED_ADMIN_EMAIL && email !== APPID_ALLOWED_ADMIN_EMAIL)) {
    redirect(res, "/?appid_error=Access%20denied%20for%20this%20App%20ID%20user");
    return;
  }
  const adminToken = sign({
    username: email,
    role: "secretary",
    authProvider: "appid",
    exp: Date.now() + 24 * 60 * 60 * 1000
  });
  redirect(res, `/?admin_token=${encodeURIComponent(adminToken)}&admin_view=1`);
}

async function serveStatic(res, pathname) {
  const filePath = path.join(PUBLIC_DIR, normalizePath(pathname));
  if (!filePath.startsWith(PUBLIC_DIR)) return notFound(res);
  try {
    const content = await fs.readFile(filePath);
    send(res, 200, content, { "Content-Type": staticTypes[path.extname(filePath)] || "application/octet-stream" });
  } catch {
    notFound(res);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url, `http://${req.headers.host}`);
    const { pathname } = reqUrl;
    if (pathname.startsWith("/api/")) {
      await handleApi(req, res, pathname);
      return;
    }
    if (pathname === "/appid/login") {
      await handleAppIdLogin(res);
      return;
    }
    if (pathname === "/appid/callback") {
      await handleAppIdCallback(reqUrl, res);
      return;
    }
    await serveStatic(res, pathname);
  } catch (error) {
    send(res, error.statusCode || 500, { error: error.message || "Server error" });
  }
});

ensureStore().then(() => {
  server.listen(PORT, () => {
    console.log(`Society CareDesk running at http://localhost:${PORT}`);
  });
});
