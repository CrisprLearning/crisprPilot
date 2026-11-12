import { api, apiError } from './api';

// ─────────────────────────────────────────────────────────────────────────────
// Question Bank API client — the exam question bank (crispr-api
// app/Modules/QuestionBank, `/api/admin/question-bank`, permission
// questionBank.edit). A question is addressed by ?id=.
//
// Success bodies are HTTP 200 `{ status: "success", ... }`; errors are
// `{ success: false, error: { code, message } }` with a real HTTP status.
// ─────────────────────────────────────────────────────────────────────────────

const BASE = '/admin/question-bank';

export function questionBankError(err) {
  const { status, code, message } = apiError(err, 'Request failed');
  return { status, code, message };
}

// GET /list?page=&records=&filter=UNVERIFIED|CHALLENGED
// rows (no images): { id, displayKey, url, subject, chapter, level, pyqYear,
//                     pyqType, verified, challenged, hasSolution }
// subject / chapter / level / pyqType are names ('' when unset).
export async function listQuestions({ page = 1, records = 10, filter } = {}) {
  const { data } = await api.get(`${BASE}/list`, {
    params: { page, records, filter: filter || undefined },
  });
  return { rows: data?.data || [], total: Number(data?.total) || 0 };
}

// Every question in the bank, across pages. `onProgress(loaded, total)` is
// called after each page.
export async function listAllQuestions({ filter, onProgress } = {}) {
  const records = 500;
  const all = [];
  let page = 1;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { rows, total } = await listQuestions({ page, records, filter });
    all.push(...rows);
    if (onProgress) onProgress(all.length, total);
    if (rows.length < records || all.length >= total) break;
    page += 1;
  }
  return all;
}

// GET /list-summary → { ratio, total, totalPYQ, totalUnverified,
//                       totalChallenged, lastChallengeTime }
export async function getQuestionBankSummary() {
  const { data } = await api.get(`${BASE}/list-summary`);
  return {
    total: Number(data?.total) || 0,
    totalPYQ: Number(data?.totalPYQ) || 0,
    totalUnverified: Number(data?.totalUnverified) || 0,
    totalChallenged: Number(data?.totalChallenged) || 0,
    ratio: data?.ratio ?? '',
    lastChallengeTime: data?.lastChallengeTime ?? null,
  };
}

// GET /read-single?id= → the question with both images as data URIs:
// { url, solutionURL, solutionStorePath, id, displayKey, answer, subject,
//   chapterCode, chapter, level, averageTimeTaken, pyqYear, pyqType, verified,
//   challenged, totalQuestions, sequenceNumber }
export async function getQuestion(id) {
  const { data } = await api.get(`${BASE}/read-single`, { params: { id } });
  return data;
}

// POST /update-question-details?id=
// Every field is written: { answer, pyqType (IAT | NEET | JEE Mains | ''),
// pyqYear, chapter (chapter code, e.g. 1P04), level (Easy | Medium | Hard),
// solutionPath, averageTime (seconds), verified }
export async function updateQuestionDetails(id, details) {
  const { data } = await api.post(`${BASE}/update-question-details`, details, { params: { id } });
  return data;
}

// GET /update-verified?id=&verified=1|0
export async function setQuestionVerified(id, verified) {
  const { data } = await api.get(`${BASE}/update-verified`, { params: { id, verified: verified ? 1 : 0 } });
  return data;
}

// GET /reset-challenge?id= — clears the "challenged" flag.
export async function resetQuestionChallenge(id) {
  const { data } = await api.get(`${BASE}/reset-challenge`, { params: { id } });
  return data;
}

