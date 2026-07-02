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
 * Calcule le scénario complet achat vs location sur la durée choisie.
 * params = {
 *   prix, fraisPct, apport, tauxCredit, assurancePct, dureeCredit,
 *   loyerMensuel, chargesAnnuelles, appreciationPct, dureeDetention,
 *   tauxActualisation
 * }
 */
function computeScenario(p) {
  const coutTotalEntree = p.prix * (1 + p.fraisPct / 100);
  const montantEmprunte = Math.max(0, coutTotalEntree - p.apport);

  const amort = buildAmortization(montantEmprunte, p.tauxCredit, p.assurancePct, p.dureeCredit);

  const N = p.dureeDetention;
  const rows = [];
  const cashflowsAchat = [-p.apport];
  const naiveTest = [];

  // Portefeuille "location + placement"
  let portefeuilleLocataire = p.apport; // investi dès le départ au taux alternatif
  const rAlt = p.tauxActualisation / 100;
  const loyerAnnuel = p.loyerMensuel * 12;

  for (let t = 1; t <= N; t++) {
    const amortYear = t <= amort.annual.length ? amort.annual[t - 1] : null;
    const debtService = amortYear ? amortYear.debtService + amortYear.insurancePaid : 0;
    const balanceEnd = amortYear ? amortYear.balanceEnd : 0;

    const valeurBien = propertyValue(p.prix, p.appreciationPct, t);
    const valeurBienPrec = propertyValue(p.prix, p.appreciationPct, t - 1);
    const plusValueAnnee = valeurBien - valeurBienPrec;

    // --- Flux réel du propriétaire (hors vente) ---
    const gainUsageBrut = loyerAnnuel - p.chargesAnnuelles;
    let cfAnnuel = gainUsageBrut - debtService;

    // --- Vente en dernière année ---
    let produitVente = 0;
    if (t === N) {
      produitVente = valeurBien - balanceEnd;
      cfAnnuel += produitVente;
    }
    cashflowsAchat.push(cfAnnuel);

    // --- Test naïf façon article : rendement annuel vs coût du crédit ---
    const rendementUsagePct = (gainUsageBrut / coutTotalEntree) * 100;
    const rendementTotalPct = ((gainUsageBrut + plusValueAnnee) / coutTotalEntree) * 100;
    naiveTest.push({
      year: t,
      rendementUsagePct,
      rendementTotalPct,
      coutCreditPct: p.tauxCredit,
      verdictNaif: rendementTotalPct > p.tauxCredit ? "favorable" : "défavorable",
    });

    // --- Scénario location + placement ---
    portefeuilleLocataire *= 1 + rAlt;
    const depenseProprietaire = p.chargesAnnuelles + debtService;
    const depenseLocataire = loyerAnnuel;
    const surplusInvesti = depenseProprietaire - depenseLocataire; // >0 si propriétaire paie plus cette année-là
    portefeuilleLocataire += surplusInvesti;
    if (portefeuilleLocataire < 0) portefeuilleLocataire = 0;

    rows.push({
      year: t,
      interestPaid: amortYear ? amortYear.interestPaid : 0,
      capitalPaid: amortYear ? amortYear.capitalPaid : 0,
      debtService,
      balanceEnd,
      valeurBien,
      plusValueAnnee,
      gainUsageNet: gainUsageBrut - debtService,
      cfAnnuel,
      produitVente,
      patrimoineProprietaire: valeurBien - balanceEnd,
      patrimoineLocataire: portefeuilleLocataire,
    });
  }

  const tri = irr(cashflowsAchat);
  const van = npv(rAlt, cashflowsAchat);

  const patrimoineFinalProprietaire = rows[rows.length - 1].patrimoineProprietaire;
  const patrimoineFinalLocataire = rows[rows.length - 1].patrimoineLocataire;

  // Test naïf "moyen article" : moyenne du rendement total sur les 1res années du crédit (comme dans l'exemple du magazine, calculé année 1)
  const naifAnnee1 = naiveTest[0];

  return {
    coutTotalEntree,
    montantEmprunte,
    amort,
    rows,
    cashflowsAchat,
    naiveTest,
    naifAnnee1,
    tri,
    van,
    patrimoineFinalProprietaire,
    patrimoineFinalLocataire,
    ecartPatrimoine: patrimoineFinalProprietaire - patrimoineFinalLocataire,
  };
}
