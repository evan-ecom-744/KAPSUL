import type { Option } from "./types";

export const VAT_OPTIONS: Option[] = [
  { value: "20", label: "20 %" },
  { value: "10", label: "10 %" },
  { value: "5.5", label: "5,5 %" },
  { value: "2.1", label: "2,1 %" },
  { value: "0", label: "0 %" },
];

export const UNIT_OPTIONS: Option[] = [
  { value: "u", label: "unité" },
  { value: "kg", label: "kg" },
  { value: "g", label: "g" },
  { value: "l", label: "litre" },
  { value: "h", label: "heure" },
  { value: "j", label: "jour" },
  { value: "m", label: "mètre" },
  { value: "m2", label: "m²" },
  { value: "lot", label: "lot" },
  { value: "forfait", label: "forfait" },
  { value: "mois", label: "mois" },
];

export const PAYMENT_METHODS: Option[] = [
  { value: "virement", label: "Virement" },
  { value: "carte", label: "Carte bancaire" },
  { value: "cheque", label: "Chèque" },
  { value: "especes", label: "Espèces" },
  { value: "prelevement", label: "Prélèvement" },
];

export const PAYMENT_TERMS: Option[] = [
  { value: "0", label: "Comptant" },
  { value: "15", label: "15 jours" },
  { value: "30", label: "30 jours" },
  { value: "45", label: "45 jours" },
  { value: "60", label: "60 jours" },
];

export const PRIORITY: Option[] = [
  { value: "basse", label: "Basse", tone: "muted" },
  { value: "normale", label: "Normale", tone: "info" },
  { value: "haute", label: "Haute", tone: "warning" },
  { value: "urgente", label: "Urgente", tone: "danger" },
];

export const CASH_CATEGORIES: Option[] = [
  { value: "vente", label: "Vente" },
  { value: "achat", label: "Achat fournisseur" },
  { value: "salaire", label: "Salaires" },
  { value: "charges_sociales", label: "Charges sociales" },
  { value: "loyer", label: "Loyer" },
  { value: "energie", label: "Énergie" },
  { value: "impots", label: "Impôts & taxes" },
  { value: "tva", label: "TVA" },
  { value: "banque", label: "Frais bancaires" },
  { value: "note_frais", label: "Note de frais" },
  { value: "apport", label: "Apport / capital" },
  { value: "emprunt", label: "Emprunt" },
  { value: "autre", label: "Autre" },
];

export const EXPENSE_CATEGORIES: Option[] = [
  { value: "601", label: "Matières premières" },
  { value: "607", label: "Marchandises" },
  { value: "604", label: "Sous-traitance" },
  { value: "6061", label: "Énergie & eau" },
  { value: "6064", label: "Fournitures administratives" },
  { value: "613", label: "Loyers" },
  { value: "615", label: "Entretien & réparations" },
  { value: "616", label: "Assurances" },
  { value: "622", label: "Honoraires" },
  { value: "623", label: "Publicité" },
  { value: "624", label: "Transport" },
  { value: "626", label: "Télécom & internet" },
  { value: "628", label: "Divers" },
];

export const NATURE_OPTIONS: Option[] = [
  { value: "LB", label: "Livraison de biens" },
  { value: "PS", label: "Prestation de services" },
  { value: "LBPS", label: "Mixte (biens + services)" },
];
