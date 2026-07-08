const fmtEUR = (n) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(Math.round(n)) + " €";
const fmtPct = (n) => (isFinite(n) ? n.toFixed(2).replace(".", ",") + " %" : "—");

const $ = (id) => document.getElementById(id);

/* ============================================================
   PERSISTANCE — sauvegarde automatique des saisies (localStorage)
   ============================================================ */
const STORAGE_KEY = "tri-credit-inputs-v1";
const INPUT_IDS = [
  "prix", "frais", "appreciation",
  "apport", "taux", "assurance", "dureeCredit",
  "loyer", "croissanceLoyer", "taxe", "croissanceTaxe", "travaux", "croissanceTravaux",
  "anneeSortie", "fraisSortie", "tauxAlt",
];

function saveInputs() {
  const data = {};
  INPUT_IDS.forEach((id) => {
    const el = $(id);
    if (el) data[id] = el.value;
  });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    // localStorage indisponible (navigation privée, quota…) : on ignore silencieusement
  }
  flashSavedBadge();
}

function loadInputs() {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch (e) {
    data = null;
  }
  if (!data) return;
  INPUT_IDS.forEach((id) => {
    const el = $(id);
    if (el && data[id] !== undefined && data[id] !== "") {
      el.value = data[id];
    }
  });
}

function resetInputs() {
  if (!confirm("Réinitialiser tous les champs à leurs valeurs par défaut ?")) return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {}
  location.reload();
}

let savedBadgeTimeout = null;
function flashSavedBadge() {
  const el = $("savedBadge");
  if (!el) return;
  el.classList.add("saved-badge--visible");
  clearTimeout(savedBadgeTimeout);
  savedBadgeTimeout = setTimeout(() => el.classList.remove("saved-badge--visible"), 1200);
}

function readParams() {
  return {
    prix: +$("prix").value,
    fraisPct: +$("frais").value,
    apport: +$("apport").value,
    tauxCredit: +$("taux").value,
    assurancePct: +$("assurance").value,
    dureeCredit: +$("dureeCredit").value,
    loyerMensuel: +$("loyer").value,
    croissanceLoyerPct: +$("croissanceLoyer").value,
    taxeAnnuelle: +$("taxe").value,
    croissanceTaxePct: +$("croissanceTaxe").value,
    travauxAnnuels: +$("travaux").value,
    croissanceTravauxPct: +$("croissanceTravaux").value,
    appreciationPct: +$("appreciation").value,
    anneeSortie: +$("anneeSortie").value,
    fraisSortiePct: +$("fraisSortie").value,
    tauxActualisation: +$("tauxAlt").value,
  };
}

function verdictBadge(ok, textOk, textKo) {
  const span = document.createElement("span");
  span.className = "badge " + (ok ? "badge--ok" : "badge--ko");
  span.textContent = ok ? textOk : textKo;
  return span;
}

function render() {
  const p = readParams();
  const res = computeScenario(p);

  // --- Résumé haut de page ---
  $("coutEntree").textContent = fmtEUR(res.coutTotalEntree);
  $("montantEmprunte").textContent = fmtEUR(res.montantEmprunte);
  $("mensualite").textContent = fmtEUR(res.amort.payment) + " / mois";

  $("triValue").textContent = res.tri !== null ? fmtPct(res.tri * 100) : "n/c";
  $("vanValue").textContent = fmtEUR(res.van);

  const triBadgeHost = $("triBadge");
  triBadgeHost.innerHTML = "";
  const triFavorable = res.tri !== null && res.tri * 100 > p.tauxActualisation;
  triBadgeHost.appendChild(
    verdictBadge(triFavorable, "Rentable vs placement alternatif", "Moins rentable que le placement")
  );

  $("patrimoineProprietaire").textContent = fmtEUR(res.patrimoineFinalProprietaire);
  $("patrimoineLocataire").textContent = fmtEUR(res.patrimoineFinalLocataire);
  const ecartHost = $("ecartBadge");
  ecartHost.innerHTML = "";
  const buyWins = res.ecartPatrimoine > 0;
  ecartHost.appendChild(
    verdictBadge(buyWins, "Achat gagnant de " + fmtEUR(Math.abs(res.ecartPatrimoine)), "Location+placement gagnant de " + fmtEUR(Math.abs(res.ecartPatrimoine)))
  );

  // --- Explication dynamique du résultat ---
  const explain = $("explainText");
  if (triFavorable) {
    explain.textContent =
      "Le TRI (" +
      fmtPct(res.tri * 100) +
      ") dépasse le taux de placement alternatif (" +
      fmtPct(p.tauxActualisation) +
      ") : sur " +
      p.anneeSortie +
      " ans, le crédit s'éteint avant la sortie, si bien que la fin de période profite pleinement de la valorisation sans plus aucun coût de financement.";
  } else {
    explain.textContent =
      "Le TRI (" +
      (res.tri !== null ? fmtPct(res.tri * 100) : "n/c") +
      ") est inférieur au taux de placement alternatif (" +
      fmtPct(p.tauxActualisation) +
      ") : la valorisation espérée et le loyer évité ne suffisent pas à compenser le coût cumulé du crédit, des charges et des frais sur cette durée.";
  }

  renderTable(res, p);
  renderChart(res, p);
  renderSensitivity(p);
}

