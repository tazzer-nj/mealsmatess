import { GoogleAuth } from "google-auth-library";

const PROJECT = process.env.FIREBASE_PROJECT_ID || "mealmate-d2e53";
const DATABASE = process.env.FIRESTORE_DATABASE_ID || "default";
const COLLECTION = "recipes";
const MAX_IMAGES = Math.max(1, Math.min(Number(process.env.OPENVERSE_MAX_IMAGES || 1000), 1000));
const REQUEST_DELAY_MS = Number(process.env.OPENVERSE_REQUEST_DELAY_MS || 700);
const MAX_SEARCHES = Math.max(
  1,
  Math.min(Number(process.env.OPENVERSE_MAX_SEARCHES || MAX_IMAGES), 1000),
);
const DRY_RUN = process.env.DRY_RUN === "1";
const OPENVERSE_ENDPOINT = "https://api.openverse.org/v1/images/";
const OPENVERSE_TOKEN = process.env.OPENVERSE_API_TOKEN || "";

const ALLOWED_LICENSES = new Set(["cc0", "pdm", "by", "by-sa"]);
const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "another",
  "best",
  "classic",
  "easy",
  "for",
  "from",
  "homemade",
  "in",
  "of",
  "old",
  "on",
  "or",
  "simple",
  "the",
  "to",
  "traditional",
  "with",
  "al",
  "avec",
  "com",
  "con",
  "da",
  "das",
  "de",
  "del",
  "do",
  "dos",
  "e",
  "el",
  "en",
  "la",
  "las",
  "le",
  "les",
  "los",
  "para",
  "por",
  "sur",
  "um",
  "uma",
  "y",
]);

const auth = new GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function tokens(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

function titleScore(query, candidate) {
  const wanted = tokens(query);
  const found = new Set(tokens(candidate));
  if (wanted.length === 0) return 0;
  const hits = wanted.filter((word) => found.has(word)).length;
  return hits / wanted.length;
}

function isUsableResult(result) {
  if (!result || result.mature) return false;
  if (!ALLOWED_LICENSES.has(String(result.license || "").toLowerCase())) return false;
  if (!["jpg", "jpeg", "png", "webp"].includes(String(result.filetype || "").toLowerCase()))
    return false;
  if (!result.url || !/^https?:\/\//i.test(result.url)) return false;
  if (!result.width || !result.height || result.width < 500 || result.height < 350) return false;
  const aspect = result.width / result.height;
  if (aspect < 0.55 || aspect > 2.2) return false;
  const title = String(result.title || "").toLowerCase();
  if (/\b(logo|map|menu|sign|label|packaging|book|page|scan|document|poster)\b/.test(title))
    return false;
  return true;
}

function chooseResult(query, results) {
  let best = null;
  for (const result of results || []) {
    if (!isUsableResult(result)) continue;
    const score = titleScore(query, result.title);
    if (score < 0.5) continue;
    const landscapeBonus = result.width >= result.height ? 0.04 : 0;
    const resolutionBonus = Math.min(0.04, result.width / 50000);
    const total = score + landscapeBonus + resolutionBonus;
    if (!best || total > best.total) best = { result, score, total };
  }
  return best;
}

async function getToken() {
  const client = await auth.getClient();
  const { token } = await client.getAccessToken();
  if (!token) throw new Error("No Google access token");
  return token;
}

function firestoreValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number")
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (typeof value === "object") return { mapValue: { fields: firestoreFields(value) } };
  return { stringValue: String(value) };
}

function firestoreFields(object) {
  return Object.fromEntries(
    Object.entries(object)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, firestoreValue(value)]),
  );
}

async function listRecipesMissingImages() {
  const rows = [];
  let pageToken;
  do {
    const token = await getToken();
    const params = new URLSearchParams({ pageSize: "300" });
    params.append("mask.fieldPaths", "name");
    params.append("mask.fieldPaths", "cuisine");
    params.append("mask.fieldPaths", "category");
    params.append("mask.fieldPaths", "image_url");
    params.append("mask.fieldPaths", "source");
    params.append("mask.fieldPaths", "image_checked_at");
    if (pageToken) params.set("pageToken", pageToken);
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${DATABASE}/documents/${COLLECTION}?${params}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) throw new Error(`Firestore list failed: ${res.status} ${await res.text()}`);
    const data = await res.json();
    for (const doc of data.documents || []) {
      const fields = doc.fields || {};
      const name = fields.name?.stringValue;
      if (!name) continue;
      if (fields.image_url?.stringValue) continue;
      const checkedAt = fields.image_checked_at?.stringValue;
      if (checkedAt && Date.now() - Date.parse(checkedAt) < 30 * 24 * 60 * 60 * 1000) continue;
      rows.push({
        id: doc.name.split("/").pop(),
        name,
        cuisine: fields.cuisine?.stringValue || "",
        category: fields.category?.stringValue || "",
        source: fields.source?.stringValue || "",
      });
    }
    pageToken = data.nextPageToken;
  } while (pageToken);
  return rows.sort((a, b) => {
    if (a.source === "bulk_ai" && b.source !== "bulk_ai") return -1;
    if (b.source === "bulk_ai" && a.source !== "bulk_ai") return 1;
    return a.name.length - b.name.length;
  });
}

