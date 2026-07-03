/* ============================================================
   MOTEUR DE CALCUL — Crédit immobilier, TRI/VAN vs test naïf
   ============================================================ */

/**
 * Construit le tableau d'amortissement annuel d'un prêt classique
 * (mensualité constante, méthode française).
 */
function buildAmortization(principal, annualRatePct, insuranceRatePct, years) {
  const r = annualRatePct / 100 / 12;
  const nMonths = Math.round(years * 12);
  const insMonthly = (insuranceRatePct / 100 / 12) * principal; // assurance sur capital initial (méthode courante)

  let payment;
  if (r === 0) {
    payment = principal / nMonths;
  } else {
    payment = (principal * r) / (1 - Math.pow(1 + r, -nMonths));
  }

  let balance = principal;
  const monthly = [];
  for (let m = 1; m <= nMonths; m++) {
    const interest = balance * r;
    let capital = payment - interest;
    if (capital > balance) capital = balance;
    balance = Math.max(0, balance - capital);
    monthly.push({ month: m, interest, capital, insurance: insMonthly, balance });
  }

  // Agrégation annuelle
  const annual = [];
  const totalYears = Math.ceil(nMonths / 12);
  for (let y = 1; y <= totalYears; y++) {
    const slice = monthly.slice((y - 1) * 12, y * 12);
    const interestPaid = slice.reduce((s, x) => s + x.interest, 0);
    const capitalPaid = slice.reduce((s, x) => s + x.capital, 0);
    const insurancePaid = slice.reduce((s, x) => s + x.insurance, 0);
    const balanceEnd = slice.length ? slice[slice.length - 1].balance : 0;
    annual.push({
      year: y,
      interestPaid,
      capitalPaid,
      insurancePaid,
      debtService: interestPaid + capitalPaid,
      totalPaid: interestPaid + capitalPaid + insurancePaid,
      balanceEnd,
    });
  }
  return { monthly, annual, payment, nMonths };
}

/** Valeur du bien à l'année t (appréciation composée) */
function propertyValue(priceAchat, appreciationPct, t) {
  return priceAchat * Math.pow(1 + appreciationPct / 100, t);
}

/** VAN pour un taux donné */
function npv(rate, cashflows) {
  return cashflows.reduce((sum, cf, t) => sum + cf / Math.pow(1 + rate, t), 0);
}