function renderSensitivity(p) {
  const base = p.appreciationPct;
  // construit une grille autour de l'hypothèse choisie, plus 0 % en référence basse
  const raw = [0, 0.5, 1, base, 1.5, 2, 3].map((v) => Math.round(v * 10) / 10);
  const scenarios = [...new Set(raw)].sort((a, b) => a - b);

  const results = computeSensitivity(p, scenarios);
  const tbody = $("sensitivityBody");
  tbody.innerHTML = "";
  results.forEach((r) => {
    const tr = document.createElement("tr");
    if (r.isBase) tr.classList.add("row--base");
    tr.innerHTML = `
      <td>${fmtPct(r.appreciationPct)}${r.isBase ? " <span class='tag-base'>hypothèse retenue</span>" : ""}</td>
      <td>${r.tri !== null ? fmtPct(r.tri * 100) : "n/c"}</td>
      <td>${fmtEUR(r.van)}</td>
      <td>${fmtEUR(r.patrimoineFinalProprietaire)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function renderTable(res, p) {
  const tbody = $("tableBody");
  tbody.innerHTML = "";
  res.rows.forEach((row) => {
    const tr = document.createElement("tr");
    if (row.year === p.dureeCredit) tr.classList.add("row--creditEnd");
    if (row.year === p.anneeSortie) tr.classList.add("row--exit");
    tr.innerHTML = `
      <td>${row.year}</td>
      <td>${row.entreeEmprunt ? fmtEUR(row.entreeEmprunt) : "—"}</td>
      <td>${row.sortieAcquisition ? fmtEUR(row.sortieAcquisition) : "—"}</td>
      <td>${row.entreeLoyer ? fmtEUR(row.entreeLoyer) : "—"}</td>
      <td>${row.sortieTaxe ? fmtEUR(row.sortieTaxe) : "—"}</td>
      <td>${row.sortieTravaux ? fmtEUR(row.sortieTravaux) : "—"}</td>
      <td>${row.sortieDette ? fmtEUR(row.sortieDette) : "—"}</td>
      <td>${row.valeurTerminale ? fmtEUR(row.valeurTerminale) : "—"}</td>
      <td>${row.sortieFraisVente ? fmtEUR(row.sortieFraisVente) : "—"}</td>
      <td>${row.sortieSoldeRestant ? fmtEUR(row.sortieSoldeRestant) : "—"}</td>
      <td class="cell--strong">${fmtEUR(row.fluxNet)}</td>
      <td>${fmtEUR(row.fluxActualise)}</td>
      <td class="cell--strong">${fmtEUR(row.cumulActualise)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function renderChart(res, p) {
  const svg = $("chartSvg");
  svg.innerHTML = "";
  const W = svg.viewBox.baseVal.width || 900;
  const H = svg.viewBox.baseVal.height || 340;
  const padL = 60,
    padR = 20,
    padT = 20,
    padB = 30;

  const rows = res.rows;
  const maxY = Math.max(...rows.map((r) => Math.max(r.patrimoineProprietaire, r.patrimoineLocataire))) * 1.08;
  const n = rows.length;

  const xFor = (i) => padL + (i / (n - 1)) * (W - padL - padR);
  const yFor = (v) => H - padB - (v / maxY) * (H - padT - padB);

  // grille horizontale
  for (let g = 0; g <= 4; g++) {
    const val = (maxY / 4) * g;
    const y = yFor(val);
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", padL);
    line.setAttribute("x2", W - padR);
    line.setAttribute("y1", y);
    line.setAttribute("y2", y);
    line.setAttribute("class", "grid-line");
    svg.appendChild(line);

    const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
    label.setAttribute("x", padL - 8);
    label.setAttribute("y", y + 4);
    label.setAttribute("class", "axis-label");
    label.setAttribute("text-anchor", "end");
    label.textContent = Math.round(val / 1000) + "k";
    svg.appendChild(label);
  }

  // ligne fin de crédit
  if (p.dureeCredit <= p.anneeSortie) {
    const xEnd = xFor(p.dureeCredit);
    const vline = document.createElementNS("http://www.w3.org/2000/svg", "line");
    vline.setAttribute("x1", xEnd);
    vline.setAttribute("x2", xEnd);
    vline.setAttribute("y1", padT);
    vline.setAttribute("y2", H - padB);
    vline.setAttribute("class", "credit-end-line");
    svg.appendChild(vline);

    const vlabel = document.createElementNS("http://www.w3.org/2000/svg", "text");
    vlabel.setAttribute("x", xEnd + 4);
    vlabel.setAttribute("y", padT + 12);
    vlabel.setAttribute("class", "axis-label axis-label--accent");
    vlabel.textContent = "fin du crédit";
    svg.appendChild(vlabel);
  }

  function buildPath(key) {
    return rows.map((r, i) => `${i === 0 ? "M" : "L"} ${xFor(i)} ${yFor(r[key])}`).join(" ");
  }

  const pathOwner = document.createElementNS("http://www.w3.org/2000/svg", "path");
  pathOwner.setAttribute("d", buildPath("patrimoineProprietaire"));
  pathOwner.setAttribute("class", "line line--owner");
  svg.appendChild(pathOwner);

  const pathRenter = document.createElementNS("http://www.w3.org/2000/svg", "path");
  pathRenter.setAttribute("d", buildPath("patrimoineLocataire"));
  pathRenter.setAttribute("class", "line line--renter");
  svg.appendChild(pathRenter);

  // axe X (années clés)
  const maxYear = rows[rows.length - 1].year;
  [0, Math.round(maxYear / 2), maxYear].forEach((yr) => {
    const i = yr; // rows[0] = année 0
    const x = xFor(i);
    const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
    label.setAttribute("x", x);
    label.setAttribute("y", H - 8);
    label.setAttribute("class", "axis-label");
    label.setAttribute("text-anchor", "middle");
    label.textContent = "an " + yr;
    svg.appendChild(label);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  loadInputs();

  document.querySelectorAll("input").forEach((inp) =>
    inp.addEventListener("input", () => {
      saveInputs();
      render();
    })
  );

  const resetBtn = $("resetInputs");
  if (resetBtn) resetBtn.addEventListener("click", resetInputs);

  render();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
});