// ── Syllabus chapters ────────────────────────────────────────────────────────
// The chapters questions are classified under, by subject: the same codes and
// names as crispr-api App\Support\Syllabus\Chapters (the API returns a
// question's chapter by name and takes it back by code).
export const CHAPTERS_BY_SUBJECT = {
  Physics: [
    { group: "Physics - Plus One", items: [
      { code: "1P01", label: "Chapter 1: Physical World" },{ code: "1P02", label: "Chapter 2: Units and Measurements" },{ code: "1P03", label: "Chapter 3: Motion in a Straight Line" },{ code: "1P04", label: "Chapter 4: Motion in a Plane" },{ code: "1P05", label: "Chapter 5: Laws of Motion" },{ code: "1P06", label: "Chapter 6: Work, Energy and Power" },{ code: "1P07", label: "Chapter 7: System of Particles and Rotational Motion" },{ code: "1P08", label: "Chapter 8: Gravitation" },{ code: "1P09", label: "Chapter 9: Mechanical Properties of Solids" },{ code: "1P10", label: "Chapter 10: Mechanical Properties of Fluids" },{ code: "1P11", label: "Chapter 11: Thermal Properties of Matter" },{ code: "1P12", label: "Chapter 12: Thermodynamics" },{ code: "1P13", label: "Chapter 13: Kinetic Theory of Gases" },{ code: "1P14", label: "Chapter 14: Oscillations" },{ code: "1P15", label: "Chapter 15: Waves" },
    ]},
    { group: "Physics - Plus Two", items: [
      { code: "2P01", label: "Chapter 1: Electric Charges and Fields" },{ code: "2P02", label: "Chapter 2: Electrostatic Potential and Capacitance" },{ code: "2P03", label: "Chapter 3: Current Electricity" },{ code: "2P04", label: "Chapter 4: Moving Charges and Magnetism" },{ code: "2P05", label: "Chapter 5: Magnetism and Matter" },{ code: "2P06", label: "Chapter 6: Electromagnetic Induction" },{ code: "2P07", label: "Chapter 7: Alternating Current" },{ code: "2P08", label: "Chapter 8: Electromagnetic Waves" },{ code: "2P09", label: "Chapter 9: Ray Optics and Optical Instruments" },{ code: "2P10", label: "Chapter 10: Wave Optics" },{ code: "2P11", label: "Chapter 11: Dual Nature of Radiation and Matter" },{ code: "2P12", label: "Chapter 12: Atoms" },{ code: "2P13", label: "Chapter 13: Nuclei" },{ code: "2P14", label: "Chapter 14: Semiconductor Electronics: Materials, Devices, and Simple Circuits" },{ code: "2P15", label: "Chapter 15: Communication Systems" },
    ]},
  ],
  Chemistry: [
    { group: "Chemistry - Plus One", items: [
      { code: "1C01", label: "Chapter 1: Some Basic Concepts of Chemistry" },{ code: "1C02", label: "Chapter 2: Structure of Atom" },{ code: "1C03", label: "Chapter 3: Classification of Elements and Periodicity in Properties" },{ code: "1C04", label: "Chapter 4: Chemical Bonding and Molecular Structure" },{ code: "1C05", label: "Chapter 5: States of Matter: Gases and Liquids" },{ code: "1C06", label: "Chapter 6: Thermodynamics" },{ code: "1C07", label: "Chapter 7: Equilibrium" },{ code: "1C08", label: "Chapter 8: Redox Reactions" },{ code: "1C09", label: "Chapter 9: Hydrogen" },{ code: "1C10", label: "Chapter 10: The s-Block Element (Alkali and Alkaline earth metals)" },{ code: "1C11", label: "Chapter 11: Some p-Block Elements" },{ code: "1C12", label: "Chapter 12: Organic Chemistry - Some Basic Principles and Techniques" },{ code: "1C13", label: "Chapter 13: Hydrocarbons" },{ code: "1C14", label: "Chapter 14: Environmental Chemistry" },
    ]},
    { group: "Chemistry - Plus Two", items: [
      { code: "2C01", label: "Chapter 1: Solid State" },{ code: "2C02", label: "Chapter 2: Solutions" },{ code: "2C03", label: "Chapter 3: Electrochemistry" },{ code: "2C04", label: "Chapter 4: Chemical Kinetics" },{ code: "2C05", label: "Chapter 5: Surface Chemistry" },{ code: "2C06", label: "Chapter 6: General Principles and Processes of Isolation of Elements" },{ code: "2C07", label: "Chapter 7: The p-Block Element" },{ code: "2C08", label: "Chapter 8: The d- and f-Block Element" },{ code: "2C09", label: "Chapter 9: Coordination Compounds" },{ code: "2C10", label: "Chapter 10: Haloalkanes and Haloarenes" },{ code: "2C11", label: "Chapter 11: Alcohols, Phenols and Ethers" },{ code: "2C12", label: "Chapter 12: Aldehydes, Ketones and Carboxylic Acids" },{ code: "2C13", label: "Chapter 13: Organic Compounds Containing Nitrogen" },{ code: "2C14", label: "Chapter 14: Biomolecules" },{ code: "2C15", label: "Chapter 15: Polymers" },{ code: "2C16", label: "Chapter 16: Chemistry in Everyday Life" },
    ]},
  ],
  Mathematics: [
    { group: "Mathematics - Plus One", items: [
      { code: "1M01", label: "Chapter 1: Sets" },{ code: "1M02", label: "Chapter 2: Relations and Functions" },{ code: "1M03", label: "Chapter 3: Trigonometric Functions" },{ code: "1M04", label: "Chapter 4: Principle of Mathematical Induction" },{ code: "1M05", label: "Chapter 5: Complex Numbers and Quadratic Equations" },{ code: "1M06", label: "Chapter 6: Linear Inequalities" },{ code: "1M07", label: "Chapter 7: Permutations and Combinations" },{ code: "1M08", label: "Chapter 8: Binomial Theorem" },{ code: "1M09", label: "Chapter 9: Sequence and Series" },{ code: "1M10", label: "Chapter 10: Straight Lines" },{ code: "1M11", label: "Chapter 11: Conic Sections" },{ code: "1M12", label: "Chapter 12: Introduction to Three Dimensional Geometry" },{ code: "1M13", label: "Chapter 13: Limits and Derivatives" },{ code: "1M14", label: "Chapter 14: Mathematical Reasoning" },{ code: "1M15", label: "Chapter 15: Statistics" },{ code: "1M16", label: "Chapter 16: Probability" },
    ]},
    { group: "Mathematics - Plus Two", items: [
      { code: "2M01", label: "Chapter 1: Relations and Functions" },{ code: "2M02", label: "Chapter 2: Inverse Trigonometric Functions" },{ code: "2M03", label: "Chapter 3: Matrices" },{ code: "2M04", label: "Chapter 4: Determinants" },{ code: "2M05", label: "Chapter 5: Continuity and Differentiability" },{ code: "2M06", label: "Chapter 6: Applications of Derivatives" },{ code: "2M07", label: "Chapter 7: Integrals" },{ code: "2M08", label: "Chapter 8: Applications of Integrals" },{ code: "2M09", label: "Chapter 9: Differential Equations" },{ code: "2M10", label: "Chapter 10: Vectors" },{ code: "2M11", label: "Chapter 11: Three Dimensional Geometry" },{ code: "2M12", label: "Chapter 12: Linear Programming" },{ code: "2M13", label: "Chapter 13: Probability" },
    ]},
  ],
  Biology: [
    { group: "Biology - Plus One", items: [
      { code: "1B01", label: "Chapter 1: Diversity of the Living World" },{ code: "1B02", label: "Chapter 2: Biological Classification" },{ code: "1B03", label: "Chapter 3: Plant Kingdom" },{ code: "1B04", label: "Chapter 4: Animal Kingdom" },{ code: "1B05", label: "Chapter 5: Morphology of Flowering Plants" },{ code: "1B06", label: "Chapter 6: Anatomy of Flowering Plants" },{ code: "1B07", label: "Chapter 7: Structural Organisation in Animals" },{ code: "1B08", label: "Chapter 8: Cell - The Unit of Life" },{ code: "1B09", label: "Chapter 9: Biomolecules" },{ code: "1B10", label: "Chapter 10: Cell Cycle and Cell Division" },{ code: "1B11", label: "Chapter 11: Transport in Plants" },{ code: "1B12", label: "Chapter 12: Mineral Nutrition" },{ code: "1B13", label: "Chapter 13: Photosynthesis in Higher Plants" },{ code: "1B14", label: "Chapter 14: Respiration in Plants" },{ code: "1B15", label: "Chapter 15: Plant Growth and Development" },{ code: "1B16", label: "Chapter 16: Digestion and Absorption" },{ code: "1B17", label: "Chapter 17: Breathing and Exchange of Gases" },{ code: "1B18", label: "Chapter 18: Body Fluids and Circulation" },{ code: "1B19", label: "Chapter 19: Excretory Products and Their Elimination" },{ code: "1B20", label: "Chapter 20: Locomotion and Movement" },{ code: "1B21", label: "Chapter 21: Neural Control and Coordination" },{ code: "1B22", label: "Chapter 22: Chemical Coordination and Integration" },
    ]},
    { group: "Biology - Plus Two", items: [
      { code: "2B01", label: "Chapter 1: Reproduction in Organisms" },{ code: "2B02", label: "Chapter 2: Sexual Reproduction in Flowering Plants" },{ code: "2B03", label: "Chapter 3: Human Reproduction" },{ code: "2B04", label: "Chapter 4: Reproductive Health" },{ code: "2B05", label: "Chapter 5: Principles of Inheritance and Variation" },{ code: "2B06", label: "Chapter 6: Molecular Basis of Inheritance" },{ code: "2B07", label: "Chapter 7: Evolution" },{ code: "2B08", label: "Chapter 8: Human Health and Disease" },{ code: "2B09", label: "Chapter 9: Strategies for Enhancement in Food Production" },{ code: "2B10", label: "Chapter 10: Microbes in Human Welfare" },{ code: "2B11", label: "Chapter 11: Biotechnology: Principles and Processes" },{ code: "2B12", label: "Chapter 12: Biotechnology and Its Applications" },{ code: "2B13", label: "Chapter 13: Organisms and Populations" },{ code: "2B14", label: "Chapter 14: Ecosystem" },{ code: "2B15", label: "Chapter 15: Biodiversity and Conservation" },{ code: "2B16", label: "Chapter 16: Environmental Issues" },
    ]},
  ],
};

export const SUBJECTS = ['Biology', 'Chemistry', 'Mathematics', 'Physics'];

// The code of the chapter the API named, or '' when it is not in the table.
export function chapterCodeForName(subject, name) {
  if (!name) return '';
  const groups = subject ? (CHAPTERS_BY_SUBJECT[subject] || []) : Object.values(CHAPTERS_BY_SUBJECT).flat();
  for (const group of groups) {
    const hit = group.items.find((item) => item.label === name);
    if (hit) return hit.code;
  }
  return '';
}
