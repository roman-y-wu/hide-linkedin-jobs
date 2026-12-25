// Every third title of each list was held out: the word lists were tuned on
// the others only, before the held-out titles were run for the first time.
import assert from "node:assert/strict";
import test from "node:test";
import { loadContent } from "./helpers/index.js";

const { isFrenchOnlyTitle } = loadContent(
  ["modules/language.js"],
  ["isFrenchOnlyTitle"],
);

const french = [
  "Analyste financier",
  "Comptable",
  "Chef de projet",
  "Conseiller senior",
  "Développeur senior",
  "Avocat",
  "Électricien",
  "Superviseur",
  "Réceptionniste",
  "Professeur",
  "Préposé aux bénéficiaires",
  "Directeur, Ressources humaines",
  "Infirmière clinicienne",
  "Agent de sécurité",
  "Agente administrative - temps plein",
  "Adjointe administrative",
  "Technicien(ne) informatique",
  "Commis comptable",
  "Développeur Full Stack",
  "Développeuse Java",
  "Ingénieur(e) logiciel",
  "Conseillère en vente",
  "Caissier - temps partiel",
  "Cuisinier(ère)",
  "Gestionnaire de comptes",
  "Chargé de projet",
  "Chargée de compte",
  "Vice-président, Ressources humaines",
  "Journalier de production",
  "Opérateur de machinerie",
  "Mécanicien de véhicules lourds",
  "Représentant des ventes",
  "Coordonnatrice marketing",
  "Stagiaire en finance",
  "Stage en comptabilité - été 2027",
  "Éducatrice à l'enfance",
  "Spécialiste en approvisionnement",
  "Architecte de solutions",
  "Vérificateur interne",
  "Manutentionnaire de nuit",
  "Aide-cuisinier",
  "Travailleur social",
  "Pharmacienne",
  "Gérant de magasin",
  "Assistant de recherche",
  "Consultant en gestion",
  "Chauffeur de camion",
  "Magasinier",
  "Analyste d'affaires principal",
  "Courtier en assurance de dommages",
  "Secrétaire juridique",
  "Scientifique de données",
  "Responsable des communications",
  "Expert en sinistres",
  "Enseignant au primaire",
  "Chef d'équipe, entrepôt",
];

const notFrenchOnly = [
  "Service Desk Agent",
  "Concierge",
  "Customer Service Agent - Agent service à la clientèle",
  "Bilingual Teller / Caissier bilingue",
  "Banker (de novo)",
  "Data Analyst",
  "Financial Analyst / Analyste financier",
  "Software Engineer",
  "Chef de Partie",
  "Sous Chef",
  "Maître d'",
  "Executive Chef",
  "Chef de Cuisine",
  "Commis Chef",
  "Principal Consultant",
  "Assistant Manager",
  "Agent",
  "Senior Consultant, Finance",
  "Barista",
  "Chauffeur",
  "Masseuse",
  "Entrepreneur in Residence",
  "Sommelier",
  "Cashier / Caissier",
  "Cook - Cuisinier",
  "Analyste de données / Data Analyst",
  "Développeur logiciel - Software Developer",
  "Welder/Soudeur",
  "Journalier / General Labourer",
  "Charge Nurse",
  "French Teacher",
  "Bilingual Customer Service Representative (French/English)",
  "Conseiller bilingue, service à la clientèle",
  "Research Assistant, Centre de recherche du CHUM",
  "Nurse Clinician - CIUSSS du Centre-Sud",
  "Store Associate, Place Versailles",
  "Director, Ressources humaines",
  "Pharmacist",
  "Receptionist / Réceptionniste",
  "Account Executive - Québec",
  "Project Coordinator, Pont de l'Île-d'Orléans",
  "Technical Support Specialist",
  "Marketing Intern",
  "Actuary",
  "Data Scientist",
  "Security Guard | Agent de sécurité",
  "Courier",
  "Au Pair",
  "Art Director, Cirque du Soleil",
  "Product Designer",
  "Office Administrator / Adjoint administratif",
  "Client Advisor, Hermès de Paris",
  "Quantitative Researcher",
  "Forklift Operator - Cariste",
  "VP Finance",
  "Machine Learning Lead",
  "",
];

