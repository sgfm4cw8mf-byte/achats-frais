/* Application des achats et frais */
(() => {
  "use strict";

  const cfg = window.APP_CONFIG || {};
  const DEMO = !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY;
  const BUCKET = "justificatifs";

  // ---------- Utilitaires ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v) => Number(v) || 0;
  const fmt = (n) => num(n).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " DH";
  const fmtDate = (d) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
  const fmtDateTime = (d) => (d ? new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "");
  const today = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-JJ, heure locale
  const monthOf = (d) => (d || "").slice(0, 7);
  const key = (s) => String(s || "").trim().toLowerCase();
  const pu = (d) => num(d.prix) / (num(d.quantite) || 1);
  const pct = (a, b) => (b ? ((a - b) / b) * 100 : 0);
  const fmtPct = (p) => (p > 0 ? "+" : "") + p.toFixed(1).replace(".", ",") + " %";
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const monthLabel = (m) => {
    const [y, mo] = m.split("-").map(Number);
    return new Date(y, mo - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  };
  const prevMonth = (m) => {
    const [y, mo] = m.split("-").map(Number);
    const d = new Date(y, mo - 2, 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  };
  const JUST = { facture: "Facture", bon: "Bon", note: "Note" };

  function toast(msg, ms = 2500) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.hidden = true), ms);
  }

  async function compressImage(file) {
    if (!file || !file.type.startsWith("image/")) return file;
    try {
      const bmp = await createImageBitmap(file);
      const max = 1600;
      const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.75));
      return blob || file;
    } catch {
      return file;
    }
  }

  // ---------- Accès aux données : Supabase ----------
  function supabaseBackend() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    const ok = ({ data, error }) => {
      if (error) throw error;
      return data;
    };
    return {
      async getUser() {
        const { data } = await sb.auth.getSession();
        return data.session ? data.session.user : null;
      },
      async signIn(email, password) {
        return ok(await sb.auth.signInWithPassword({ email, password })).user;
      },
      async signOut() {
        await sb.auth.signOut();
      },
      async setName(nom) {
        return ok(await sb.auth.updateUser({ data: { nom } })).user;
      },
      async loadDepenses() {
        return ok(await sb.from("depenses").select("*").order("date", { ascending: false }).order("cree_le", { ascending: false }));
      },
      async loadListes() {
        return ok(await sb.from("listes").select("*").order("nom"));
      },
      async insertDepense(d) {
        return ok(await sb.from("depenses").insert(d).select().single());
      },
      async updateDepense(id, patch) {
        return ok(await sb.from("depenses").update(patch).eq("id", id).select().single());
      },
      async deleteDepense(id) {
        ok(await sb.from("depenses").delete().eq("id", id));
      },
      async addListe(type, nom) {
        ok(await sb.from("listes").upsert({ type, nom }, { onConflict: "type,nom", ignoreDuplicates: true }));
      },
      async deleteListe(id) {
        ok(await sb.from("listes").delete().eq("id", id));
      },
      async uploadPhoto(blob, date) {
        const ext = blob.type === "application/pdf" ? "pdf" : "jpg";
        const path = `${(date || today()).slice(0, 7)}/${uid()}.${ext}`;
        ok(await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || "image/jpeg" }));
        return path;
      },
      async photoUrl(path) {
        return ok(await sb.storage.from(BUCKET).createSignedUrl(path, 3600)).signedUrl;
      },
      async removePhoto(path) {
        await sb.storage.from(BUCKET).remove([path]);
      },
    };
  }

  // ---------- Accès aux données : mode démo (navigateur) ----------
  function demoBackend() {
    const LS = "achats-demo-v1";
    const load = () => {
      let db = null;
      try { db = JSON.parse(localStorage.getItem(LS)); } catch { /* vide */ }
      if (!db) db = seedDemo();
      return db;
    };
    let db = load();
    const save = () => {
      try {
        localStorage.setItem(LS, JSON.stringify(db));
      } catch {
        toast("Stockage du navigateur plein (mode démo).");
      }
    };
    save();
    let nextId = Math.max(0, ...db.listes.map((l) => l.id)) + 1;
    return {
      reset() { localStorage.removeItem(LS); db = load(); save(); },
      async getUser() { return db.user || null; },
      async signIn(email) {
        db.user = { id: "demo", email, user_metadata: { nom: email.split("@")[0] } };
        save();
        return db.user;
      },
      async signOut() { db.user = null; save(); },
      async setName(nom) { db.user.user_metadata.nom = nom; save(); return db.user; },
      async loadDepenses() {
        return [...db.depenses].sort((a, b) => (b.date + b.cree_le).localeCompare(a.date + a.cree_le));
      },
      async loadListes() { return [...db.listes].sort((a, b) => a.nom.localeCompare(b.nom)); },
      async insertDepense(d) {
        const row = { id: uid(), cree_le: new Date().toISOString(), statut: "en_attente", ...d };
        db.depenses.push(row); save(); return row;
      },
      async updateDepense(id, patch) {
        const row = db.depenses.find((x) => x.id === id);
        Object.assign(row, patch); save(); return row;
      },
      async deleteDepense(id) { db.depenses = db.depenses.filter((x) => x.id !== id); save(); },
      async addListe(type, nom) {
        if (!db.listes.some((l) => l.type === type && l.nom === nom)) { db.listes.push({ id: nextId++, type, nom }); save(); }
      },
      async deleteListe(id) { db.listes = db.listes.filter((l) => l.id !== id); save(); },
      async uploadPhoto(blob) {
        const dataUrl = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
        const path = "demo/" + uid();
        db.photos[path] = dataUrl; save(); return path;
      },
      async photoUrl(path) { return db.photos[path] || ""; },
      async removePhoto(path) { delete db.photos[path]; save(); },
    };
  }

  function seedDemo() {
    const cats = ["Produits", "Plomberie", "Serrurerie et clés", "Électricité", "Entretien et nettoyage", "Fournitures", "Divers"];
    const pers = ["Jawad", "Karim", "Youssef", "Caisse"];
    const four = ["Marjane", "Quincaillerie Atlas", "Plombier Rachid", "Serrurier du centre", "Bricoma"];
    let id = 1;
    const listes = [
      ...cats.map((nom) => ({ id: id++, type: "categorie", nom })),
      ...pers.map((nom) => ({ id: id++, type: "personne", nom })),
      ...four.map((nom) => ({ id: id++, type: "fournisseur", nom })),
    ];
    const d = (offsetDays) => { const x = new Date(); x.setDate(x.getDate() - offsetDays); return x.toLocaleDateString("sv-SE"); };
    const rows = [
      [95, "Marjane", "Produit vaisselle 5 L", "Entretien et nettoyage", 2, 90, "facture", "Karim", "Jawad", true],
      [80, "Bricoma", "Ampoule LED 12 W", "Électricité", 10, 150, "facture", "Youssef", "Jawad", true],
      [70, "Serrurier du centre", "Double de clé", "Serrurerie et clés", 3, 60, "bon", "Karim", "Caisse", true],
      [60, "Marjane", "Produit vaisselle 5 L", "Entretien et nettoyage", 2, 96, "facture", "Karim", "Jawad", true],
      [45, "Plombier Rachid", "Réparation fuite lavabo", "Plomberie", 1, 350, "note", "Plombier Rachid", "Jawad", true],
      [40, "Quincaillerie Atlas", "Ampoule LED 12 W", "Électricité", 10, 130, "bon", "Youssef", "Caisse", true],
      [30, "Quincaillerie Atlas", "Produit vaisselle 5 L", "Entretien et nettoyage", 2, 88, "bon", "Youssef", "Caisse", true],
      [20, "Serrurier du centre", "Changement serrure porte arrière", "Serrurerie et clés", 1, 450, "facture", "Karim", "Jawad", true],
      [12, "Marjane", "Produit vaisselle 5 L", "Entretien et nettoyage", 2, 104, "facture", "Karim", "Caisse", true],
      [8, "Bricoma", "Ampoule LED 12 W", "Électricité", 10, 165, "facture", "Youssef", "Jawad", false],
      [3, "Serrurier du centre", "Double de clé", "Serrurerie et clés", 2, 50, "note", "Karim", "Jawad", false],
      [1, "Marjane", "Papier essuie-tout", "Fournitures", 6, 72, "facture", "Karim", "Caisse", false],
    ];
    const depenses = rows.map(([o, f, p, c, q, prix, j, eff, dem, val]) => ({
      id: uid(), date: d(o), fournisseur: f, produit: p, categorie: c, quantite: q, prix, justificatif: j,
      photo_path: null, note: j === "note" ? "Pas de bon, payé en espèces." : "", effectue_par: eff, demande_par: dem,
      statut: val ? "validee" : "en_attente", valide_par: val ? "Jawad" : null, valide_le: val ? new Date().toISOString() : null,
      cree_par: "Démo", cree_le: new Date(Date.now() - o * 864e5).toISOString(),
    }));
    return { user: null, listes, depenses, photos: {} };
  }

  const api = DEMO ? demoBackend() : supabaseBackend();

  // ---------- État ----------
  const S = {
    user: null,
    depenses: [],
    listes: [],
    filters: { q: "", du: "", au: "", categorie: "", fournisseur: "", statut: "", personne: "" },
    mois: monthOf(today()),
    prodQ: "",
  };
  const userName = () => (S.user && (S.user.user_metadata?.nom || (S.user.email || "").split("@")[0])) || "";
  const liste = (type) => S.listes.filter((l) => l.type === type).map((l) => l.nom);
  const uniq = (arr) => Array.from(new Set(arr.filter(Boolean).map((s) => s.trim()))).sort((a, b) => a.localeCompare(b, "fr"));
  const allFournisseurs = () => uniq([...liste("fournisseur"), ...S.depenses.map((d) => d.fournisseur)]);
  const allProduits = () => uniq(S.depenses.map((d) => d.produit));
  const allCategories = () => uniq([...liste("categorie"), ...S.depenses.map((d) => d.categorie)]);
  const allPersonnes = () => uniq([...liste("personne"), ...S.depenses.flatMap((d) => [d.effectue_par, d.demande_par])]);
  const datalist = (id, items) => `<datalist id="${id}">${items.map((v) => `<option value="${esc(v)}">`).join("")}</datalist>`;

  async function reload() {
    const [dep, lis] = await Promise.all([api.loadDepenses(), api.loadListes()]);
    S.depenses = dep.map((d) => ({ ...d, prix: num(d.prix), quantite: num(d.quantite) || 1 }));
    S.listes = lis;
  }

  // ---------- Démarrage et connexion ----------
  async function start() {
    $("#demo-banner").hidden = !DEMO;
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
    S.user = await api.getUser();
    if (!S.user) return showLogin();
    await enterApp();
  }

  function showLogin() {
    $("#app").hidden = true;
    $("#login").hidden = false;
    if (DEMO) {
      const f = $("#login-form");
      f.email.value = "jawad@demo";
      f.password.value = "demo";
    }
  }

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const err = $("#login-error");
    err.hidden = true;
    const btn = f.querySelector("button");
    btn.disabled = true;
    try {
      S.user = await api.signIn(f.email.value.trim(), f.password.value);
      await enterApp();
    } catch (ex) {
      err.textContent = "Connexion impossible : vérifie l'e-mail et le mot de passe.";
      err.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  async function enterApp() {
    $("#login").hidden = true;
    $("#app").hidden = false;
    try {
      await reload();
    } catch (ex) {
      toast("Erreur de chargement : " + (ex.message || ex), 5000);
    }
    if (!location.hash) location.hash = "#/tableau";
    route();
  }

  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "visible" && S.user && !isEditing()) {
      try { await reload(); route(); } catch { /* hors ligne */ }
    }
  });
  const isEditing = () => location.hash.startsWith("#/nouvelle") || location.hash.startsWith("#/modifier");

  // ---------- Routage ----------
  window.addEventListener("hashchange", route);
  function route() {
    if (!S.user) return;
    const [, name = "tableau", ...rest] = location.hash.split("/");
    const arg = rest.length ? decodeURIComponent(rest.join("/")) : "";
    $$("#tabs a").forEach((a) => {
      const r = a.dataset.route;
      a.classList.toggle("active", r === name || (r === "depenses" && name === "depense") || (r === "produits" && name === "produit"));
    });
    const view = $("#view");
    const views = { tableau: viewTableau, depenses: viewDepenses, depense: viewDetail, nouvelle: viewForm, modifier: viewForm, produits: viewProduits, produit: viewProduit, reglages: viewReglages };
    (views[name] || viewTableau)(view, arg);
    window.scrollTo(0, 0);
  }

  // ---------- Actions communes ----------
  async function valider(id) {
    await api.updateDepense(id, { statut: "validee", valide_par: userName(), valide_le: new Date().toISOString() });
    await reload();
    toast("Dépense validée");
  }

  function bindValidate(root) {
    $$("[data-valider]", root).forEach((b) =>
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        b.disabled = true;
        try { await valider(b.dataset.valider); route(); } catch (ex) { toast("Erreur : " + ex.message); b.disabled = false; }
      })
    );
    $$("[data-href]", root).forEach((tr) => tr.addEventListener("click", () => (location.hash = tr.dataset.href)));
  }

  const statutBadge = (d) => d.statut === "validee"
    ? `<span class="badge validee">Validée</span>`
    : `<span class="badge attente">En attente</span>`;

  function depensesTable(rows, { showValidate = true } = {}) {
    if (!rows.length) return `<p class="muted">Aucune dépense.</p>`;
    const vbtn = (d) => (showValidate && d.statut !== "validee" ? `<button class="btn small primary" data-valider="${esc(d.id)}">Valider</button>` : "");
    const table = `<div class="table-wrap responsive"><table>
      <thead><tr><th>Date</th><th>Produit</th><th>Fournisseur</th><th>Catégorie</th><th class="num">Prix</th><th>Effectué par</th><th>Justif.</th><th>Statut</th><th></th></tr></thead>
      <tbody>${rows.map((d) => `<tr class="clickable" data-href="#/depense/${esc(d.id)}">
        <td>${fmtDate(d.date)}</td>
        <td>${esc(d.produit)}${d.quantite !== 1 ? ` <span class="muted small">× ${esc(d.quantite)}</span>` : ""}</td>
        <td>${esc(d.fournisseur)}</td>
        <td>${esc(d.categorie)}</td>
        <td class="num">${fmt(d.prix)}</td>
        <td>${esc(d.effectue_par)}</td>
        <td><span class="badge just">${JUST[d.justificatif] || ""}</span></td>
        <td>${statutBadge(d)}</td>
        <td>${vbtn(d)}</td></tr>`).join("")}</tbody></table></div>`;
    const cards = `<div class="cards-list">${rows.map((d) => `<div class="item clickable" data-href="#/depense/${esc(d.id)}">
        <div class="l1"><span>${esc(d.produit)}${d.quantite !== 1 ? ` × ${esc(d.quantite)}` : ""}</span><span>${fmt(d.prix)}</span></div>
        <div class="l2">${fmtDate(d.date)} · ${esc(d.fournisseur)}${d.categorie ? " · " + esc(d.categorie) : ""}${d.effectue_par ? " · par " + esc(d.effectue_par) : ""}</div>
        <div class="l3">${statutBadge(d)} <span class="badge just">${JUST[d.justificatif] || ""}</span><span class="spacer"></span>${vbtn(d)}</div>
      </div>`).join("")}</div>`;
    return table + cards;
  }

  // Historique des prix unitaires : pour chaque achat, variation par rapport à l'achat précédent du même produit.
  function priceHistory(produitKey) {
    const rows = S.depenses.filter((d) => key(d.produit) === produitKey)
      .sort((a, b) => (a.date + a.cree_le).localeCompare(b.date + b.cree_le));
    let prev = null;
    const prevByF = {};
    return rows.map((d) => {
      const p = pu(d);
      const fk = key(d.fournisseur);
      const r = { d, pu: p, varPrev: prev != null ? pct(p, prev) : null, varF: prevByF[fk] != null ? pct(p, prevByF[fk]) : null };
      prev = p;
      prevByF[fk] = p;
      return r;
    });
  }

  // ---------- Vue : tableau de bord ----------
  function viewTableau(view) {
    const m = S.mois;
    const inM = S.depenses.filter((d) => monthOf(d.date) === m);
    const inPrev = S.depenses.filter((d) => monthOf(d.date) === prevMonth(m));
    const total = inM.reduce((s, d) => s + d.prix, 0);
    const totalPrev = inPrev.reduce((s, d) => s + d.prix, 0);
    const valide = inM.filter((d) => d.statut === "validee").reduce((s, d) => s + d.prix, 0);
    const pending = S.depenses.filter((d) => d.statut !== "validee");
    const pendingAmt = pending.reduce((s, d) => s + d.prix, 0);

    const group = (field) => {
      const g = {};
      inM.forEach((d) => { const k = d[field] || "Sans catégorie"; g[k] = (g[k] || 0) + d.prix; });
      return Object.entries(g).sort((a, b) => b[1] - a[1]);
    };
    const bars = (entries) => {
      const max = Math.max(1, ...entries.map((e) => e[1]));
      return entries.length ? entries.map(([k, v]) => `<div class="bar-row"><span>${esc(k)}</span><div class="bar"><span style="width:${(v / max) * 100}%"></span></div><span class="amt">${fmt(v)}</span></div>`).join("")
        : `<p class="muted">Aucune dépense ce mois-ci.</p>`;
    };

    // Hausses de prix récentes : dernier achat plus cher que le précédent du même produit.
    const hausses = [];
    uniq(S.depenses.map((d) => key(d.produit))).forEach((pk) => {
      const h = priceHistory(pk);
      const last = h[h.length - 1];
      if (last && last.varPrev != null && last.varPrev > 0.5) hausses.push(last);
    });
    hausses.sort((a, b) => b.d.date.localeCompare(a.d.date));

    const evo = totalPrev ? `<div class="sub ${total > totalPrev ? "up" : "down"}">${fmtPct(pct(total, totalPrev))} vs mois précédent</div>` : `<div class="sub">&nbsp;</div>`;

    view.innerHTML = `
      <div class="row" style="margin-bottom:1rem"><h1 style="margin:0">Tableau de bord</h1><span class="spacer"></span>
        <input type="month" id="mois" value="${esc(m)}" style="width:auto"></div>
      <div class="stats">
        <div class="stat"><div class="lbl">Total ${esc(monthLabel(m))}</div><div class="val">${fmt(total)}</div>${evo}</div>
        <div class="stat"><div class="lbl">Validé ce mois</div><div class="val">${fmt(valide)}</div><div class="sub">${inM.filter((d) => d.statut === "validee").length} dépense(s)</div></div>
        <div class="stat"><div class="lbl">En attente de validation</div><div class="val">${pending.length}</div><div class="sub">${fmt(pendingAmt)}, tous mois</div></div>
        <div class="stat"><div class="lbl">Nombre d'achats ce mois</div><div class="val">${inM.length}</div><div class="sub">&nbsp;</div></div>
      </div>
      <div class="two-col">
        <div class="card"><h2>Par catégorie</h2>${bars(group("categorie"))}</div>
        <div class="card"><h2>Par fournisseur</h2>${bars(group("fournisseur").slice(0, 8))}</div>
      </div>
      <div class="card"><div class="row"><h2 style="margin:0">À valider</h2><span class="spacer"></span><a href="#/depenses" id="voir-attente">Tout voir</a></div>
        <div style="margin-top:.75rem">${depensesTable(pending.slice(0, 10))}</div></div>
      <div class="card"><h2>Dernières hausses de prix</h2>
        ${hausses.length ? `<div class="table-wrap"><table><thead><tr><th>Produit</th><th>Date</th><th>Fournisseur</th><th class="num">Prix unitaire</th><th class="num">Variation</th></tr></thead><tbody>
        ${hausses.slice(0, 8).map((h) => `<tr class="clickable" data-href="#/produit/${encodeURIComponent(h.d.produit)}"><td>${esc(h.d.produit)}</td><td>${fmtDate(h.d.date)}</td><td>${esc(h.d.fournisseur)}</td><td class="num">${fmt(h.pu)}</td><td class="num up">${fmtPct(h.varPrev)}</td></tr>`).join("")}
        </tbody></table></div>` : `<p class="muted">Aucune hausse récente.</p>`}</div>`;

    $("#mois", view).addEventListener("change", (e) => { if (e.target.value) { S.mois = e.target.value; route(); } });
    $("#voir-attente", view).addEventListener("click", () => { S.filters = { ...S.filters, statut: "en_attente" }; });
    bindValidate(view);
  }

  // ---------- Vue : liste des dépenses ----------
  function filtered() {
    const f = S.filters;
    const q = key(f.q);
    return S.depenses.filter((d) =>
      (!q || [d.produit, d.fournisseur, d.note, d.categorie, d.effectue_par, d.demande_par].some((v) => key(v).includes(q))) &&
      (!f.du || d.date >= f.du) &&
      (!f.au || d.date <= f.au) &&
      (!f.categorie || d.categorie === f.categorie) &&
      (!f.fournisseur || d.fournisseur === f.fournisseur) &&
      (!f.statut || d.statut === f.statut) &&
      (!f.personne || d.effectue_par === f.personne || d.demande_par === f.personne)
    );
  }

  function viewDepenses(view) {
    const f = S.filters;
    const opt = (items, sel) => items.map((v) => `<option value="${esc(v)}" ${v === sel ? "selected" : ""}>${esc(v)}</option>`).join("");
    view.innerHTML = `
      <div class="row" style="margin-bottom:.75rem"><h1 style="margin:0">Dépenses</h1><span class="spacer"></span>
        <button class="btn" id="export">Exporter (Excel/CSV)</button></div>
      <div class="card">
        <div class="filters" id="filters">
          <input name="q" placeholder="Rechercher…" value="${esc(f.q)}">
          <label>Du<input type="date" name="du" value="${esc(f.du)}"></label>
          <label>Au<input type="date" name="au" value="${esc(f.au)}"></label>
          <select name="categorie"><option value="">Toutes catégories</option>${opt(allCategories(), f.categorie)}</select>
          <select name="fournisseur"><option value="">Tous fournisseurs</option>${opt(allFournisseurs(), f.fournisseur)}</select>
          <select name="statut"><option value="">Tous statuts</option>
            <option value="en_attente" ${f.statut === "en_attente" ? "selected" : ""}>En attente</option>
            <option value="validee" ${f.statut === "validee" ? "selected" : ""}>Validées</option></select>
          <select name="personne"><option value="">Toutes personnes</option>${opt(allPersonnes(), f.personne)}</select>
        </div>
        <div class="row"><span id="summary" class="muted"></span><span class="spacer"></span><button class="btn small" id="reset">Effacer les filtres</button></div>
      </div>
      <div id="list"></div>`;

    const draw = () => {
      const rows = filtered();
      $("#summary", view).textContent = `${rows.length} dépense(s), total ${fmt(rows.reduce((s, d) => s + d.prix, 0))}`;
      $("#list", view).innerHTML = depensesTable(rows);
      bindValidate($("#list", view));
    };
    $$("#filters input, #filters select", view).forEach((el) =>
      el.addEventListener(el.name === "q" ? "input" : "change", () => { S.filters[el.name] = el.value; draw(); })
    );
    $("#reset", view).addEventListener("click", () => { S.filters = { q: "", du: "", au: "", categorie: "", fournisseur: "", statut: "", personne: "" }; route(); });
    $("#export", view).addEventListener("click", () => exportCsv(filtered()));
    draw();
  }

  function exportCsv(rows) {
    const cols = [["date", "Date"], ["produit", "Produit"], ["fournisseur", "Fournisseur"], ["categorie", "Catégorie"], ["quantite", "Quantité"], ["prix", "Prix total"], ["pu", "Prix unitaire"], ["justificatif", "Justificatif"], ["note", "Note"], ["effectue_par", "Effectué par"], ["demande_par", "Demandé par"], ["statut", "Statut"], ["valide_par", "Validé par"], ["valide_le", "Validé le"]];
    const cell = (v) => {
      const s = String(v ?? "");
      return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const val = (d, c) => {
      if (c === "pu") return pu(d).toFixed(2).replace(".", ",");
      if (c === "prix") return num(d.prix).toFixed(2).replace(".", ",");
      if (c === "quantite") return String(d.quantite).replace(".", ",");
      if (c === "date") return fmtDate(d.date);
      if (c === "statut") return d.statut === "validee" ? "Validée" : "En attente";
      if (c === "justificatif") return JUST[d.justificatif] || "";
      if (c === "valide_le") return fmtDateTime(d.valide_le);
      return d[c];
    };
    const csv = "\ufeff" + [cols.map((c) => c[1]).join(";"), ...rows.map((d) => cols.map((c) => cell(val(d, c[0]))).join(";"))].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `depenses-${today()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- Vue : détail d'une dépense ----------
  function viewDetail(view, id) {
    const d = S.depenses.find((x) => x.id === id);
    if (!d) { view.innerHTML = `<p>Dépense introuvable. <a href="#/depenses">Retour</a></p>`; return; }
    const line = (lbl, v) => (v ? `<tr><th style="width:40%">${lbl}</th><td>${v}</td></tr>` : "");
    const attente = d.statut !== "validee";
    view.innerHTML = `
      <p><a href="#/depenses">← Dépenses</a></p>
      <div class="card">
        <div class="row"><h1 style="margin:0">${esc(d.produit)}</h1><span class="spacer"></span>${statutBadge(d)}</div>
        <table style="margin-top:.75rem">
          ${line("Date", fmtDate(d.date))}
          ${line("Fournisseur", esc(d.fournisseur))}
          ${line("Catégorie", esc(d.categorie))}
          ${line("Quantité", esc(d.quantite))}
          ${line("Prix total", fmt(d.prix))}
          ${d.quantite !== 1 ? line("Prix unitaire", fmt(pu(d))) : ""}
          ${line("Justificatif", JUST[d.justificatif])}
          ${line("Note", esc(d.note).replace(/\n/g, "<br>"))}
          ${line("Effectué par", esc(d.effectue_par))}
          ${line("Demandé par", esc(d.demande_par))}
          ${line("Saisi par", esc(d.cree_par) + (d.cree_le ? " le " + fmtDateTime(d.cree_le) : ""))}
          ${!attente ? line("Validé par", esc(d.valide_par) + (d.valide_le ? " le " + fmtDateTime(d.valide_le) : "")) : ""}
        </table>
        <div id="photo-zone" style="margin-top:.75rem"></div>
        <div class="row" style="margin-top:1rem">
          ${attente ? `<button class="btn primary" id="b-valider">Valider</button><a class="btn" href="#/modifier/${esc(d.id)}">Modifier</a>` : `<button class="btn" id="b-attente">Remettre en attente</button>`}
          <a class="btn" href="#/produit/${encodeURIComponent(d.produit)}">Historique du prix</a>
          <span class="spacer"></span>
          ${attente ? `<button class="btn danger" id="b-suppr">Supprimer</button>` : ""}
        </div>
      </div>`;

    if (d.photo_path) {
      api.photoUrl(d.photo_path).then((url) => {
        const z = $("#photo-zone", view);
        if (!z || !url) return;
        if (d.photo_path.endsWith(".pdf")) {
          z.innerHTML = `<a class="btn" target="_blank" rel="noopener" href="${esc(url)}">Ouvrir le PDF</a>`;
        } else {
          z.innerHTML = `<img class="photo-preview" style="cursor:zoom-in" alt="Justificatif" src="${esc(url)}">`;
          $("img", z).addEventListener("click", () => { $("#photo-full").src = url; $("#photo-dialog").showModal(); });
        }
      }).catch(() => {});
    }
    const act = async (fn, msg) => {
      try { await fn(); await reload(); toast(msg); route(); } catch (ex) { toast("Erreur : " + ex.message); }
    };
    $("#b-valider", view)?.addEventListener("click", () => act(() => api.updateDepense(d.id, { statut: "validee", valide_par: userName(), valide_le: new Date().toISOString() }), "Dépense validée"));
    $("#b-attente", view)?.addEventListener("click", () => act(() => api.updateDepense(d.id, { statut: "en_attente", valide_par: null, valide_le: null }), "Remise en attente"));
    const del = $("#b-suppr", view);
    del?.addEventListener("click", async () => {
      if (!del.dataset.confirm) { del.dataset.confirm = "1"; del.textContent = "Confirmer la suppression"; return; }
      try {
        await api.deleteDepense(d.id);
        if (d.photo_path) await api.removePhoto(d.photo_path).catch(() => {});
        await reload();
        toast("Dépense supprimée");
        location.hash = "#/depenses";
      } catch (ex) { toast("Erreur : " + ex.message); }
    });
  }
  $("#photo-close").addEventListener("click", () => $("#photo-dialog").close());

  // ---------- Vue : saisie / modification ----------
  function viewForm(view, id) {
    const d = id ? S.depenses.find((x) => x.id === id) : null;
    if (id && !d) { view.innerHTML = `<p>Dépense introuvable.</p>`; return; }
    if (d && d.statut === "validee") { location.hash = "#/depense/" + d.id; return; }
    const v = d || { date: today(), quantite: 1, justificatif: "facture", demande_par: "", effectue_par: "" };
    view.innerHTML = `
      <h1>${d ? "Modifier la dépense" : "Nouvelle dépense"}</h1>
      <form id="dep-form" class="card" novalidate>
        <div class="form-grid">
          <label class="full">Produit ou service *<input name="produit" list="dl-produits" required value="${esc(v.produit)}" placeholder="Ex. double de clé, réparation fuite…" autocomplete="off"></label>
          <div class="full small muted" id="hint"></div>
          <label>Fournisseur *<input name="fournisseur" list="dl-fournisseurs" required value="${esc(v.fournisseur)}" autocomplete="off"></label>
          <label>Catégorie<input name="categorie" list="dl-categories" value="${esc(v.categorie)}" autocomplete="off"></label>
          <label>Date *<input type="date" name="date" required value="${esc(v.date)}"></label>
          <label>Quantité<input type="number" name="quantite" min="0.001" step="any" inputmode="decimal" value="${esc(v.quantite)}"></label>
          <label>Prix total payé (DH) *<input type="number" name="prix" min="0" step="0.01" inputmode="decimal" required value="${v.prix != null ? esc(v.prix) : ""}"></label>
          <div></div>
          <label>Effectué par<input name="effectue_par" list="dl-personnes" value="${esc(v.effectue_par)}" placeholder="Qui est allé acheter" autocomplete="off"></label>
          <label>Demandé par<input name="demande_par" list="dl-personnes" value="${esc(v.demande_par)}" autocomplete="off"></label>
          <div class="full">
            <div class="small muted" style="font-weight:500;margin-bottom:.35rem">Justificatif *</div>
            <div class="choice">
              ${Object.entries({ facture: "Avec facture", bon: "Avec bon", note: "Sans bon (note)" }).map(([k, l]) =>
                `<label><input type="radio" name="justificatif" value="${k}" ${v.justificatif === k ? "checked" : ""}> ${l}</label>`).join("")}
            </div>
          </div>
          <div class="full" id="photo-block">
            <label><span id="photo-label">Photo de la facture *</span><input type="file" name="photo" accept="image/*,application/pdf"></label>
            <div id="photo-current" class="small muted"></div>
            <img id="photo-prev" class="photo-preview" alt="" hidden>
          </div>
          <label class="full"><span id="note-label">Note</span><textarea name="note" placeholder="Détails, raison de l'achat…">${esc(v.note)}</textarea></label>
        </div>
        <p id="form-error" class="error" hidden></p>
        <div class="row" style="margin-top:1rem">
          <button class="btn primary" type="submit">${d ? "Enregistrer" : "Enregistrer la dépense"}</button>
          <a class="btn" href="${d ? "#/depense/" + esc(d.id) : "#/depenses"}">Annuler</a>
        </div>
      </form>
      ${datalist("dl-produits", allProduits())}${datalist("dl-fournisseurs", allFournisseurs())}
      ${datalist("dl-categories", allCategories())}${datalist("dl-personnes", allPersonnes())}`;

    const f = $("#dep-form", view);
    let removeExisting = false;
    const syncJust = () => {
      const j = f.justificatif.value;
      $("#photo-block", view).hidden = j === "note";
      $("#photo-label", view).textContent = j === "bon" ? "Photo du bon *" : "Photo de la facture *";
      $("#note-label", view).textContent = j === "note" ? "Note * (ce qui a été acheté, pourquoi, comment payé)" : "Note";
    };
    $$("input[name=justificatif]", f).forEach((r) => r.addEventListener("change", syncJust));
    syncJust();
    if (d && d.photo_path) {
      $("#photo-current", view).innerHTML = `Une photo est déjà jointe. Choisis un fichier pour la remplacer.`;
    }
    f.photo.addEventListener("change", () => {
      const file = f.photo.files[0];
      const img = $("#photo-prev", view);
      if (file && file.type.startsWith("image/")) { img.src = URL.createObjectURL(file); img.hidden = false; } else img.hidden = true;
    });

    // Aide : dernier prix connu du produit et catégorie habituelle.
    const hint = () => {
      const pk = key(f.produit.value);
      const h = pk ? priceHistory(pk) : [];
      if (!h.length) { $("#hint", view).textContent = ""; return; }
      const byF = {};
      h.forEach((r) => (byF[r.d.fournisseur] = r));
      $("#hint", view).innerHTML = "Derniers prix unitaires : " + Object.values(byF)
        .map((r) => `${esc(r.d.fournisseur)} ${fmt(r.pu)} (${fmtDate(r.d.date)})`).join(" · ");
      if (!f.categorie.value) f.categorie.value = h[h.length - 1].d.categorie || "";
    };
    f.produit.addEventListener("change", hint);
    hint();

    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = $("#form-error", view);
      err.hidden = true;
      const j = f.justificatif.value;
      const file = f.photo.files[0];
      const data = {
        date: f.date.value,
        produit: f.produit.value.trim(),
        fournisseur: f.fournisseur.value.trim(),
        categorie: f.categorie.value.trim() || null,
        quantite: num(f.quantite.value) || 1,
        prix: num(f.prix.value),
        justificatif: j,
        note: f.note.value.trim() || null,
        effectue_par: f.effectue_par.value.trim() || null,
        demande_par: f.demande_par.value.trim() || null,
      };
      const problems = [];
      if (!data.produit) problems.push("le produit");
      if (!data.fournisseur) problems.push("le fournisseur");
      if (!data.date) problems.push("la date");
      if (f.prix.value === "" || data.prix < 0) problems.push("le prix");
      if (j !== "note" && !file && !(d && d.photo_path)) problems.push(j === "bon" ? "la photo du bon" : "la photo de la facture");
      if (j === "note" && !data.note) problems.push("la note");
      if (problems.length) { err.textContent = "Il manque " + problems.join(", ") + "."; err.hidden = false; return; }

      const btn = f.querySelector("button[type=submit]");
      btn.disabled = true;
      btn.textContent = "Enregistrement…";
      try {
        let oldPhoto = null;
        if (file) {
          data.photo_path = await api.uploadPhoto(await compressImage(file), data.date);
          if (d && d.photo_path) oldPhoto = d.photo_path;
        } else if (j === "note" && d && d.photo_path) {
          removeExisting = true;
          oldPhoto = d.photo_path;
          data.photo_path = null;
        }
        let saved;
        if (d) saved = await api.updateDepense(d.id, data);
        else saved = await api.insertDepense({ ...data, statut: "en_attente", cree_par: userName() });
        if (oldPhoto) await api.removePhoto(oldPhoto).catch(() => {});
        // Compléter les listes avec les nouveaux noms.
        const adds = [["fournisseur", data.fournisseur], ["categorie", data.categorie], ["personne", data.effectue_par], ["personne", data.demande_par]]
          .filter(([t, n]) => n && !liste(t).includes(n));
        await Promise.all(adds.map(([t, n]) => api.addListe(t, n).catch(() => {})));
        await reload();
        toast(d ? "Dépense modifiée" : "Dépense enregistrée, en attente de validation");
        location.hash = "#/depense/" + saved.id;
      } catch (ex) {
        err.textContent = "Erreur d'enregistrement : " + (ex.message || ex);
        err.hidden = false;
        btn.disabled = false;
        btn.textContent = d ? "Enregistrer" : "Enregistrer la dépense";
      }
    });
  }

  // ---------- Vue : produits et prix ----------
  function productSummaries() {
    const groups = {};
    S.depenses.forEach((d) => { const k = key(d.produit); (groups[k] = groups[k] || []).push(d); });
    return Object.keys(groups).map((k) => {
      const h = priceHistory(k);
      const last = h[h.length - 1];
      const pus = h.map((r) => r.pu);
      return { k, nom: last.d.produit, categorie: last.d.categorie, n: h.length, last, min: Math.min(...pus), max: Math.max(...pus), nbF: new Set(h.map((r) => key(r.d.fournisseur))).size };
    }).sort((a, b) => b.last.d.date.localeCompare(a.last.d.date));
  }

  function viewProduits(view) {
    view.innerHTML = `
      <h1>Prix par produit</h1>
      <div class="card"><input id="pq" placeholder="Rechercher un produit…" value="${esc(S.prodQ)}"></div>
      <div id="plist"></div>`;
    const draw = () => {
      const q = key(S.prodQ);
      const rows = productSummaries().filter((p) => !q || p.k.includes(q) || key(p.categorie).includes(q));
      const varCell = (v) => (v == null ? `<span class="muted">-</span>` : `<span class="${v > 0.5 ? "up" : v < -0.5 ? "down" : "muted"}">${fmtPct(v)}</span>`);
      $("#plist", view).innerHTML = !rows.length ? `<p class="muted">Aucun produit.</p>` : `
        <div class="table-wrap responsive"><table><thead><tr><th>Produit</th><th>Catégorie</th><th class="num">Achats</th><th>Dernier fournisseur</th><th class="num">Dernier prix unitaire</th><th class="num">Variation</th><th class="num">Min / Max</th></tr></thead><tbody>
        ${rows.map((p) => `<tr class="clickable" data-href="#/produit/${encodeURIComponent(p.nom)}"><td>${esc(p.nom)}</td><td>${esc(p.categorie)}</td><td class="num">${p.n}</td><td>${esc(p.last.d.fournisseur)}</td><td class="num">${fmt(p.last.pu)}</td><td class="num">${varCell(p.last.varPrev)}</td><td class="num">${fmt(p.min)} / ${fmt(p.max)}</td></tr>`).join("")}
        </tbody></table></div>
        <div class="cards-list">${rows.map((p) => `<div class="item clickable" data-href="#/produit/${encodeURIComponent(p.nom)}">
          <div class="l1"><span>${esc(p.nom)}</span><span>${fmt(p.last.pu)}</span></div>
          <div class="l2">${p.n} achat(s) · dernier chez ${esc(p.last.d.fournisseur)} le ${fmtDate(p.last.d.date)} · ${varCell(p.last.varPrev)}</div></div>`).join("")}</div>`;
      bindValidate($("#plist", view));
    };
    $("#pq", view).addEventListener("input", (e) => { S.prodQ = e.target.value; draw(); });
    draw();
  }

  function viewProduit(view, nom) {
    const h = priceHistory(key(nom));
    if (!h.length) { view.innerHTML = `<p>Aucun achat pour ce produit. <a href="#/produits">Retour</a></p>`; return; }
    const byF = {};
    h.forEach((r) => { const k = r.d.fournisseur; (byF[k] = byF[k] || []).push(r); });
    const fs = Object.entries(byF).map(([f, rs]) => ({ f, rs, last: rs[rs.length - 1], min: Math.min(...rs.map((r) => r.pu)), max: Math.max(...rs.map((r) => r.pu)) }))
      .sort((a, b) => a.last.pu - b.last.pu);
    const varCell = (v) => (v == null ? `<span class="muted">-</span>` : `<span class="${v > 0.5 ? "up" : v < -0.5 ? "down" : "muted"}">${fmtPct(v)}</span>`);
    view.innerHTML = `
      <p><a href="#/produits">← Prix par produit</a></p>
      <h1>${esc(h[h.length - 1].d.produit)}</h1>
      <div class="card"><h2>Par fournisseur</h2><div class="table-wrap"><table>
        <thead><tr><th>Fournisseur</th><th class="num">Achats</th><th class="num">Dernier prix unitaire</th><th>Dernier achat</th><th class="num">Min</th><th class="num">Max</th></tr></thead>
        <tbody>${fs.map((x, i) => `<tr><td>${esc(x.f)}${i === 0 && fs.length > 1 ? ` <span class="badge validee">le moins cher</span>` : ""}</td><td class="num">${x.rs.length}</td><td class="num">${fmt(x.last.pu)}</td><td>${fmtDate(x.last.d.date)}</td><td class="num">${fmt(x.min)}</td><td class="num">${fmt(x.max)}</td></tr>`).join("")}</tbody>
      </table></div></div>
      <div class="card"><h2>Historique des achats</h2><div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Fournisseur</th><th class="num">Qté</th><th class="num">Prix total</th><th class="num">Prix unitaire</th><th class="num">vs achat précédent</th><th class="num">vs même fournisseur</th></tr></thead>
        <tbody>${[...h].reverse().map((r) => `<tr class="clickable" data-href="#/depense/${esc(r.d.id)}"><td>${fmtDate(r.d.date)}</td><td>${esc(r.d.fournisseur)}</td><td class="num">${esc(r.d.quantite)}</td><td class="num">${fmt(r.d.prix)}</td><td class="num">${fmt(r.pu)}</td><td class="num">${varCell(r.varPrev)}</td><td class="num">${varCell(r.varF)}</td></tr>`).join("")}</tbody>
      </table></div></div>`;
    bindValidate(view);
  }

  // ---------- Vue : réglages ----------
  function viewReglages(view) {
    const section = (type, titre) => `
      <div class="card"><h2>${titre}</h2>
        <div class="chips">${S.listes.filter((l) => l.type === type).map((l) => `<span class="chip">${esc(l.nom)}<button title="Retirer" data-del="${esc(l.id)}">×</button></span>`).join("") || `<span class="muted">Liste vide.</span>`}</div>
        <form class="row" data-add="${type}"><input name="nom" placeholder="Ajouter…" style="flex:1;min-width:160px" required><button class="btn" type="submit">Ajouter</button></form>
      </div>`;
    view.innerHTML = `
      <h1>Réglages</h1>
      <div class="card"><h2>Mon profil</h2>
        <p class="muted small">Connecté avec ${esc(S.user.email)}. Ce nom apparaît sur les dépenses que tu saisis et valides.</p>
        <form class="row" id="name-form"><input name="nom" value="${esc(userName())}" style="flex:1;min-width:160px" required><button class="btn" type="submit">Enregistrer</button></form>
      </div>
      ${section("personne", "Personnes (effectué par / demandé par)")}
      ${section("categorie", "Catégories")}
      ${section("fournisseur", "Fournisseurs")}
      <div class="card row">
        <button class="btn" id="logout">Se déconnecter</button>
        ${DEMO ? `<button class="btn danger" id="demo-reset">Réinitialiser la démo</button>` : ""}
      </div>
      <p class="muted small">Retirer un nom d'une liste ne modifie pas les dépenses déjà saisies.</p>`;

    $("#name-form", view).addEventListener("submit", async (e) => {
      e.preventDefault();
      try { S.user = await api.setName(e.target.nom.value.trim()); toast("Nom enregistré"); } catch (ex) { toast("Erreur : " + ex.message); }
    });
    $$("form[data-add]", view).forEach((fm) => fm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const nom = fm.nom.value.trim();
      if (!nom) return;
      try { await api.addListe(fm.dataset.add, nom); await reload(); route(); } catch (ex) { toast("Erreur : " + ex.message); }
    }));
    $$("[data-del]", view).forEach((b) => b.addEventListener("click", async () => {
      try { await api.deleteListe(Number(b.dataset.del)); await reload(); route(); } catch (ex) { toast("Erreur : " + ex.message); }
    }));
    $("#logout", view).addEventListener("click", async () => { await api.signOut(); S.user = null; location.hash = ""; showLogin(); });
    $("#demo-reset", view)?.addEventListener("click", async () => { api.reset(); S.user = await api.getUser(); if (!S.user) return showLogin(); await reload(); route(); });
  }

  start().catch((ex) => {
    document.body.insertAdjacentHTML("afterbegin", `<p class="error" style="padding:1rem">Erreur au démarrage : ${esc(ex.message || ex)}</p>`);
  });
})();
