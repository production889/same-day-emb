/**
 * San Bernardino County's daily fictitious business name (FBN) report: reading the CSV, combining the
 * rows of one filing, picking likely customers by keyword, and working out an owner's first name.
 *
 * The CSV comes from an email, so it is untrusted data. Nothing here throws on bad input: odd rows are
 * counted and left out.
 */

/** Every lead status. "new" is a filing nobody has sorted yet. */
export const LEAD_STATUSES = ["new", "picked", "skipped", "approved", "mailed", "failed", "do_not_mail"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export interface FbnOwner {
  name: string;
  street: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
}

export interface FbnFiling {
  fileNumber: string;
  filingType: string | null;
  documentType: string;
  /** Every business name on the filing, in the order the report lists them. */
  businessNames: string[];
  street: string;
  city: string;
  state: string;
  zip: string;
  /** County code: ID individual, CO corporation, LC LLC, CP co-partners, and so on. */
  businessType: string | null;
  /** YYYY-MM-DD, or null when the date is missing or unreadable. */
  recordingDate: string | null;
  owners: FbnOwner[];
}

export interface FbnReport {
  filings: FbnFiling[];
  /** Filings left out because they are abandonments (FBNAB). */
  abandonments: number;
  /** Rows left out because a required part was missing or unreadable. */
  badRows: number;
}

/** The most rows one report may have. A real day is a few dozen. */
export const MAX_REPORT_ROWS = 5000;
const MAX_FIELD = 300;

/** Splits CSV text into rows of fields. Handles quotes, doubled quotes, commas and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (rows.length > MAX_REPORT_ROWS) break;
    } else field += char;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

/**
 * Tidies one field: control characters out, runs of spaces to one, trimmed, length capped. The county's
 * file shows an apostrophe as the replacement character ("GREGORY\uFFFDS"); between letters it becomes "'".
 */
export function cleanField(value: string | undefined): string {
  return (value ?? "")
    .replace(/(?<=\p{L})\uFFFD(?=\p{L})/gu, "'")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u0000-\u001F\u007F\uFFFD]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_FIELD);
}

const COLUMNS = {
  fileNumber: "file number",
  filingType: "filing type",
  documentType: "document type",
  businessName: "business names",
  street: "business address (street)",
  city: "business address (city)",
  state: "business address (state)",
  zip: "business address (zip)",
  businessType: "business type",
  recordingDate: "recording date",
  ownerName: "registrant name",
  ownerStreet: "registrant address (street)",
  ownerCity: "registrant address (city)",
  ownerState: "registrant address (state)",
  ownerZip: "registrant address (zip)",
} as const;

