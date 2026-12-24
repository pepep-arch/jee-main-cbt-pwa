import { normalizeChapterKey } from './analytics';

export type SyllabusSubject = 'Physics' | 'Chemistry' | 'Mathematics';

export const JEE_MAIN_SYLLABUS: Record<SyllabusSubject, string[]> = {
  Physics: [
    'Units and Measurements',
    'Kinematics',
    'Laws of Motion',
    'Work, Energy and Power',
    'Rotational Motion',
    'Gravitation',
    'Properties of Solids and Liquids',
    'Thermodynamics',
    'Kinetic Theory of Gases',
    'Oscillations and Waves',
    'Electrostatics',
    'Current Electricity',
    'Magnetic Effects of Current and Magnetism',
    'Electromagnetic Induction and Alternating Currents',
    'Electromagnetic Waves',
    'Optics',
    'Dual Nature of Matter and Radiation',
    'Atoms and Nuclei',
    'Electronic Devices',
    'Experimental Skills',
  ],
  Chemistry: [
    'Some Basic Concepts in Chemistry',
    'Atomic Structure',
    'Chemical Bonding and Molecular Structure',
    'Chemical Thermodynamics',
    'Solutions',
    'Equilibrium',
    'Redox Reactions and Electrochemistry',
    'Chemical Kinetics',
    'Classification of Elements and Periodicity',
    'p-Block Elements',
    'd- and f-Block Elements',
    'Coordination Compounds',
    'Purification and Characterisation of Organic Compounds',
    'General Organic Chemistry',
    'Hydrocarbons',
    'Organic Compounds Containing Halogens',
    'Organic Compounds Containing Oxygen',
    'Organic Compounds Containing Nitrogen',
    'Biomolecules',
    'Principles Related to Practical Chemistry',
  ],
  Mathematics: [
    'Sets, Relations and Functions',
    'Complex Numbers and Quadratic Equations',
    'Matrices and Determinants',
    'Permutations and Combinations',
    'Binomial Theorem',
    'Sequence and Series',
    'Limit, Continuity and Differentiability',
    'Applications of Derivatives',
    'Integral Calculus',
    'Differential Equations',
    'Coordinate Geometry',
    'Straight Lines',
    'Circles',
    'Conic Sections',
    'Three Dimensional Geometry',
    'Vector Algebra',
    'Statistics and Probability',
    'Trigonometry',
  ],
};

export function canonicalSyllabusSubject(raw: string): SyllabusSubject {
  const low = raw.trim().toLowerCase();
  if (low === 'chem' || low === 'chemistry') return 'Chemistry';
  if (low === 'math' || low === 'maths' || low === 'mathematics') return 'Mathematics';
  return 'Physics';
}

export function buildSyllabusKey(subject: string, chapter: string): string {
  return `${canonicalSyllabusSubject(subject).toLowerCase()}::${normalizeChapterKey(chapter)}`;
}
