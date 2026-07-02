const fmtEUR = (n) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(Math.round(n)) + " €";
const fmtPct = (n) => (isFinite(n) ? n.toFixed(2).replace(".", ",") + " %" : "—");

const $ = (id) => document.getElementById(id);

function readParams() {
  return {
    prix: +$("prix").value,
    fraisPct: +$("frais").value,
    apport: +$("apport").value,
    tauxCredit: +$("taux").value,
    assurancePct: +$("assurance").value,
    dureeCredit: +$("dureeCredit").value,
    loyerMensuel: +$("loyer").value,
    chargesAnnuelles: +$("charges").value,
    appreciationPct: +$("appreciation").value,
    dureeDetention: +$("dureeDetention").value,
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
  if (p.dureeCredit > p.dureeDetention) {
    // on autorise, le crédit peut dépasser la détention (revente avant la fin) -> ok mathématiquement
  }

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

  const naif = res.naifAnnee1;
  $("naifRendement").textContent = fmtPct(naif.rendementTotalPct);
  $("naifTaux").textContent = fmtPct(naif.coutCreditPct);
  const naifBadgeHost = $("naifBadge");
  naifBadgeHost.innerHTML = "";
  const naifFavorable = naif.rendementTotalPct > naif.coutCreditPct;
  naifBadgeHost.appendChild(verdictBadge(naifFavorable, "« Opération favorable » (test 1 an)", "« Opération défavorable » (test 1 an)"));

  $("patrimoineProprietaire").textContent = fmtEUR(res.patrimoineFinalProprietaire);
  $("patrimoineLocataire").textContent = fmtEUR(res.patrimoineFinalLocataire);
  const ecartHost = $("ecartBadge");
  ecartHost.innerHTML = "";
  const buyWins = res.ecartPatrimoine > 0;
  ecartHost.appendChild(
    verdictBadge(buyWins, "Achat gagnant de " + fmtEUR(Math.abs(res.ecartPatrimoine)), "Location+placement gagnant de " + fmtEUR(Math.abs(res.ecartPatrimoine)))
  );

  // --- Explication dynamique du décalage naïf / TRI ---
  const explain = $("explainText");
  if (naifFavorable === triFavorable) {
    explain.textContent =
      "Ici, le test annuel simplifié et le TRI multi-année pointent dans la même direction.";
  } else if (!naifFavorable && triFavorable) {
    explain.textContent =
      "Le test à un an juge l'opération défavorable (le rendement de l'année 1 ne couvre pas encore le coût du crédit), mais le TRI sur " +
      p.dureeDetention +
      " ans est favorable : une fois le crédit soldé, le bien continue de se valoriser sans plus aucun coût de financement, ce qui compense largement les premières années.";
  } else {
    explain.textContent =
      "Le test à un an paraît favorable, mais le TRI sur la durée complète est inférieur au placement alternatif : la valorisation espérée ne suffit pas à compenser le coût cumulé du crédit et les frais sur toute la période.";
  }

  renderTable(res, p);
  renderChart(res, p);
}

function renderTable(res, p) {
  const tbody = $("tableBody");
  tbody.innerHTML = "";
  res.rows.forEach((row) => {
    const tr = document.createElement("tr");
    if (row.year === p.dureeCredit) tr.classList.add("row--creditEnd");
    tr.innerHTML = `
      <td>${row.year}</td>
      <td>${fmtEUR(row.interestPaid)}</td>
      <td>${fmtEUR(row.capitalPaid)}</td>
      <td>${fmtEUR(row.balanceEnd)}</td>
      <td>${fmtEUR(row.valeurBien)}</td>
      <td>${fmtEUR(row.gainUsageNet)}</td>
      <td>${fmtEUR(row.patrimoineProprietaire)}</td>
      <td>${fmtEUR(row.patrimoineLocataire)}</td>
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
  if (p.dureeCredit <= n) {
    const xEnd = xFor(p.dureeCredit - 1);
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
  [1, Math.round(n / 2), n].forEach((yr) => {
    const i = yr - 1;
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
  document.querySelectorAll("input").forEach((inp) => inp.addEventListener("input", render));
  render();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
});