async function searchOpenverse(query) {
  const params = new URLSearchParams({
    q: query,
    page_size: "8",
    license: "cc0,pdm,by,by-sa",
  });
  const res = await fetch(`${OPENVERSE_ENDPOINT}?${params}`, {
    headers: {
      Accept: "application/json",
      ...(OPENVERSE_TOKEN ? { Authorization: `Bearer ${OPENVERSE_TOKEN}` } : {}),
    },
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("retry-after") || 0);
    return { rateLimited: true, retryAfter };
  }
  if (!res.ok) throw new Error(`Openverse failed: ${res.status} ${await res.text()}`);
  return { data: await res.json() };
}

async function commitUpdates(updates) {
  if (updates.length === 0) return;
  const token = await getToken();
  const writes = updates.map(({ id, fields }) => ({
    update: {
      name: `projects/${PROJECT}/databases/${DATABASE}/documents/${COLLECTION}/${id}`,
      fields: firestoreFields(fields),
      updateMask: { fieldPaths: Object.keys(fields) },
    },
  }));
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${DATABASE}/documents:commit`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ writes }),
    },
  );
  if (res.status === 429) {
    const body = await res.text();
    throw new Error(`Firestore quota exhausted: ${body.slice(0, 300)}`);
  }
  if (!res.ok) throw new Error(`Firestore commit failed: ${res.status} ${await res.text()}`);
}

async function main() {
  console.log(`Openverse backfill: max ${MAX_IMAGES} images${DRY_RUN ? " (dry run)" : ""}`);
  const recipes = await listRecipesMissingImages();
  console.log(`Recipes missing images: ${recipes.length}`);
  const updates = [];
  const checked = [];
  let searched = 0;
  let matched = 0;
  let skipped = 0;

  for (const recipe of recipes) {
    if (matched >= MAX_IMAGES || searched >= MAX_SEARCHES) break;
    searched += 1;
    const query = recipe.name;
    let response;
    try {
      response = await searchOpenverse(query);
    } catch (error) {
      console.warn(
        `Openverse search failed for "${recipe.name}": ${String(error.message).slice(0, 200)}`,
      );
      skipped += 1;
      checked.push({
        id: recipe.id,
        fields: {
          image_checked_at: new Date().toISOString(),
          image_query: query.slice(0, 300),
          image_confidence: 0,
        },
      });
      await sleep(REQUEST_DELAY_MS);
      continue;
    }
    if (response.rateLimited) {
      console.warn(`Openverse rate limit reached after ${searched} searches; stopping for today.`);
      break;
    }
    const chosen = chooseResult(query, response.data?.results || []);
    if (!chosen) {
      skipped += 1;
      checked.push({
        id: recipe.id,
        fields: {
          image_checked_at: new Date().toISOString(),
          image_query: query.slice(0, 300),
          image_confidence: 0,
        },
      });
      if (searched % 10 === 0)
        console.log(`searched ${searched}/${MAX_SEARCHES}; matched ${matched}; skipped ${skipped}`);
      await sleep(REQUEST_DELAY_MS);
      continue;
    }
    const result = chosen.result;
    updates.push({
      id: recipe.id,
      fields: {
        image_url: result.url,
        image_source: "Openverse",
        image_query: query.slice(0, 300),
        image_confidence: Math.round(chosen.score * 100),
        image_attribution: {
          provider: result.provider || "",
          creator: result.creator || "",
          creatorUrl: result.creator_url || "",
          pageUrl: result.foreign_landing_url || "",
          license: result.license || "",
          licenseUrl: result.license_url || "",
          attribution: result.attribution || "",
        },
        image_checked_at: new Date().toISOString(),
        image_signature: `openverse:${result.id}`,
        image_locked: false,
      },
    });
    matched += 1;
    console.log(
      `matched ${matched}/${MAX_IMAGES}: ${recipe.name} -> ${result.title} (${Math.round(chosen.score * 100)}%)`,
    );
    await sleep(REQUEST_DELAY_MS);
  }

  const allUpdates = [...updates, ...checked];
  if (!DRY_RUN && allUpdates.length > 0) {
    for (let i = 0; i < allUpdates.length; i += 100) {
      await commitUpdates(allUpdates.slice(i, i + 100));
      console.log(`wrote ${Math.min(i + 100, allUpdates.length)}/${allUpdates.length}`);
    }
  }
  console.log(
    JSON.stringify(
      {
        searched,
        matched,
        skipped,
        written: DRY_RUN ? 0 : allUpdates.length,
        candidates: updates.length,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(String(error.message || error));
  process.exit(1);
});