// Written after the word lists, scored once: 23/24 and 28/28
const secondFrench = [
  "Commis d'entrepôt", "Conseiller(ère) aux ventes", "Ébéniste", "Aide-mécanicien",
  "Directrice générale", "Adjoint·e à la direction", "Peintre en bâtiment", "Coiffeur",
  "Préposée à l'accueil", "Agent d'administration", "Soudeur-monteur", "Dessinateur en structure",
  "Chef cuisinier", "Couvreur", "Planificateur financier", "Hygiéniste dentaire",
  "Associé aux ventes", "Répartiteur", "Technologue en radiologie", "Plongeur",
  "Tuteur en mathématiques", "Chercheur postdoctoral", "Serveuse", "Conducteur de chariot élévateur",
];
const secondNotFrenchOnly = [
  "Line Cook", "Team Member - Montréal", "Registered Massage Therapist", "Conseiller / Advisor",
  "Esthetician", "Lifeguard", "Au Bon Pain Shift Lead", "Maintenance Mechanic, Usine de Laval",
  "Architecte Cloud / Cloud Architect", "Notary", "Paramedic", "Chef de Partie - Restaurant Le Boeuf",
  "Beauty Advisor, L'Oréal", "Editor-in-chief", "Pâtissier / Pastry Chef", "Saucier",
  "Controller", "Bilingual Agent, Service à la clientèle", "Florist / Fleuriste", "UX Designer",
  "Accountant - Groupe Conseil des Affaires", "Quality Inspector (Contrôleur qualité)", "Machine Operator / Opérateur de machine", "Dentist",
  "Surveyor / Arpenteur", "Program Analyst, Ministère de la Santé", "Senior Associate, Audit", "Stage Manager",
];

// Bilingual titles whose English half is not in the word lists. The first run
// wrongly hid 9 of the first 38; after the rule about the parts of a title, a
// new set of 30 (from "Babysitter" on) had 2 wrong. Both sets pass now.
const bilingualPairs = [
  "Nanny / Éducatrice", "Clinician / Clinicien", "Lab Tech / Technicien de laboratoire", "Paramedic / Ambulancier paramédical", "Chargehand / Contremaître", "Valet / Voiturier",
  "Guide / Animateur", "Captain | Capitaine", "Electronics Tech - Électronicien", "Greeter - Préposé à l'accueil", "Handyman/Homme à tout faire", "HR Generalist (Généraliste RH)",
  "Payroll Officer - Agent de paie", "Rental Agent / Agent de location", "Sales Associate - Lucien Market", "Architect", "Porter - Hôtel Le Germain", "Senior Agent, Affaires publiques",
  "Tax Preparer / Préparateur d'impôts", "Dishwasher - Plongeur", "Seamstress / Couturière", "Conductor, Orchestre de la Montérégie", "Cloud Expert", "Stage Hand", "Brand Ambassador - Représentant de marque",
  "Merchandiser / Marchandiseur", "Kinesiologist", "Head Chef de cuisine", "Assistant Chef", "Kids Animator (Animateur)", "Cleaning Crew / Préposé à l'entretien", "Order Picker/Préparateur de commandes",
  "Property Admin / Gestionnaire immobilier", "Tour Guide (Québec City)", "Dog Groomer / Toiletteur", "Pharmacy Tech / Assistant-technique en pharmacie", "Scrum Master", "Key Account Manager, Produits laitiers",
  "Babysitter - Gardienne", "Caretaker / Concierge d'immeuble", "Line Lead - Chef d'équipe", "Groundskeeper (Préposé à l'entretien)", "Bookseller / Libraire", "Usher - Placier",
  "Steward / Agent de bord", "Flight Attendant - Agent de bord", "Deckhand / Matelot", "Glazier / Vitrier", "Baker / Boulanger", "Butcher - Boucher",
  "Optician / Opticien", "Physiotherapist - Physiothérapeute", "Janitorial Agent / Agent d'entretien", "Claims Adjuster, Expert en sinistres", "Vendeur - Seller", "Technicien - Lab Assistant",
  "Agent de bord / Cabin Crew", "Comptable / Bookkeeping Clerk", "Éducatrice - Daycare Educator", "Mécanicien - Heavy Duty Mechanic", "Conseiller / Consultant", "Superviseur - Shift Supervisor",
  "Commis Waiter", "Commis Pastry", "Stage en Provence Tour Guide", "Agent, Service en français", "Actuarial Analyst (Analyste en actuariat)", "Pilot / Pilote",
];
const thirdFrench = [
  "Vendeur / Vendeuse", "Commis/Caissier", "Technicien de laboratoire", "Conseiller en sécurité financière", "Agent aux ventes", "Inspecteur en bâtiment", "Stage hiver 2027 - Développeur", "Directeur général", "Coordonnateur des opérations", "Médecin de famille", "Préposé(e) au service à la clientèle", "Vendeur-conseil", "Éducateur spécialisé", "Débosseleur", "Boucher", "Contrôleur financier", "Acheteur junior", "Chargé(e) de projets",
];

