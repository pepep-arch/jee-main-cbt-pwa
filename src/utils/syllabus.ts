import { normalizeChapterKey } from './analytics';

export type SyllabusSubject = 'Physics' | 'Chemistry' | 'Mathematics' | 'Other';

export const JEE_MAIN_SYLLABUS: Record<Exclude<SyllabusSubject, 'Other'>, string[]> = {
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

/**
 * Maps common normalized mock chapter keys onto umbrella JEE_MAIN_SYLLABUS chapter keys
 * so e.g. "Ray Optics" merges into "Optics" instead of duplicating as "From mocks".
 */
const SYLLABUS_CHAPTER_ALIAS_MAP: Record<string, string> = {
  // Physics umbrellas
  'simple harmonic motion': 'oscillations and waves',
  oscillations: 'oscillations and waves',
  waves: 'oscillations and waves',
  'sound waves': 'oscillations and waves',
  'ray optics': 'optics',
  'wave optics': 'optics',
  'geometrical optics': 'optics',
  'electromagnetic induction': 'electromagnetic induction and alternating currents',
  'alternating current': 'electromagnetic induction and alternating currents',
  'alternating currents': 'electromagnetic induction and alternating currents',
  'emi and ac': 'electromagnetic induction and alternating currents',
  'magnetic effects of current': 'magnetic effects of current and magnetism',
  'moving charges and magnetism': 'magnetic effects of current and magnetism',
  'magnetism and matter': 'magnetic effects of current and magnetism',
  atoms: 'atoms and nuclei',
  nuclei: 'atoms and nuclei',
  'modern physics': 'dual nature of matter and radiation',
  'dual nature': 'dual nature of matter and radiation',
  semiconductors: 'electronic devices',
  'semiconductor electronics': 'electronic devices',
  'centre of mass': 'rotational motion',
  'system of particles and rotational motion': 'rotational motion',
  'motion in a straight line': 'kinematics',
  'motion in a plane': 'kinematics',
  'projectile motion': 'kinematics',
  friction: 'laws of motion',
  'mechanical properties of solids': 'properties of solids and liquids',
  'mechanical properties of fluids': 'properties of solids and liquids',
  'fluid mechanics': 'properties of solids and liquids',
  'thermal properties of matter': 'thermodynamics',
  'heat transfer': 'thermodynamics',
  'units and dimensions': 'units and measurements',
  'error analysis': 'units and measurements',

  // Chemistry umbrellas
  'mole concept': 'some basic concepts in chemistry',
  'structure of atom': 'atomic structure',
  'chemical bonding': 'chemical bonding and molecular structure',
  thermodynamics: 'chemical thermodynamics',
  electrochemistry: 'redox reactions and electrochemistry',
  'redox reactions': 'redox reactions and electrochemistry',
  'periodic table': 'classification of elements and periodicity',
  'periodic properties': 'classification of elements and periodicity',
  'chemical equilibrium': 'equilibrium',
  'ionic equilibrium': 'equilibrium',
  'haloalkanes and haloarenes': 'organic compounds containing halogens',
  'alcohols phenols and ethers': 'organic compounds containing oxygen',
  'aldehydes and ketones': 'organic compounds containing oxygen',
  'carboxylic acids': 'organic compounds containing oxygen',
  'aldehydes ketones and carboxylic acids': 'organic compounds containing oxygen',
  amines: 'organic compounds containing nitrogen',
  'diazonium salts': 'organic compounds containing nitrogen',
  'practical organic chemistry': 'purification and characterisation of organic compounds',

  // Mathematics umbrellas
  sets: 'sets relations and functions',
  relations: 'sets relations and functions',
  functions: 'sets relations and functions',
  'relations and functions': 'sets relations and functions',
  'complex numbers': 'complex numbers and quadratic equations',
  'quadratic equations': 'complex numbers and quadratic equations',
  matrices: 'matrices and determinants',
  determinants: 'matrices and determinants',
  'sequences and series': 'sequence and series',
  limits: 'limit continuity and differentiability',
  'continuity and differentiability': 'limit continuity and differentiability',
  differentiation: 'limit continuity and differentiability',
  'indefinite integration': 'integral calculus',
  'definite integration': 'integral calculus',
  'area under curves': 'integral calculus',
  'definite integrals': 'integral calculus',
  'indefinite integrals': 'integral calculus',
  'application of integrals': 'integral calculus',
  'applications of integrals': 'integral calculus',
  parabola: 'conic sections',
  ellipse: 'conic sections',
  hyperbola: 'conic sections',
  vectors: 'vector algebra',
  statistics: 'statistics and probability',
  probability: 'statistics and probability',
  'trigonometric functions': 'trigonometry',
  'inverse trigonometric functions': 'trigonometry',
  'trigonometric equations': 'trigonometry',
};

export function canonicalSyllabusSubject(raw: string): SyllabusSubject {
  const low = raw.trim().toLowerCase();
  if (!low) return 'Other';
  if (low.includes('chem') || low.includes('organic') || low.includes('inorganic')) {
    return 'Chemistry';
  }
  if (
    low.includes('math') ||
    low.includes('calc') ||
    low.includes('algebra') ||
    low.includes('trigon') ||
    low.includes('geom')
  ) {
    return 'Mathematics';
  }
  if (low.includes('phys') || low.includes('mechan') || low.includes('optic') || low === 'phy') {
    return 'Physics';
  }
  return 'Other';
}

export function resolveSyllabusChapterKey(subject: SyllabusSubject, chapter: string): string {
  const norm = normalizeChapterKey(chapter);
  if (!norm) return '';
  // Guard "Thermodynamics" so Physics stays Physics thermodynamics and Chemistry maps to chemical thermodynamics
  if (subject === 'Physics' && norm === 'thermodynamics') {
    return 'thermodynamics';
  }
  if (subject === 'Chemistry' && norm === 'thermodynamics') {
    return 'chemical thermodynamics';
  }
  const aliased = SYLLABUS_CHAPTER_ALIAS_MAP[norm];
  if (aliased) {
    // Only apply subject-specific alias when the umbrella actually exists in that subject
    if (
      subject !== 'Other' &&
      JEE_MAIN_SYLLABUS[subject].some((c) => normalizeChapterKey(c) === aliased)
    ) {
      return aliased;
    }
  }
  return norm;
}

export function buildSyllabusKey(subject: string, chapter: string): string {
  const canon = canonicalSyllabusSubject(subject);
  const rawSubj = canon === 'Other' ? (subject.trim().toLowerCase() || 'other') : canon.toLowerCase();
  return `${rawSubj}::${resolveSyllabusChapterKey(canon, chapter)}`;
}