/** TRI par bissection (les cashflows changent de signe une seule fois normalement) */
function irr(cashflows) {
  let lo = -0.99,
    hi = 5.0;
  let fLo = npv(lo, cashflows);
  let fHi = npv(hi, cashflows);
  if (isNaN(fLo) || isNaN(fHi)) return null;
  if (fLo * fHi > 0) {
    // pas de racine évidente dans l'intervalle : recherche élargie
    hi = 20;
    fHi = npv(hi, cashflows);
    if (fLo * fHi > 0) return null;
  }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid, cashflows);
    if (Math.abs(fMid) < 1e-6) return mid;
    if (fLo * fMid < 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

/**
 * Fait varier le taux de valorisation annuel et recalcule TRI/VAN/patrimoine
 * pour chaque scénario, afin de montrer à quel point le résultat dépend de
 * cette hypothèse unique.
 */
function computeSensitivity(baseParams, appreciationScenarios) {
  return appreciationScenarios.map((appreciationPct) => {
    const res = computeScenario({ ...baseParams, appreciationPct });
    return {
      appreciationPct,
      tri: res.tri,
      van: res.van,
      patrimoineFinalProprietaire: res.patrimoineFinalProprietaire,
      isBase: appreciationPct === baseParams.appreciationPct,
    };
  });
}

/**
 * Calcule un DCF (discounted cash flow) complet de l'opération : entrées et
 * sorties explicites année par année, valeur terminale à la date de sortie
 * choisie (au taux de valorisation choisi), puis actualisation.
 *
 * params = {
 *   prix, fraisPct,
 *   apport, tauxCredit, assurancePct, dureeCredit,
 *   loyerMensuel, croissanceLoyerPct,
 *   taxeAnnuelle, croissanceTaxePct,
 *   travauxAnnuels, croissanceTravauxPct,
 *   appreciationPct, anneeSortie,
 *   tauxActualisation
 * }
 */
function computeScenario(p) {
  const coutTotalEntree = p.prix * (1 + p.fraisPct / 100);
  const montantEmprunte = Math.max(0, coutTotalEntree - p.apport);

  const amort = buildAmortization(montantEmprunte, p.tauxCredit, p.assurancePct, p.dureeCredit);

  const N = p.anneeSortie;
  const rAlt = p.tauxActualisation / 100;
  const loyerAnnuelInitial = p.loyerMensuel * 12;

  // --- Ligne t = 0 : acquisition financée par emprunt + apport ---
  const rows = [
    {
      year: 0,
      entreeEmprunt: montantEmprunte,
      sortieAcquisition: -coutTotalEntree,
      entreeLoyer: 0,
      sortieTaxe: 0,
      sortieTravaux: 0,
      sortieDette: 0,
      valeurTerminale: 0,
      sortieSoldeRestant: 0,
      sortieFraisVente: 0,
      fluxNet: montantEmprunte - coutTotalEntree, // = -apport
      valeurBien: p.prix,
      balanceEnd: montantEmprunte,
      patrimoineProprietaire: p.prix - montantEmprunte,
      patrimoineLocataire: p.apport,
    },
  ];

  const cashflows = [rows[0].fluxNet];

  // Portefeuille "location + placement" (référence pédagogique)
  let portefeuilleLocataire = p.apport;

  for (let t = 1; t <= N; t++) {
    const amortYear = t <= amort.annual.length ? amort.annual[t - 1] : null;
    const sortieDette = amortYear ? -(amortYear.debtService + amortYear.insurancePaid) : 0;
    const balanceEnd = amortYear ? amortYear.balanceEnd : 0;

    const entreeLoyer = loyerAnnuelInitial * Math.pow(1 + p.croissanceLoyerPct / 100, t - 1);
    const sortieTaxe = -p.taxeAnnuelle * Math.pow(1 + p.croissanceTaxePct / 100, t - 1);
    const sortieTravaux = -p.travauxAnnuels * Math.pow(1 + p.croissanceTravauxPct / 100, t - 1);

    const valeurBien = propertyValue(p.prix, p.appreciationPct, t);

    let valeurTerminale = 0;
    let sortieSoldeRestant = 0;
    let sortieFraisVente = 0;
    if (t === N) {
      valeurTerminale = valeurBien;
      sortieSoldeRestant = -balanceEnd;
      sortieFraisVente = -valeurBien * (p.fraisSortiePct / 100);
    }

    const fluxNet =
      entreeLoyer + sortieTaxe + sortieTravaux + sortieDette + valeurTerminale + sortieSoldeRestant + sortieFraisVente;
    cashflows.push(fluxNet);

    // --- Scénario location + placement (référence) ---
    portefeuilleLocataire *= 1 + rAlt;
    const depenseProprietaire = -sortieTaxe - sortieTravaux - sortieDette;
    const depenseLocataire = entreeLoyer;
    const surplusInvesti = depenseProprietaire - depenseLocataire;
    portefeuilleLocataire += surplusInvesti;
    if (portefeuilleLocataire < 0) portefeuilleLocataire = 0;

    rows.push({
      year: t,
      entreeEmprunt: 0,
      sortieAcquisition: 0,
      entreeLoyer,
      sortieTaxe,
      sortieTravaux,
      sortieDette,
      valeurTerminale,
      sortieSoldeRestant,
      sortieFraisVente,
      fluxNet,
      valeurBien,
      balanceEnd,
      patrimoineProprietaire: valeurBien - balanceEnd + (t === N ? sortieFraisVente : 0),
      patrimoineLocataire: portefeuilleLocataire,
    });
  }

  // --- Actualisation ligne par ligne (table DCF) ---
  let cumulActualise = 0;
  rows.forEach((row) => {
    const facteur = 1 / Math.pow(1 + rAlt, row.year);
    row.fluxActualise = row.fluxNet * facteur;
    cumulActualise += row.fluxActualise;
    row.cumulActualise = cumulActualise;
  });

  const tri = irr(cashflows);
  const van = npv(rAlt, cashflows);

  const lastRow = rows[rows.length - 1];
  const patrimoineFinalProprietaire = lastRow.valeurBien - lastRow.balanceEnd + lastRow.sortieFraisVente;
  const patrimoineFinalLocataire = lastRow.patrimoineLocataire;

  return {
    coutTotalEntree,
    montantEmprunte,
    amort,
    rows,
    cashflows,
    tri,
    van,
    patrimoineFinalProprietaire,
    patrimoineFinalLocataire,
    ecartPatrimoine: patrimoineFinalProprietaire - patrimoineFinalLocataire,
  };
}