for (const heldOut of [false, true]) {
  const part = (titles) =>
    titles.filter((title, index) => (index % 3 === 2) === heldOut);
  const name = heldOut ? "held-out" : "tuning";
  test(`${name} French titles are recognised`, () => {
    assert.deepEqual(part(french).filter((t) => !isFrenchOnlyTitle(t)), []);
  });
  test(`${name} English and bilingual titles are never hidden`, () => {
    assert.deepEqual(part(notFrenchOnly).filter(isFrenchOnlyTitle), []);
  });
}

test("second batch of titles", () => {
  assert.deepEqual(secondFrench.filter((t) => !isFrenchOnlyTitle(t)), []);
  assert.deepEqual(secondNotFrenchOnly.filter(isFrenchOnlyTitle), []);
});

test("bilingual titles with rarer English words stay visible", () => {
  assert.deepEqual(bilingualPairs.filter(isFrenchOnlyTitle), []);
  assert.deepEqual(thirdFrench.filter((t) => !isFrenchOnlyTitle(t)), []);
});

test("titles from the review", () => {
  const bilingual = [
    "Adjointe administrative - Administrative Assistant",
    "Conseiller RH - HR Consultant",
    "Adjoint administratif/Administrative Assistant",
    "Adjointe administrative (Administrative Assistant)",
    "Conseiller principal, SAP - Senior SAP Consultant",
    "Technicien informatique - IT Support",
    "Courtier - Real Estate Agent",
    "Commis de cuisine - Kitchen Assistant",
    "Maintenance Manager",
    "Stock Clerk / Commis de stock",
  ];
  const onlyFrench = [
    "Technicien de maintenance",
    "Technicien en maintenance industrielle",
    "Mécanicien de maintenance",
    "Directeur de la maintenance",
    "Commis de stock",
    "Conseiller en design intérieur",
    "Agent immobilier",
    "Analyste - Fiscalité",
    "Infirmière (CHSLD) - Laval",
    "Conseiller SAP - Permanent",
  ];
  assert.deepEqual(bilingual.filter(isFrenchOnlyTitle), []);
  assert.deepEqual(onlyFrench.filter((t) => !isFrenchOnlyTitle(t)), []);
});

test("LinkedIn's repeated and labelled titles read the same", () => {
  assert.equal(isFrenchOnlyTitle("Comptable\n  Comptable with verification"), true);
  assert.equal(isFrenchOnlyTitle("Accountant\n Accountant with verification"), false);
  assert.equal(isFrenchOnlyTitle("Pre\u0301pose\u0301 a\u0300 l’entretien"), true);
});