/** "12/18/2026" to "2026-12-18". */
function isoDate(value: string): string | null {
  const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const [month, day, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Reads the county's CSV. Returns null when the header is not the FBN report's. */
export function readFbnReport(text: string): FbnReport | null {
  const rows = parseCsv(text);
  const header = (rows[0] ?? []).map((cell) => cleanField(cell).toLowerCase());
  const position = Object.fromEntries(Object.entries(COLUMNS).map(([key, name]) => [key, header.indexOf(name)])) as Record<keyof typeof COLUMNS, number>;
  if (position.fileNumber < 0 || position.documentType < 0 || position.businessName < 0 || position.street < 0 || position.city < 0 || position.zip < 0) return null;

  const byFile = new Map<string, FbnFiling>();
  const abandoned = new Set<string>();
  let badRows = 0;
  for (const cells of rows.slice(1)) {
    const get = (key: keyof typeof COLUMNS) => (position[key] >= 0 ? cleanField(cells[position[key]]) : "");
    const fileNumber = get("fileNumber").toUpperCase();
    if (!/^[A-Z0-9-]{4,40}$/.test(fileNumber)) {
      badRows += 1;
      continue;
    }
    const documentType = get("documentType").toUpperCase();
    if (documentType === "FBNAB") {
      abandoned.add(fileNumber);
      continue;
    }
    const businessName = get("businessName");
    const street = get("street");
    const city = get("city");
    const zip = get("zip").replace(/\s/g, "");
    if (!businessName || !street || !city || !/^\d{5}(-?\d{4})?$/.test(zip)) {
      badRows += 1;
      continue;
    }
    let filing = byFile.get(fileNumber);
    if (!filing) {
      filing = {
        fileNumber,
        filingType: get("filingType") || null,
        documentType,
        businessNames: [],
        street,
        city,
        state: (get("state") || "CA").toUpperCase().slice(0, 2),
        zip: zip.slice(0, 5),
        businessType: get("businessType").toUpperCase() || null,
        recordingDate: isoDate(get("recordingDate")),
        owners: [],
      };
      byFile.set(fileNumber, filing);
    }
    if (!filing.businessNames.includes(businessName)) filing.businessNames.push(businessName);
    const ownerName = get("ownerName");
    if (ownerName && !filing.owners.some((owner) => owner.name === ownerName)) {
      filing.owners.push({
        name: ownerName,
        street: get("ownerStreet") || null,
        city: get("ownerCity") || null,
        state: get("ownerState") || null,
        zip: get("ownerZip") || null,
      });
    }
  }
  for (const fileNumber of abandoned) byFile.delete(fileNumber);
  return { filings: [...byFile.values()], abandonments: abandoned.size, badRows };
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

const STREET_WORDS: Record<string, string> = {
  STREET: "ST", AVENUE: "AVE", AV: "AVE", BOULEVARD: "BLVD", ROAD: "RD", DRIVE: "DR", LANE: "LN", COURT: "CT", PLACE: "PL",
  PARKWAY: "PKWY", HIGHWAY: "HWY", CIRCLE: "CIR", TRAIL: "TRL", ROUTE: "RTE", TERRACE: "TER", WAY: "WAY",
  NORTH: "N", SOUTH: "S", EAST: "E", WEST: "W", SUITE: "#", STE: "#", UNIT: "#", APT: "#", APARTMENT: "#", SPACE: "#", SP: "#",
};

/**
 * One key per street address, so the same place is never mailed twice however it was typed:
 * "1315 W. Renaissance Parkway, Suite 870" and "1315 W RENAISSANCE PKWY #870" match.
 */
export function addressKey(street: string, zip: string): string {
  const words = cleanField(street)
    .toUpperCase()
    .replace(/#/g, " # ")
    .replace(/[^A-Z0-9# ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => STREET_WORDS[word] ?? word);
  // "# 0" and a bare "#" at the end say nothing.
  const joined = words.join(" ").replace(/(\s#)+(?=\s#)/g, "").replace(/\s#\s0$/, "").replace(/\s#$/, "");
  return `${joined.replace(/\s#\s/g, " #")}|${zip.replace(/\D/g, "").slice(0, 5)}`;
}

// ---------------------------------------------------------------------------
// The owner's first name
// ---------------------------------------------------------------------------

const COMPANY_WORDS = /\b(INC|INCORPORATED|LLC|L\.L\.C|LLP|LP|CORP|CORPORATION|CO|COMPANY|LTD|TRUST|TRUSTEE|PC|DENTAL CORPORATION|GROUP|HOLDINGS|PARTNERS|ENTERPRISES|ASSOCIATION|CHURCH|FOUNDATION|DISTRICT|COUNTY|CITY OF)\b\.?/;
const INDIVIDUAL_TYPES = new Set(["ID", "CP", "HW", "GP", "JV", "UA", "SP"]);
const SUFFIXES = new Set(["JR", "SR", "II", "III", "IV"]);
const PARTICLES = new Set(["DE", "DEL", "LA", "LAS", "LOS", "DA", "DI", "DU", "VAN", "VON", "MC", "MAC", "ST", "SAN"]);
/** Common second surnames in the county's filings, so "MEJIA SANCHEZ JORGE" gives Jorge, not Sanchez. */
const COMMON_SURNAMES = new Set(
  (
    "GARCIA RODRIGUEZ MARTINEZ HERNANDEZ LOPEZ GONZALEZ PEREZ SANCHEZ RAMIREZ TORRES FLORES RIVERA GOMEZ DIAZ CRUZ MORALES REYES GUTIERREZ ORTIZ " +
    "CHAVEZ RAMOS RUIZ ALVAREZ MENDOZA CASTILLO JIMENEZ MORENO ROMERO HERRERA MEDINA AGUILAR VARGAS CASTRO GUZMAN VELASQUEZ MUNOZ ROJAS " +
    "CONTRERAS SALAZAR LUNA ORTEGA SANTOS GUERRERO ESTRADA SOTO DELGADO VASQUEZ VAZQUEZ NAVARRO DOMINGUEZ CORTEZ CORTES CAMPOS VEGA " +
    "MEJIA MAYORGA ZUNIGA RIOS SANDOVAL CARRILLO LARA ESPINOZA PADILLA ACOSTA FIGUEROA SILVA MOLINA FUENTES CABRERA NUNEZ VALENCIA " +
    "ROSALES IBARRA SOLIS CERVANTES MARQUEZ PENA AVILA SALINAS TRUJILLO VILLA RUBIO OCHOA CARDENAS ROBLES MIRANDA RANGEL DURAN " +
    "VALDEZ MALDONADO BARAJAS MORA ZAMORA GALLEGOS ESPINOSA RIVAS PACHECO BELTRAN CERVANTES SERRANO PONCE OROZCO VILLANUEVA RUEDA " +
    "MONTES ACEVEDO ARELLANO BAUTISTA CORONA ESCOBAR LUGO MARIN MEZA OLIVARES ORTEGA PALACIOS QUINTERO RENTERIA TAPIA VILLEGAS YANEZ"
  ).split(" "),
);

const titleCase = (word: string) => word.charAt(0) + word.slice(1).toLowerCase();

/**
 * The first name in a county name written LAST FIRST MIDDLE ("QUIROZ IVAN" is Ivan). Null for a company,
 * or when it cannot be told.
 */
export function firstNameFromCountyName(name: string): string | null {
  const upper = cleanField(name).toUpperCase();
  if (upper === "" || COMPANY_WORDS.test(upper) || /[,&/0-9]/.test(upper)) return null;
  const raw = upper.split(" ").filter((word) => word !== "");
  if (raw.some((word) => !/^[A-Z][A-Z'.-]*$/.test(word))) return null;
  // Join "DE WOYWOOD" and the like into one surname part.
  const parts: string[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const word = (raw[index] ?? "").replace(/\.$/, "");
    const next = raw[index + 1];
    if (PARTICLES.has(word) && index > 0 && next !== undefined) {
      parts.push(`${word} ${next}`);
      index += 1;
    } else parts.push(word);
  }
  const [, second, third] = parts.filter((word, index) => index === 0 || (word.length > 1 && !SUFFIXES.has(word)));
  if (second === undefined) return null;
  let first = second;
  if (third !== undefined) {
    const secondIsSurname = COMMON_SURNAMES.has(second) || second.includes(" ");
    const thirdIsSurname = COMMON_SURNAMES.has(third);
    if (secondIsSurname && !thirdIsSurname) first = third;
    else if (secondIsSurname && thirdIsSurname) return null;
  }
  if (first.includes(" ") || first.length < 2 || COMMON_SURNAMES.has(first)) return null;
  return first
    .split(/([-'])/)
    .map((piece) => (/^[A-Z]/.test(piece) ? titleCase(piece) : piece))
    .join("");
}

/** The first name to greet on the postcard: the first owner who is a person, or null. */
export function greetingFirstName(filing: Pick<FbnFiling, "businessType" | "owners">): string | null {
  if (filing.businessType !== null && !INDIVIDUAL_TYPES.has(filing.businessType)) return null;
  for (const owner of filing.owners) {
    const first = firstNameFromCountyName(owner.name);
    if (first !== null) return first;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Picking likely customers
// ---------------------------------------------------------------------------

export type KeywordDecision = { decision: "pick" | "skip"; reason: string } | { decision: "unclear"; reason: string };

type Rule = { pattern: RegExp; reason: string };

const words = (list: string) => new RegExp(`\\b(?:${list})`, "i");

/** Checked first: a match is always a skip. */
const SKIP_RULES: Rule[] = [
  {
    reason: "national chain or franchise",
    pattern: words(
      "7[- ]?ELEVEN|ARCO\\b|AM ?/ ?PM\\b|AMPM\\b|HOLIDAY INN|MCDONALD|SUBWAY\\b|STARBUCKS|CHEVRON\\b|SHELL\\b|CIRCLE K\\b|DOMINO'?S|PIZZA HUT|TACO BELL|JACK IN THE BOX|" +
        "WINGSTOP|DENNY'?S|IHOP\\b|MARRIOTT|HILTON|HAMPTON INN|BEST WESTERN|MOTEL 6|SUPER 8|LA QUINTA|COURTYARD BY|FAIRFIELD INN|DOLLAR TREE|DOLLAR GENERAL|" +
        "AUTOZONE|O'?REILLY AUTO|JIFFY LUBE|VALVOLINE|UPS STORE|FEDEX|H ?& ?R BLOCK|STATE FARM|ALLSTATE|FARMERS INSURANCE|PLANET FITNESS|ANYTIME FITNESS|" +
        "GREAT CLIPS|SUPERCUTS|SPORT CLIPS|MIDAS\\b|MEINEKE|SERVPRO|MOLLY MAID|MERRY MAIDS|ROTO-?ROOTER|CHICK-?FIL-?A|PANDA EXPRESS|DEL TACO|CARL'?S JR|" +
        "BURGER KING|WENDY'?S|EL POLLO LOCO|IN-?N-?OUT|LITTLE CAESARS|PAPA JOHN|DUNKIN|BASKIN|JAMBA|WALGREENS|CVS\\b|RITE AID|WALMART|TARGET\\b|COSTCO|" +
        "HOME DEPOT|LOWE'?S|U-?HAUL|ENTERPRISE RENT|HERTZ\\b|AVIS\\b|KUMON|MATHNASIUM|SYLVAN|THE JOINT\\b|MASSAGE ENVY|EUROPEAN WAX",
    ),
  },
  {
    reason: "embroidery, print or apparel decoration shop (a competitor)",
    pattern: words("EMBROID|SCREEN ?PRINT|PRINTING|PRINT SHOP|PRINTS?\\b|SUBLIMAT|\\bDTF\\b|VINYL|HEAT PRESS|CUSTOM (?:TEES|SHIRTS|APPAREL)|APPAREL|TEES?\\b|T-?SHIRTS?|MERCH\\b|PROMOTIONAL|SIGNS?\\b|SIGNAGE"),
  },
  {
    reason: "holding, investment, finance, consulting, real estate or insurance name",
    pattern: words(
      "HOLDING|INVEST|CAPITAL\\b|EQUIT|FINANC|FUNDING|LENDING|MORTGAGE|LOANS?\\b|CREDIT\\b|WEALTH|ASSET|TRUST\\b|VENTURES?\\b|CONSULT|ADVIS|STRATEG|" +
        "REAL ESTATE|REALTY|REALTOR|PROPERT|LAND\\b|HOMES? FOR|ESCROW|TITLE\\b|INSURANCE|INSURE|BROKER|TAX\\b|TAXES|BOOKKEEP|ACCOUNTING|NOTARY|PARALEGAL|LEGAL\\b|LAW\\b|ATTORNEY",
    ),
  },
];

/** Checked after the skips: a match is a pick. */
const PICK_RULES: Rule[] = [
  {
    reason: "trade or field crew",
    pattern: words(
      "LANDSCAP|GARDEN|LAWN|MOWING|TREE\\b|TREES\\b|ARBOR|PEST\\b|TERMITE|EXTERMINAT|CLEANING|CLEANERS?\\b|JANITORIAL|MAID|CARPET CLEAN|PRESSURE WASH|POWER WASH|" +
        "CONSTRUCTION|BUILDERS?\\b|CONTRACTORS?\\b|CONTRACTING|REMODEL|ROOF|CONCRETE|CEMENT|MASONRY|STUCCO|PAVING|ASPHALT|POOLS?\\b|SPA SERVICE|HVAC|HEATING|" +
        "AIR CONDITION|A/C\\b|PLUMB|ROOTER|DRAIN|ELECTRIC|SOLAR|SECURITY|PATROL|GUARD|DETAIL|CAR WASH|MOBILE WASH|LOCKSMITH|LOCK & KEY|PAINTING|PAINTERS?\\b|" +
        "DRYWALL|FLOORING|TILE\\b|HANDYMAN|FENC|IRRIGATION|GARAGE DOOR|WINDOW|GLASS\\b|TOWING|TRUCKING|FREIGHT|LOGISTICS|HAULING|JUNK|MOVING|MOVERS|" +
        "WELDING|EXCAVAT|GRADING|DEMOLITION|INSULATION|CABINET|FRAMING|PLASTER|SEPTIC|APPLIANCE REPAIR",
    ),
  },
  {
    reason: "auto or fabrication shop",
    pattern: words("AUTO|AUTOMOTIVE|MECHANIC|SMOG|TIRES?\\b|COLLISION|BODY SHOP|TRANSMISSION|DIESEL|BRAKE|MUFFLER|OFF-?ROAD|FABRICAT|MACHINE SHOP|MACHINING|METAL WORKS?|IRON WORKS?|CUSTOMS\\b|UPHOLSTER"),
  },
  {
    reason: "restaurant, cafe or bar",
    pattern: words(
      "RESTAURANT|CAFE|CAFÉ|COFFEE|GRILL|KITCHEN|PIZZ|TACO|TAQUER|MARISCOS|BURGER|BBQ|BARBECUE|BAR & |BAR AND|\\bBAR\\b|BREWING|BREWERY|SALOON|TAVERN|PUB\\b|" +
        "DONUT|BAKERY|PANADER|DELI\\b|BISTRO|CATERING|FOOD TRUCK|WINGS\\b|SUSHI|RAMEN|PHO\\b|BOBA|TEA HOUSE|JUICE|SMOOTHIE|ICE CREAM|NIEVES|PALETER|BIRRIA|POLLOS?\\b|EATERY|DINER",
    ),
  },
  {
    reason: "sports team, gym, martial arts or club",
    pattern: words(
      "SPORTS?\\b|ATHLETIC|SOCCER|FUTBOL|BASEBALL|SOFTBALL|FOOTBALL|BASKETBALL|VOLLEYBALL|WRESTLING|LEAGUE|\\bFC\\b|TEAM\\b|GYM\\b|FITNESS|CROSSFIT|BOXING|" +
        "MARTIAL|JIU[- ]?JITSU|KARATE|TAEKWONDO|\\bMMA\\b|MUAY THAI|DANCE|CHEER|YOGA|PILATES|CLUB\\b|RIDERS|MOTORCYCLE",
    ),
  },
  {
    reason: "senior or home care, or medical transport",
    pattern: words("SENIOR|HOME CARE|HOMECARE|IN-?HOME|CAREGIV|ASSISTED LIVING|BOARD AND CARE|HOSPICE|HOME HEALTH|NURSING|MEDICAL TRANS|NON-?EMERGENCY|AMBULANCE|\\bNEMT\\b"),
  },
  { reason: "salon or barber", pattern: words("SALON|BARBER|BEAUTY|NAILS?\\b|HAIR|LASH|BROWS?\\b|STYLIST|BRAID") },
  { reason: "school or training program", pattern: words("SCHOOL|ACADEMY|TRAINING|INSTITUTE|PRESCHOOL|DAYCARE|DAY CARE|CHILD CARE|CHILDCARE|LEARNING CENTER|TUTOR") },
];

/** Sorts a filing by its business names. "unclear" goes to the AI, or stays for the owner. */
export function classifyByKeywords(businessNames: string[]): KeywordDecision {
  const text = businessNames.join(" | ");
  for (const rule of SKIP_RULES) if (rule.pattern.test(text)) return { decision: "skip", reason: rule.reason };
  for (const rule of PICK_RULES) if (rule.pattern.test(text)) return { decision: "pick", reason: rule.reason };
  return { decision: "unclear", reason: "name does not say what the business does" };
}

// ---------------------------------------------------------------------------
// Caps
// ---------------------------------------------------------------------------

export interface CapCheck {
  /** How many more postcards may go out now. */
  allowed: number;
  /** Which cap stopped the batch, if one did. */
  stoppedBy: "daily" | "monthly" | null;
}

/** How many of `wanted` postcards fit under the daily count cap and the monthly spend cap. */
export function capRoom(input: { wanted: number; sentToday: number; dailyCap: number; spentThisMonthCents: number; monthlyCapCents: number; costCents: number }): CapCheck {
  const byDay = Math.max(0, input.dailyCap - input.sentToday);
  const byMonth = input.costCents > 0 ? Math.max(0, Math.floor((input.monthlyCapCents - input.spentThisMonthCents) / input.costCents)) : 0;
  const allowed = Math.min(input.wanted, byDay, byMonth);
  if (allowed >= input.wanted) return { allowed, stoppedBy: null };
  return { allowed, stoppedBy: byDay <= byMonth ? "daily" : "monthly" };
}

/** The county emails the report from this address with this subject (two spaces before "County"). */
export const FBN_SENDER = "erhelpdesk@arc.sbcounty.gov";
export const FBN_SUBJECT = /^FBN Listing from San Bernardino\s+County$/i;
export const FBN_ATTACHMENT = /^FBN Listing\.csv$/i;

export function isFbnReportEmail(fromEmail: string | null, subject: string | null): boolean {
  return (fromEmail ?? "").toLowerCase() === FBN_SENDER && FBN_SUBJECT.test((subject ?? "").trim());
}
