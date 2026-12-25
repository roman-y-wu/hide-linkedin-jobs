// Fork: whether a job title is written in French only, for the "Hide
// French-only jobs" setting. Titles are too short for a language detector, so
// this looks for French job words. Hiding an English or bilingual job is worse
// than missing a French one: any English word in the title keeps the job.
const isFrenchOnlyTitle = (() => {
  const toWords = (list) => new Set(list.trim().split(/\s+/));

  // Words are compared without accents. Words that both languages use in
  // titles (agent, chef, senior, data, marketing, consultant) are in no list.
  const englishWords = toWords(`
    the of and for with to in on at by from our we you your is are as or an
    ambassador accountant accounts accounting actuary administrator admin advisor adviser
    analyst analytics apprentice architect associate attendant attorney
    banker bartender bilingual bookkeeper broker brokerage business buyer
    call care caregiver carpenter cashier chargehand childhood clinician casual chief clerk coach
    cook coordinator copywriter counsel counselor counsellor courier crew
    custodian customer daycare dental dentist desk developer development
    director dispatcher doctor drafter driver early editor educator electrician
    electronics employee engineer engineering english estate estimator event examiner executive
    fellow field foreman french front graduate guard hairstylist
    handyman head health help helper home host hostess hourly housekeeper
    human hygienist inspector instructor insurance intern internship
    investment investments janitor job jobs keyholder kitchen lab labor
    laborer labour labourer lawyer lead leader learning legal machinist
    manager mechanic member merchandiser millwright model
    nanny night nurse office officer operator optician optometrist outside
    painter paralegal partner people pharmacist
    physician planner plumber porter processor
    producer professor programmer project projects quality real realtor
    receptionist registered recruiter remote rental rep representative research researcher
    resident resources retail risk roofer sales salesperson scientist seamstress seasonal
    secretary security shift skilled software specialist staff store
    strategist student summer supervisor supply surveyor talent tax teacher
    team tech time technician technologist teller tester therapist tour trades trainee trainer
    translator truck tutor underwriter volunteer waiter waitress warehouse
    warehouseman welder work worker writer
  `);
  // -ing, -ist, -yst, -er ... are English endings, bar a few loan words
  const englishEnding =
    /(?:ing|ist|yst|ity|ness|ship|ary|ory|ery|ator|itor|isor|ctor|eer|man|men|person|[^i]er)$/;
  const sharedWords = toWords(`
    marketing coaching leasing merchandising branding consulting trading
    boulanger boucher conseiller horloger menager usager laser designer super
    leger foyer plancher etranger berger potager examen hiver
  `);

  // French job words that are not also English words
  const frenchJobs = toWords(`
    acheteuse adjoint adjointe administrateur apprenti apprentie
    architecte avocat avocate boucher bouchere boulanger boulangere briqueteur
    caissier caissiere cariste camionneur charpentier comptable
    conseiller conseillere contremaitre contremaitresse courtier courtiere couturiere cuisinier
    cuisiniere debosseleur delegue deleguee ebeniste educateur enseignant
    enseignante ergotherapeute etudiant etudiante gerant gerante gestionnaire
    huissier infirmier infirmiere intervenant intervenante jardinier
    journalier journaliere magasinier magasiniere manutentionnaire medecin
    menuisier notaire ouvrier ouvriere palefrenier peintre patissiere
    physiotherapeute plombier prepose preposee prevente psychoeducateur
    psychologue representant representante responsable scientifique secretaire
    stagiaire surintendant surintendante
    surveillant surveillante technologue tolier tuyauteur veterinaire
  `);
  // développeur, vendeuse, coordonnatrice, technicien, analyste
  const frenchEnding = /(?:eur|euse|trice|cien|cienne|iste|yste)$/;
  const loanWords = toWords(`
    chauffeur entrepreneur intrapreneur restaurateur masseur masseuse amateur
    connoisseur lucien raconteur auteur grandeur monsieur liqueur provocateur
    chartreuse beatrice artiste modiste baptiste pasteur
  `);
  // Words both languages use for a job, in a phrase only French has. Kitchens
  // use "chef de partie" and "chef de cuisine" in English too.
  const frenchPhrase = new RegExp(
    "(?<![a-z])(?:" +
      "(?:agente?|assistante?|associee?|consultante?|chargee?|aide|stage|chauffeur|concierge|experte?|equipiere?|commis) " +
      "(?:(?:de|du|des|en|aux?|a la)(?![a-z])|(?:d|a l)')" +
      "|cheff?e? (?:d'|du |des |de (?!partie|cuisine|rang))" +
      "|agente? (?:administrati(?:f|ve)|immobili(?:er|ere))|commis comptable" +
      "|aide[- ](?:familiale|menagere)" +
      "|president(?:e)?,? (?:aux |des |du |ressources|finances|ventes|affaires|developpement)" +
      ")",
  );

  // Enough for a part of a title to pass as French, not to make it French
  const looksFrench =
    /(?<![a-z])(?:de|du|des|en|aux?|la|le|les|et|pour|commis|stage|temps|jour|soir|nuit|hiver|ete|automne|printemps|poste|presidente?)(?![a-z])|(?<![a-z])[dl]'/;

  // A part that is only a place, a kind of contract or a short name (SAP, RH)
  // says nothing about the language
  const neutralWords = toWords(`
    canada quebec montreal laval gatineau longueuil sherbrooke levis saguenay
    brossard terrebonne repentigny drummondville granby toronto ottawa
    permanent permanente temporaire contrat contractuel contractuelle
    occasionnel occasionnelle saisonnier saisonniere hybride teletravail
    junior senior principal chsld clsc ciusss cisss
  `);
  const isNeutral = (part) =>
    (part.match(/[a-z]+/g) ?? []).every(
      (word) => word.length <= 3 || neutralWords.has(word),
    );

  // Two layouts repeat the title or add a badge label to it
  const normalize = (title) =>
    title
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/œ/g, "oe")
      .replace(/[’ʼ]/g, "'")
      .replace(/\bwith verification\b/g, " ")
      // Used as they are in French titles
      .replace(/\b(?:full|front|back)[- ]?(?:stack|end)\b/g, " ")
      // technicien(ne), conseiller·ère, ingénieur.e
      .replace(/(?<=[a-z])(?:\((?:e|ne|re|ere|iere|trice|euse|se)\)|[·•.](?:e|ne|re|ere|trice|euse)(?![a-z]))/g, "")
      .replace(/\s+/g, " ")
      .trim();

  const singular = (word) => word.replace(/s$/, "");
  const isEnglish = (word) => {
    if (englishWords.has(word) || englishWords.has(singular(word))) return true;
    return (
      englishEnding.test(singular(word)) && !sharedWords.has(singular(word))
    );
  };
  const isFrenchJob = (word) =>
    frenchJobs.has(singular(word)) ||
    (frenchEnding.test(singular(word)) && !loanWords.has(singular(word)));

  return (title) => {
    const text = normalize(title ?? "");
    const words = text.match(/[a-z]+/g) ?? [];
    // Titles that name both languages are for a bilingual job
    if (words.some((word) => /^(?:bilingue|anglais)/.test(word))) return false;
    if (words.some(isEnglish)) return false;
    const isFrench = (part) =>
      (part.match(/[a-z]+/g) ?? []).some(isFrenchJob) || frenchPhrase.test(part);
    if (!isFrench(text)) return false;
    // "Nanny / Éducatrice": no list has every English word, so all parts of the
    // title have to look French as well. After a comma only the start does:
    // "Directeur, Ressources humaines".
    const accented = new Set(
      (title.match(/[\p{L}\p{M}]+/gu) ?? [])
        .filter((word) => /\p{M}/u.test(word.normalize("NFD")))
        .map(normalize),
    );
    const hasAccent = (part) =>
      (part.match(/[a-z]+/g) ?? []).some((word) => accented.has(word));
    const parts = text.split(/[/|()]| [-–—] /);
    return [text.split(/[/|,(]| [-–—] /)[0], ...parts].every(
      (part) =>
        isFrench(part) ||
        looksFrench.test(part) ||
        hasAccent(part) ||
        isNeutral(part),
    );
  };
})();
