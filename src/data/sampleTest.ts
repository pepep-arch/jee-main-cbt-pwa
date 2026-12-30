import type { ExamAttempt, RawQuestion, RawTestPaper, TestPaper } from '../types/exam';
import {
  createInitialQuestionStates,
  evaluateExamAttempt,
  validateAndNormalizePaper,
} from '../utils/scoring';

const CIRCUIT_SVG = `<div class="my-3 flex justify-center"><svg width="360" height="140" viewBox="0 0 360 140" class="w-full max-w-sm rounded border border-slate-200 bg-white p-2" xmlns="http://www.w3.org/2000/svg"><line x1="30" y1="70" x2="80" y2="70" stroke="#1E3A8A" stroke-width="2"/><line x1="80" y1="30" x2="80" y2="110" stroke="#1E3A8A" stroke-width="2"/><line x1="80" y1="30" x2="140" y2="30" stroke="#1E3A8A" stroke-width="2"/><rect x="140" y="18" width="60" height="24" fill="#EFF6FF" stroke="#1E3A8A" stroke-width="2" rx="3"/><text x="170" y="34" text-anchor="middle" font-size="11" font-family="sans-serif" fill="#0F172A">6 Ω</text><line x1="200" y1="30" x2="260" y2="30" stroke="#1E3A8A" stroke-width="2"/><line x1="80" y1="110" x2="140" y2="110" stroke="#1E3A8A" stroke-width="2"/><rect x="140" y="98" width="60" height="24" fill="#EFF6FF" stroke="#1E3A8A" stroke-width="2" rx="3"/><text x="170" y="114" text-anchor="middle" font-size="11" font-family="sans-serif" fill="#0F172A">3 Ω</text><line x1="200" y1="110" x2="260" y2="110" stroke="#1E3A8A" stroke-width="2"/><line x1="260" y1="30" x2="260" y2="110" stroke="#1E3A8A" stroke-width="2"/><line x1="260" y1="70" x2="330" y2="70" stroke="#1E3A8A" stroke-width="2"/><circle cx="30" cy="70" r="4" fill="#DC2626"/><circle cx="330" cy="70" r="4" fill="#DC2626"/><text x="24" y="58" font-size="11" font-family="sans-serif" fill="#0F172A">A</text><text x="326" y="58" font-size="11" font-family="sans-serif" fill="#0F172A">B</text></svg></div>`;

const INCLINE_SVG = `<div class="my-3 flex justify-center"><svg width="340" height="140" viewBox="0 0 340 140" class="w-full max-w-sm rounded border border-slate-200 bg-white p-2" xmlns="http://www.w3.org/2000/svg"><polygon points="40,120 290,120 290,30" fill="#F8FAFC" stroke="#1E3A8A" stroke-width="2"/><g transform="translate(185,68) rotate(-20)"><rect x="-24" y="-22" width="48" height="22" fill="#DBEAFE" stroke="#1E3A8A" stroke-width="2" rx="2"/><text x="0" y="-7" text-anchor="middle" font-size="10" font-family="sans-serif" fill="#0F172A">m = 2 kg</text></g><path d="M 92,120 A 52,52 0 0,0 89,102" fill="none" stroke="#DC2626" stroke-width="1.8"/><text x="100" y="112" font-size="11" font-family="sans-serif" fill="#DC2626">30°</text></svg></div>`;

const PARABOLA_SVG = `<div class="my-3 flex justify-center"><svg width="320" height="140" viewBox="0 0 320 140" class="w-full max-w-sm rounded border border-slate-200 bg-white p-2" xmlns="http://www.w3.org/2000/svg"><line x1="20" y1="70" x2="300" y2="70" stroke="#94A3B8" stroke-width="1.5"/><line x1="80" y1="15" x2="80" y2="125" stroke="#94A3B8" stroke-width="1.5"/><path d="M 230,18 Q -70,70 230,122" fill="none" stroke="#1E3A8A" stroke-width="2.2"/><circle cx="140" cy="70" r="3.5" fill="#DC2626"/><text x="140" y="88" text-anchor="middle" font-size="11" font-family="sans-serif" fill="#DC2626">S(a, 0)</text><text x="236" y="26" font-size="11" font-family="sans-serif" fill="#1E3A8A">y² = 4ax</text></svg></div>`;

const BENZENE_SVG = `<div class="my-3 flex justify-center"><svg width="260" height="120" viewBox="0 0 260 120" class="w-full max-w-xs rounded border border-slate-200 bg-white p-2" xmlns="http://www.w3.org/2000/svg"><polygon points="90,26 122,44 122,80 90,98 58,80 58,44" fill="none" stroke="#1E3A8A" stroke-width="2"/><circle cx="90" cy="62" r="20" fill="none" stroke="#1E3A8A" stroke-width="1.6" stroke-dasharray="4 3"/><line x1="122" y1="44" x2="152" y2="30" stroke="#1E3A8A" stroke-width="2"/><text x="156" y="34" font-size="12" font-family="sans-serif" fill="#0F172A">-CH₃</text><line x1="122" y1="80" x2="152" y2="94" stroke="#1E3A8A" stroke-width="2"/><text x="156" y="98" font-size="12" font-family="sans-serif" fill="#DC2626">-NO₂</text></svg></div>`;

function buildPhysicsQuestions(): RawQuestion[] {
  const mcqs: Array<{
    chapter: string;
    topic: string;
    q: string;
    opts: [string, string, string, string];
    ans: 'A' | 'B' | 'C' | 'D';
    sol: string;
  }> = [
    {
      chapter: 'Kinematics',
      topic: 'Projectile Motion',
      q: `A projectile is launched from horizontal ground with speed $u = 20\\text{ m/s}$ at an angle $\\theta = 60^\\circ$ with the horizontal. Taking $g = 10\\text{ m/s}^2$, what is the radius of curvature of its trajectory at the highest point?`,
      opts: ['$10\\text{ m}$', '$20\\text{ m}$', '$30\\text{ m}$', '$40\\text{ m}$'],
      ans: 'A',
      sol: `At the highest point, the speed is purely horizontal: $v = u\\cos 60^\\circ = 20 \\times \\frac{1}{2} = 10\\text{ m/s}$. The normal acceleration is $a_n = g = 10\\text{ m/s}^2$. Hence the radius of curvature is $$R = \\frac{v^2}{g} = \\frac{10^2}{10} = 10\\text{ m}.$$`,
    },
    {
      chapter: 'Current Electricity',
      topic: 'Equivalent Resistance',
      q: `Two resistors of $6\\,\\Omega$ and $3\\,\\Omega$ are connected in parallel between terminals $A$ and $B$ as shown below. If a $12\\text{ V}$ ideal battery is connected across $A$ and $B$, find the total current drawn from the battery.${CIRCUIT_SVG}`,
      opts: ['$2\\text{ A}$', '$4\\text{ A}$', '$6\\text{ A}$', '$9\\text{ A}$'],
      ans: 'C',
      sol: `For resistors in parallel, $$R_{\\text{eq}} = \\frac{6 \\times 3}{6 + 3} = 2\\,\\Omega.$$ Total current drawn from the $12\\text{ V}$ source is $I = \\frac{V}{R_{\\text{eq}}} = \\frac{12}{2} = 6\\text{ A}.$`,
    },
    {
      chapter: 'Laws of Motion',
      topic: 'Friction on Inclined Plane',
      q: `A block of mass $m = 2\\text{ kg}$ rests on a smooth inclined plane making an angle $30^\\circ$ with the horizontal as shown below. Taking $g = 10\\text{ m/s}^2$, what is the magnitude of the acceleration of the block down the incline?${INCLINE_SVG}`,
      opts: ['$2.5\\text{ m/s}^2$', '$5.0\\text{ m/s}^2$', '$5\\sqrt{3}\\text{ m/s}^2$', '$10\\text{ m/s}^2$'],
      ans: 'B',
      sol: `On a frictionless incline of angle $\\theta = 30^\\circ$, the component of gravity along the plane is $mg\\sin 30^\\circ$. Therefore, $$a = g\\sin 30^\\circ = 10 \\times \\frac{1}{2} = 5.0\\text{ m/s}^2.$$`,
    },
    {
      chapter: 'Electrostatics',
      topic: 'Gauss Law',
      q: `A point charge $q = 8.854\\,\\mu\\text{C}$ is placed at the centre of a cube of side $10\\text{ cm}$. What is the electric flux passing through one face of the cube? ($\\varepsilon_0 = 8.854 \\times 10^{-12}\\text{ C}^2\\text{N}^{-1}\\text{m}^{-2}$)`,
      opts: ['$1.67 \\times 10^5\\text{ N}\\cdot\\text{m}^2/\\text{C}$', '$1.0 \\times 10^6\\text{ N}\\cdot\\text{m}^2/\\text{C}$', '$6.0 \\times 10^5\\text{ N}\\cdot\\text{m}^2/\\text{C}$', '$3.33 \\times 10^5\\text{ N}\\cdot\\text{m}^2/\\text{C}$'],
      ans: 'A',
      sol: `By Gauss's law, total flux through all $6$ faces is $\\Phi_{\\text{total}} = \\frac{q}{\\varepsilon_0} = \\frac{8.854 \\times 10^{-6}}{8.854 \\times 10^{-12}} = 10^6\\text{ N}\\cdot\\text{m}^2/\\text{C}$. By symmetry, flux through one face is $$\\Phi_{\\text{face}} = \\frac{10^6}{6} \\approx 1.67 \\times 10^5\\text{ N}\\cdot\\text{m}^2/\\text{C}.$$`,
    },
    {
      chapter: 'Rotational Motion',
      topic: 'Moment of Inertia',
      q: `A uniform solid sphere of mass $M$ and radius $R$ rolls without slipping on a horizontal surface with translational speed $v$. What is the ratio of its rotational kinetic energy to its total kinetic energy?`,
      opts: ['$\\dfrac{2}{7}$', '$\\dfrac{2}{5}$', '$\\dfrac{5}{7}$', '$\\dfrac{1}{3}$'],
      ans: 'A',
      sol: `For a solid sphere, $I = \\frac{2}{5}MR^2$ and $\\omega = v/R$. Rotational KE is $K_r = \\frac{1}{2}I\\omega^2 = \\frac{1}{5}Mv^2$ and translational KE is $K_t = \\frac{1}{2}Mv^2$. Total KE is $K = \\frac{7}{10}Mv^2$, so $$\\frac{K_r}{K} = \\frac{1/5}{7/10} = \\frac{2}{7}.$$`,
    },
    {
      chapter: 'Thermodynamics',
      topic: 'Carnot Engine',
      q: `A Carnot heat engine operates between a hot reservoir at $600\\text{ K}$ and a cold reservoir at $300\\text{ K}$. If it absorbs $800\\text{ J}$ of heat per cycle from the hot reservoir, how much work does it perform per cycle?`,
      opts: ['$200\\text{ J}$', '$400\\text{ J}$', '$600\\text{ J}$', '$800\\text{ J}$'],
      ans: 'B',
      sol: `Efficiency of a Carnot engine is $\\eta = 1 - \\frac{T_C}{T_H} = 1 - \\frac{300}{600} = 0.5$. Work done per cycle is $W = \\eta Q_H = 0.5 \\times 800 = 400\\text{ J}.$`,
    },
    {
      chapter: 'Modern Physics',
      topic: 'Photoelectric Effect',
      q: `Light of photon energy $5.2\\text{ eV}$ is incident on a metal surface whose work function is $2.2\\text{ eV}$. What is the stopping potential required to halt the most energetic photoelectrons?`,
      opts: ['$1.5\\text{ V}$', '$2.2\\text{ V}$', '$3.0\\text{ V}$', '$7.4\\text{ V}$'],
      ans: 'C',
      sol: `From Einstein's photoelectric equation, $eV_0 = h\\nu - \\phi_0 = 5.2\\text{ eV} - 2.2\\text{ eV} = 3.0\\text{ eV}$. Thus $V_0 = 3.0\\text{ V}.$`,
    },
    {
      chapter: 'Gravitation',
      topic: 'Escape Velocity',
      q: `A planet has twice the mass of Earth and twice the radius of Earth. If the escape velocity from Earth is $v_e$, the escape velocity from the planet is:`,
      opts: ['$v_e$', '$\\sqrt{2}\\,v_e$', '$\\dfrac{v_e}{\\sqrt{2}}$', '$2v_e$'],
      ans: 'A',
      sol: `Escape velocity is $v = \\sqrt{\\frac{2GM}{R}}$. Since both $M$ and $R$ double, the ratio $M/R$ remains unchanged, so $v_{\\text{planet}} = v_e.$`,
    },
    {
      chapter: 'Simple Harmonic Motion',
      topic: 'Spring-Mass System',
      q: `Two identical massless springs each of spring constant $k$ are connected in series to a block of mass $m$. The angular frequency of small oscillations is:`,
      opts: ['$\\sqrt{\\dfrac{2k}{m}}$', '$\\sqrt{\\dfrac{k}{2m}}$', '$\\sqrt{\\dfrac{k}{m}}$', '$2\\sqrt{\\dfrac{k}{m}}$'],
      ans: 'B',
      sol: `For two identical springs in series, $k_{\\text{eq}} = \\frac{k}{2}$. Therefore, $\\omega = \\sqrt{\\frac{k_{\\text{eq}}}{m}} = \\sqrt{\\frac{k}{2m}}.$`,
    },
    {
      chapter: 'Ray Optics',
      topic: 'Thin Lens Formula',
      q: `An object is placed $30\\text{ cm}$ in front of a convex lens of focal length $15\\text{ cm}$. What is the magnification produced by the lens?`,
      opts: ['$-1$', '$+1$', '$-2$', '$+2$'],
      ans: 'A',
      sol: `Since $u = -30\\text{ cm} = -2f$, the image forms at $v = +2f = +30\\text{ cm}$. Magnification $m = \\frac{v}{u} = \\frac{30}{-30} = -1.$`,
    },
    {
      chapter: 'Wave Optics',
      topic: 'Young Double Slit Experiment',
      q: `In Young's double-slit experiment, the slit separation is $1\\text{ mm}$, screen distance is $1\\text{ m}$, and wavelength is $600\\text{ nm}$. What is the fringe width $\\beta$?`,
      opts: ['$0.3\\text{ mm}$', '$0.6\\text{ mm}$', '$1.2\\text{ mm}$', '$6.0\\text{ mm}$'],
      ans: 'B',
      sol: `Fringe width $$\\beta = \\frac{\\lambda D}{d} = \\frac{600 \\times 10^{-9} \\times 1}{1 \\times 10^{-3}} = 6 \\times 10^{-4}\\text{ m} = 0.6\\text{ mm}.$$`,
    },
    {
      chapter: 'Magnetism',
      topic: 'Lorentz Force',
      q: `A proton enters a uniform magnetic field $\\vec{B}$ perpendicularly with speed $v$ and traces a circular path of radius $R$. If an $\\alpha$-particle enters the same field perpendicularly with the same speed $v$, its radius will be:`,
      opts: ['$R/2$', '$R$', '$2R$', '$4R$'],
      ans: 'C',
      sol: `Radius $r = \\frac{mv}{qB}$. For an $\\alpha$-particle, $m_\\alpha = 4m_p$ and $q_\\alpha = 2q_p$, so $r_\\alpha = \\frac{4}{2}R = 2R.$`,
    },
    {
      chapter: 'Electromagnetic Induction',
      topic: 'Faraday Law',
      q: `Magnetic flux linked with a coil of resistance $5\\,\\Omega$ varies with time as $\\Phi(t) = 3t^2 + 4t + 2$ (in Wb). What is the magnitude of induced current at $t = 2\\text{ s}$?`,
      opts: ['$1.6\\text{ A}$', '$2.4\\text{ A}$', '$3.2\\text{ A}$', '$4.0\\text{ A}$'],
      ans: 'C',
      sol: `Induced emf $|\\varepsilon| = \\left|\\frac{d\\Phi}{dt}\\right| = 6t + 4$. At $t = 2\\text{ s}$, $|\\varepsilon| = 16\\text{ V}$, hence $I = \\frac{16}{5} = 3.2\\text{ A}.$`,
    },
    {
      chapter: 'Alternating Current',
      topic: 'Series LCR Resonance',
      q: `In a series $LCR$ circuit with $L = 10\\text{ mH}$ and $C = 10\\,\\mu\\text{F}$, what is the angular resonant frequency $\\omega_0$?`,
      opts: ['$10^3\\text{ rad/s}$', '$\\sqrt{10} \\times 10^3\\text{ rad/s}$', '$10^4\\text{ rad/s}$', '$10^5\\text{ rad/s}$'],
      ans: 'B',
      sol: `$$\\omega_0 = \\frac{1}{\\sqrt{LC}} = \\frac{1}{\\sqrt{10^{-2} \\times 10^{-5}}} = \\frac{1}{\\sqrt{10^{-7}}} = \\sqrt{10} \\times 10^3\\text{ rad/s}.$$`,
    },
    {
      chapter: 'Capacitors',
      topic: 'Energy Stored',
      q: `A $4\\,\\mu\\text{F}$ capacitor is charged to $100\\text{ V}$ and then disconnected from the battery. It is then connected in parallel to an uncharged $4\\,\\mu\\text{F}$ capacitor. Find the loss of electrostatic energy.`,
      opts: ['$0.01\\text{ J}$', '$0.02\\text{ J}$', '$0.04\\text{ J}$', '$0.005\\text{ J}$'],
      ans: 'A',
      sol: `Energy loss $\\Delta U = \\frac{1}{2}\\frac{C_1 C_2}{C_1 + C_2}(V_1 - V_2)^2 = \\frac{1}{2} \\times 2\\times 10^{-6} \\times 100^2 = 0.01\\text{ J}.$`,
    },
    {
      chapter: 'Fluid Mechanics',
      topic: 'Bernoulli Principle',
      q: `Water flows horizontally through a pipe of varying cross-section. At a point where the speed is $2\\text{ m/s}$, the pressure is $P_1$. At a narrower section where the speed is $4\\text{ m/s}$, the pressure drops by ($\\rho = 1000\\text{ kg/m}^3$):`,
      opts: ['$2000\\text{ Pa}$', '$4000\\text{ Pa}$', '$6000\\text{ Pa}$', '$8000\\text{ Pa}$'],
      ans: 'C',
      sol: `By Bernoulli's theorem, $P_1 - P_2 = \\frac{1}{2}\\rho(v_2^2 - v_1^2) = \\frac{1}{2}(1000)(16 - 4) = 6000\\text{ Pa}.$`,
    },
    {
      chapter: 'Semiconductors',
      topic: 'Logic Gates',
      q: `A logic circuit has output $Y = \\overline{A \\cdot B}$ fed into both inputs of a second identical NAND gate. The overall gate behaves as:`,
      opts: ['OR gate', 'AND gate', 'NOR gate', 'XOR gate'],
      ans: 'B',
      sol: `The second NAND gate with tied inputs acts as a NOT gate. Therefore $Y_{\\text{out}} = \\overline{\\overline{A \\cdot B}} = A \\cdot B$, which is an AND gate.`,
    },
    {
      chapter: 'Work, Energy & Power',
      topic: 'Work-Energy Theorem',
      q: `A force $F(x) = (3x^2 + 2x)\\text{ N}$ acts on a particle along the $x$-axis from $x = 0$ to $x = 2\\text{ m}$. What is the work done by the force?`,
      opts: ['$8\\text{ J}$', '$10\\text{ J}$', '$12\\text{ J}$', '$16\\text{ J}$'],
      ans: 'C',
      sol: `$$W = \\int_0^2 (3x^2 + 2x)\\,dx = \\left[x^3 + x^2\\right]_0^2 = 8 + 4 = 12\\text{ J}.$$`,
    },
    {
      chapter: 'Units & Dimensions',
      topic: 'Dimensional Analysis',
      q: `The dimensional formula of magnetic permeability $\\mu_0$ is:`,
      opts: ['$[M L T^{-2} A^{-2}]$', '$[M L^2 T^{-2} A^{-2}]$', '$[M L T^{-1} A^{-2}]$', '$[M L^{-1} T^{-2} A^{2}]$'],
      ans: 'A',
      sol: `From $F/L = \\frac{\\mu_0 I_1 I_2}{2\\pi d}$, $[\\mu_0] = \\frac{[F]}{[I]^2} = [M L T^{-2} A^{-2}].$`,
    },
    {
      chapter: 'Atomic Physics',
      topic: 'Bohr Model',
      q: `In the Bohr model of the hydrogen atom, the ratio of the radius of the $3\\text{rd}$ orbit to that of the $1\\text{st}$ orbit is:`,
      opts: ['$3:1$', '$6:1$', '$9:1$', '$27:1$'],
      ans: 'C',
      sol: `Since $r_n \\propto n^2$, we have $\\frac{r_3}{r_1} = \\frac{3^2}{1^2} = 9:1.$`,
    },
  ];

  const numericals: Array<{
    chapter: string;
    topic: string;
    q: string;
    ans: string;
    sol: string;
  }> = [
    {
      chapter: 'Work, Energy & Power',
      topic: 'Elastic Collision',
      q: `A $2\\text{ kg}$ ball moving at $6\\text{ m/s}$ collides head-on elastically with a stationary $4\\text{ kg}$ ball. Find the speed (in $\\text{m/s}$) of the $4\\text{ kg}$ ball immediately after the collision.`,
      ans: '4',
      sol: `For an elastic head-on collision with $u_2 = 0$, $$v_2 = \\frac{2m_1}{m_1 + m_2}u_1 = \\frac{2(2)}{2 + 4}(6) = 4\\text{ m/s}.$$`,
    },
    {
      chapter: 'Kinetic Theory of Gases',
      topic: 'RMS Speed',
      q: `At $300\\text{ K}$, the rms speed of gas molecules is $v$. At what temperature (in Kelvin) will the rms speed become $2v$?`,
      ans: '1200',
      sol: `Since $v_{\\text{rms}} \\propto \\sqrt{T}$, doubling the speed requires $T_2 = 4T_1 = 4 \\times 300 = 1200\\text{ K}.$`,
    },
    {
      chapter: 'Electrostatics',
      topic: 'Electric Dipole',
      q: `An electric dipole of moment $p = 2 \\times 10^{-6}\\text{ C}\\cdot\\text{m}$ is placed at $30^\\circ$ to a uniform electric field $E = 5 \\times 10^6\\text{ N/C}$. Find the magnitude of the torque acting on it in $\\text{N}\\cdot\\text{m}$.`,
      ans: '5',
      sol: `Torque $\\tau = pE\\sin 30^\\circ = (2 \\times 10^{-6})(5 \\times 10^6)(0.5) = 5\\text{ N}\\cdot\\text{m}.$`,
    },
    {
      chapter: 'Nuclear Physics',
      topic: 'Radioactive Decay',
      q: `A radioactive sample has a half-life of $10\\text{ days}$. What percentage of the original sample remains undecayed after $30\\text{ days}$?`,
      ans: '12.5',
      sol: `Number of half-lives $n = 30/10 = 3$. Remaining fraction is $(1/2)^3 = 1/8 = 12.5\\%.$`,
    },
    {
      chapter: 'Waves & Sound',
      topic: 'Organ Pipe',
      q: `A closed organ pipe of length $0.85\\text{ m}$ resonates in its fundamental mode. If the speed of sound in air is $340\\text{ m/s}$, find its fundamental frequency in $\\text{Hz}$.`,
      ans: '100',
      sol: `For a closed organ pipe, $$f_1 = \\frac{v}{4L} = \\frac{340}{4 \\times 0.85} = 100\\text{ Hz}.$$`,
    },
  ];

  const out: RawQuestion[] = [];
  mcqs.forEach((m, idx) => {
    const qNo = idx + 1;
    out.push({
      id: `PHY-A-${qNo}`,
      qNo,
      subject: 'Physics',
      section: 'A',
      type: 'MCQ',
      chapter: m.chapter,
      topic: m.topic,
      sourceTag: 'JEE Main 2027 Pattern',
      questionHtml: m.q,
      options: [
        { key: 'A', html: m.opts[0] },
        { key: 'B', html: m.opts[1] },
        { key: 'C', html: m.opts[2] },
        { key: 'D', html: m.opts[3] },
      ],
      correctAnswer: m.ans,
      solutionHtml: m.sol,
    });
  });

  numericals.forEach((n, idx) => {
    const qNo = 21 + idx;
    out.push({
      id: `PHY-B-${qNo}`,
      qNo,
      subject: 'Physics',
      section: 'B',
      type: 'NUMERICAL',
      chapter: n.chapter,
      topic: n.topic,
      sourceTag: 'JEE Main 2027 Pattern',
      questionHtml: n.q,
      options: [],
      correctAnswer: n.ans,
      solutionHtml: n.sol,
    });
  });

  return out;
}

function buildChemistryQuestions(): RawQuestion[] {
  const mcqs: Array<{
    chapter: string;
    topic: string;
    q: string;
    opts: [string, string, string, string];
    ans: 'A' | 'B' | 'C' | 'D';
    sol: string;
  }> = [
    {
      chapter: 'Organic Chemistry',
      topic: 'IUPAC Nomenclature',
      q: `Identify the correct IUPAC name of the aromatic compound shown below:${BENZENE_SVG}`,
      opts: ['1-methyl-2-nitrobenzene', '2-methyl-1-nitrobenzene', '1-nitro-3-methylbenzene', '4-nitrotoluene'],
      ans: 'A',
      sol: `Alphabetical priority gives $-\\text{CH}_3$ (methyl) locant $1$ and $-\\text{NO}_2$ (nitro) locant $2$, giving **1-methyl-2-nitrobenzene** (2-nitrotoluene).`,
    },
    {
      chapter: 'Chemical Bonding',
      topic: 'VSEPR Theory',
      q: `According to VSEPR theory, the molecular geometry of $\\text{XeF}_4$ is:`,
      opts: ['Tetrahedral', 'Square planar', 'See-saw', 'Octahedral'],
      ans: 'B',
      sol: `Xenon in $\\text{XeF}_4$ has $4$ bond pairs and $2$ lone pairs ($sp^3d^2$ hybridization). The two lone pairs occupy axial positions, resulting in a **square planar** geometry.`,
    },
    {
      chapter: 'Chemical Kinetics',
      topic: 'First Order Reaction',
      q: `A first-order reaction has a rate constant $k = 6.93 \\times 10^{-3}\\text{ s}^{-1}$. What is its half-life $t_{1/2}$?`,
      opts: ['$50\\text{ s}$', '$100\\text{ s}$', '$200\\text{ s}$', '$693\\text{ s}$'],
      ans: 'B',
      sol: `For a first-order reaction, $$t_{1/2} = \\frac{0.693}{k} = \\frac{0.693}{6.93 \\times 10^{-3}} = 100\\text{ s}.$$`,
    },
    {
      chapter: 'Electrochemistry',
      topic: 'Nernst Equation',
      q: `For a Daniell cell $\\text{Zn}|\\text{Zn}^{2+}(1\\text{ M})||\\text{Cu}^{2+}(1\\text{ M})|\\text{Cu}$, given $E^\\circ_{\\text{Zn}^{2+}/\\text{Zn}} = -0.76\\text{ V}$ and $E^\\circ_{\\text{Cu}^{2+}/\\text{Cu}} = +0.34\\text{ V}$, the standard cell EMF $E^\\circ_{\\text{cell}}$ is:`,
      opts: ['$0.42\\text{ V}$', '$1.10\\text{ V}$', '$-1.10\\text{ V}$', '$0.76\\text{ V}$'],
      ans: 'B',
      sol: `$$E^\\circ_{\\text{cell}} = E^\\circ_{\\text{cathode}} - E^\\circ_{\\text{anode}} = 0.34 - (-0.76) = 1.10\\text{ V}.$$`,
    },
    {
      chapter: 'Coordination Compounds',
      topic: 'Crystal Field Theory',
      q: `The spin-only magnetic moment of $[\\text{Fe(CN)}_6]^{4-}$ is:`,
      opts: ['$0\\text{ BM}$', '$1.73\\text{ BM}$', '$4.90\\text{ BM}$', '$5.92\\text{ BM}$'],
      ans: 'A',
      sol: `$\\text{Fe}^{2+}$ is $3d^6$. Because $\\text{CN}^-$ is a strong-field ligand, all $6$ electrons pair up in $t_{2g}^6 e_g^0$ leaving $n = 0$ unpaired electrons, so $\\mu = 0\\text{ BM}.$`,
    },
    {
      chapter: 'Ionic Equilibrium',
      topic: 'pH Calculation',
      q: `What is the pH of a $10^{-3}\\text{ M}$ aqueous solution of $\\text{HCl}$ at $298\\text{ K}$?`,
      opts: ['$1$', '$2$', '$3$', '$11$'],
      ans: 'C',
      sol: `Since $\\text{HCl}$ is a strong monoprotic acid, $[\\text{H}^+] = 10^{-3}\\text{ M}$ and $\\text{pH} = -\\log_{10}(10^{-3}) = 3.$`,
    },
    {
      chapter: 'Thermodynamics',
      topic: 'Gibbs Free Energy',
      q: `A reaction is spontaneous at all temperatures when:`,
      opts: ['$\\Delta H < 0$ and $\\Delta S > 0$', '$\\Delta H > 0$ and $\\Delta S < 0$', '$\\Delta H < 0$ and $\\Delta S < 0$', '$\\Delta H > 0$ and $\\Delta S > 0$'],
      ans: 'A',
      sol: `From $\\Delta G = \\Delta H - T\\Delta S$, $\\Delta G < 0$ for all $T > 0$ when $\\Delta H < 0$ and $\\Delta S > 0.$`,
    },
    {
      chapter: 'Atomic Structure',
      topic: 'Quantum Numbers',
      q: `How many orbitals are possible in the shell with principal quantum number $n = 3$?`,
      opts: ['$3$', '$6$', '$9$', '$18$'],
      ans: 'C',
      sol: `Total orbitals in shell $n$ is $n^2 = 3^2 = 9$ (one $3s$, three $3p$, and five $3d$ orbitals).`,
    },
    {
      chapter: 'Solutions',
      topic: 'Colligative Properties',
      q: `Which aqueous solution of equal molality ($0.1\\text{ m}$) exhibits the highest boiling point elevation assuming complete dissociation?`,
      opts: ['Glucose', '$\\text{NaCl}$', '$\\text{CaCl}_2$', '$\\text{Al}_2(\\text{SO}_4)_3$'],
      ans: 'D',
      sol: `$\\Delta T_b = i K_b m$. The van't Hoff factor $i$ is largest for $\\text{Al}_2(\\text{SO}_4)_3$ ($i = 5$).`,
    },
    {
      chapter: 'Aldehydes & Ketones',
      topic: 'Cannizzaro Reaction',
      q: `Which of the following aldehydes undergoes Cannizzaro reaction upon heating with concentrated $\\text{NaOH}$?`,
      opts: ['Acetaldehyde', 'Propanal', 'Benzaldehyde', 'Butanal'],
      ans: 'C',
      sol: `Cannizzaro reaction occurs with aldehydes lacking an $\\alpha$-hydrogen. Benzaldehyde ($\\text{C}_6\\text{H}_5\\text{CHO}$) has no $\\alpha$-hydrogen.`,
    },
    {
      chapter: 'Periodic Properties',
      topic: 'Ionization Enthalpy',
      q: `Which element among the following has the highest first ionization enthalpy?`,
      opts: ['$\\text{B}$', '$\\text{C}$', '$\\text{N}$', '$\\text{O}$'],
      ans: 'C',
      sol: `Nitrogen ($1s^2 2s^2 2p^3$) possesses a half-filled $2p$ subshell with extra exchange stability, making its $IE_1$ higher than oxygen ($2p^4$).`,
    },
    {
      chapter: 'Hydrocarbons',
      topic: 'Aromaticity',
      q: `According to Hückel's rule, a planar, cyclic, fully conjugated system is aromatic if it contains how many $\\pi$ electrons?`,
      opts: ['$4n$', '$4n + 2$', '$2n$', '$2n + 1$'],
      ans: 'B',
      sol: `Hückel's rule requires $(4n + 2)\\,\\pi$ electrons for aromatic stabilization ($n = 0, 1, 2, \\dots$).`,
    },
    {
      chapter: 'd & f Block Elements',
      topic: 'Oxidation States',
      q: `The oxidation state of manganese in potassium permanganate ($\\text{KMnO}_4$) is:`,
      opts: ['$+4$', '$+5$', '$+6$', '$+7$'],
      ans: 'D',
      sol: `$+1 + x + 4(-2) = 0 \\implies x = +7.$`,
    },
    {
      chapter: 'Amines',
      topic: 'Basicity in Aqueous Medium',
      q: `In aqueous solution, which methyl-substituted amine is the strongest base?`,
      opts: ['$\\text{NH}_3$', '$\\text{CH}_3\\text{NH}_2$', '$(\\text{CH}_3)_2\\text{NH}$', '$(\\text{CH}_3)_3\\text{N}$'],
      ans: 'C',
      sol: `Due to the combined balance of $+I$ effect, solvation energy, and steric hindrance in water, $(\\text{CH}_3)_2\\text{NH}$ (secondary amine) is the strongest base.`,
    },
    {
      chapter: 'Biomolecules',
      topic: 'Carbohydrates',
      q: `Which of the following disaccharides is a non-reducing sugar?`,
      opts: ['Maltose', 'Lactose', 'Sucrose', 'Cellobiose'],
      ans: 'C',
      sol: `In sucrose, the $\\alpha$-C1 of glucose is glycosidically linked to $\\beta$-C2 of fructose, leaving no free hemiacetal/hemiketal group.`,
    },
    {
      chapter: 'Chemical Equilibrium',
      topic: 'Relation of Kp and Kc',
      q: `For the gaseous reaction $\\text{N}_2(g) + 3\\text{H}_2(g) \\rightleftharpoons 2\\text{NH}_3(g)$, the relation between $K_p$ and $K_c$ is:`,
      opts: ['$K_p = K_c(RT)^2$', '$K_p = K_c(RT)^{-2}$', '$K_p = K_c(RT)^{-1}$', '$K_p = K_c$'],
      ans: 'B',
      sol: `$\\Delta n_g = 2 - (1 + 3) = -2$, therefore $K_p = K_c(RT)^{-2}.$`,
    },
    {
      chapter: 'Haloalkanes',
      topic: 'SN2 Reactivity',
      q: `Which alkyl halide reacts fastest with $\\text{OH}^-$ via an $\\text{S}_\\text{N}2$ mechanism?`,
      opts: ['$\\text{CH}_3\\text{Br}$', '$\\text{CH}_3\\text{CH}_2\\text{Br}$', '$(\\text{CH}_3)_2\\text{CHBr}$', '$(\\text{CH}_3)_3\\text{CBr}$'],
      ans: 'A',
      sol: `$\\text{S}_\\text{N}2$ rate increases with decreasing steric hindrance at the $\\alpha$-carbon, so methyl bromide ($\\text{CH}_3\\text{Br}$) is fastest.`,
    },
    {
      chapter: 'p-Block Elements',
      topic: 'Oxoacids of Phosphorus',
      q: `What is the basicity (number of ionizable protons) of hypophosphorous acid ($\\text{H}_3\\text{PO}_2$)?`,
      opts: ['$1$', '$2$', '$3$', '$4$'],
      ans: 'A',
      sol: `$\\text{H}_3\\text{PO}_2$ has one $\\text{P}=\\text{O}$, two $\\text{P}-\\text{H}$, and only one $\\text{P}-\\text{OH}$ bond; hence it is monobasic (basicity $= 1$).`,
    },
    {
      chapter: 'Alcohols, Phenols & Ethers',
      topic: 'Acidic Strength',
      q: `Which compound among the following is the most acidic?`,
      opts: ['Ethanol', 'Phenol', '$p$-Cresol', '$p$-Nitrophenol'],
      ans: 'D',
      sol: `The strongly electron-withdrawing $-\\text{NO}_2$ group ($-M, -I$) at the para position stabilizes the phenoxide ion most effectively.`,
    },
    {
      chapter: 'Redox Reactions',
      topic: 'Equivalent Weight',
      q: `In acidic medium, $\\text{Cr}_2\\text{O}_7^{2-}$ is reduced to $\\text{Cr}^{3+}$. The $n$-factor of $\\text{K}_2\\text{Cr}_2\\text{O}_7$ in this redox reaction is:`,
      opts: ['$2$', '$3$', '$5$', '$6$'],
      ans: 'D',
      sol: `Each Cr changes from $+6$ to $+3$ ($\\Delta = 3$). For two Cr atoms per formula unit, total electrons gained $n = 2 \\times 3 = 6.$`,
    },
  ];

  const numericals: Array<{
    chapter: string;
    topic: string;
    q: string;
    ans: string;
    sol: string;
  }> = [
    {
      chapter: 'Mole Concept',
      topic: 'Molarity',
      q: `How many grams of $\\text{NaOH}$ (molar mass $40\\text{ g/mol}$) are required to prepare $500\\text{ mL}$ of a $0.5\\text{ M}$ aqueous solution?`,
      ans: '10',
      sol: `Moles $= M \\times V(\\text{L}) = 0.5 \\times 0.5 = 0.25\\text{ mol}$. Mass $= 0.25 \\times 40 = 10\\text{ g}.$`,
    },
    {
      chapter: 'Chemical Bonding',
      topic: 'Bond Order',
      q: `According to Molecular Orbital Theory, what is the bond order of the $\\text{O}_2^+$ ion?`,
      ans: '2.5',
      sol: `$\\text{O}_2^+$ has $15$ electrons: $10$ bonding and $5$ antibonding. Bond order $= \\frac{10 - 5}{2} = 2.5.$`,
    },
    {
      chapter: 'Electrochemistry',
      topic: 'Faraday Law',
      q: `How many Faradays of electricity are required to deposit $2\\text{ moles}$ of $\\text{Al}$ from molten $\\text{Al}_2\\text{O}_3$?`,
      ans: '6',
      sol: `$\\text{Al}^{3+} + 3e^- \\to \\text{Al}$. Depositing $1\\text{ mol}$ requires $3\\text{ F}$, so $2\\text{ mol}$ requires $6\\text{ F}.$`,
    },
    {
      chapter: 'Organic Chemistry',
      topic: 'Degree of Unsaturation',
      q: `Calculate the Double Bond Equivalent (Degree of Unsaturation) for benzene ($\\text{C}_6\\text{H}_6$).`,
      ans: '4',
      sol: `$\\text{DBE} = C + 1 - \\frac{H}{2} = 6 + 1 - 3 = 4$ (one ring plus three $\\pi$ bonds).`,
    },
    {
      chapter: 'Chemical Equilibrium',
      topic: 'Law of Mass Action',
      q: `For the reaction $A \\rightleftharpoons B$, $K_c = 4$. If the reaction starts with $[A]_0 = 5\\text{ M}$ and $[B]_0 = 0$, find the equilibrium concentration of $B$ in $\\text{mol/L}$.`,
      ans: '4',
      sol: `Let $x$ be converted: $\\frac{x}{5 - x} = 4 \\implies x = 20 - 4x \\implies 5x = 20 \\implies x = 4\\text{ M}.$`,
    },
  ];

  const out: RawQuestion[] = [];
  mcqs.forEach((m, idx) => {
    const qNo = 26 + idx;
    out.push({
      id: `CHE-A-${qNo}`,
      qNo,
      subject: 'Chemistry',
      section: 'A',
      type: 'MCQ',
      chapter: m.chapter,
      topic: m.topic,
      sourceTag: 'JEE Main 2027 Pattern',
      questionHtml: m.q,
      options: [
        { key: 'A', html: m.opts[0] },
        { key: 'B', html: m.opts[1] },
        { key: 'C', html: m.opts[2] },
        { key: 'D', html: m.opts[3] },
      ],
      correctAnswer: m.ans,
      solutionHtml: m.sol,
    });
  });

  numericals.forEach((n, idx) => {
    const qNo = 46 + idx;
    out.push({
      id: `CHE-B-${qNo}`,
      qNo,
      subject: 'Chemistry',
      section: 'B',
      type: 'NUMERICAL',
      chapter: n.chapter,
      topic: n.topic,
      sourceTag: 'JEE Main 2027 Pattern',
      questionHtml: n.q,
      options: [],
      correctAnswer: n.ans,
      solutionHtml: n.sol,
    });
  });

  return out;
}

function buildMathQuestions(): RawQuestion[] {
  const mcqs: Array<{
    chapter: string;
    topic: string;
    q: string;
    opts: [string, string, string, string];
    ans: 'A' | 'B' | 'C' | 'D';
    sol: string;
  }> = [
    {
      chapter: 'Conic Sections',
      topic: 'Parabola',
      q: `For the parabola $y^2 = 12x$ illustrated below with focus $S(a, 0)$, what is the length of its latus rectum?${PARABOLA_SVG}`,
      opts: ['$3$', '$6$', '$12$', '$24$'],
      ans: 'C',
      sol: `Comparing $y^2 = 12x$ with $y^2 = 4ax$, we get $4a = 12$. The length of the latus rectum is $4a = 12.$`,
    },
    {
      chapter: 'Definite Integration',
      topic: 'King Property',
      q: `Evaluate the definite integral: $$I = \\int_0^{\\pi/2} \\frac{\\sin x}{\\sin x + \\cos x}\\,dx$$`,
      opts: ['$\\dfrac{\\pi}{4}$', '$\\dfrac{\\pi}{2}$', '$\\pi$', '$\\dfrac{\\pi}{8}$'],
      ans: 'A',
      sol: `Using $\\int_0^a f(x)\\,dx = \\int_0^a f(a - x)\\,dx$, we get $I = \\int_0^{\\pi/2} \\frac{\\cos x}{\\sin x + \\cos x}\\,dx$. Adding gives $2I = \\int_0^{\\pi/2} 1\\,dx = \\frac{\\pi}{2} \\implies I = \\frac{\\pi}{4}.$`,
    },
    {
      chapter: 'Limits & Continuity',
      topic: 'Standard Limits',
      q: `Evaluate $\\displaystyle \\lim_{x \\to 0} \\frac{1 - \\cos(4x)}{x^2}$:`,
      opts: ['$2$', '$4$', '$8$', '$16$'],
      ans: 'C',
      sol: `$\\frac{1 - \\cos(4x)}{x^2} = \\frac{2\\sin^2(2x)}{x^2} = 8\\left(\\frac{\\sin 2x}{2x}\\right)^2 \\to 8$ as $x \\to 0.$`,
    },
    {
      chapter: 'Quadratic Equations',
      topic: 'Sum and Product of Roots',
      q: `If $\\alpha$ and $\\beta$ are roots of $x^2 - 5x + 6 = 0$, what is the value of $\\alpha^2 + \\beta^2$?`,
      opts: ['$11$', '$13$', '$19$', '$25$'],
      ans: 'B',
      sol: `$\\alpha + \\beta = 5$ and $\\alpha\\beta = 6$. Therefore $\\alpha^2 + \\beta^2 = (\\alpha + \\beta)^2 - 2\\alpha\\beta = 25 - 12 = 13.$`,
    },
    {
      chapter: 'Matrices & Determinants',
      topic: 'Adjoint Determinant',
      q: `If $A$ is a $3 \\times 3$ non-singular matrix with $|A| = 4$, what is the value of $|\\text{adj}(A)|$?`,
      opts: ['$4$', '$8$', '$16$', '$64$'],
      ans: 'C',
      sol: `For an $n \\times n$ matrix, $|\\text{adj}(A)| = |A|^{n-1} = 4^{3-1} = 16.$`,
    },
    {
      chapter: 'Complex Numbers',
      topic: 'Modulus & Argument',
      q: `What is the modulus of the complex number $z = \\dfrac{3 + 4i}{1 - i}$?`,
      opts: ['$\\dfrac{5}{\\sqrt{2}}$', '$5\\sqrt{2}$', '$\\dfrac{7}{\\sqrt{2}}$', '$5$'],
      ans: 'A',
      sol: `$|z| = \\frac{|3 + 4i|}{|1 - i|} = \\frac{\\sqrt{9 + 16}}{\\sqrt{1 + 1}} = \\frac{5}{\\sqrt{2}}.$`,
    },
    {
      chapter: 'Vectors',
      topic: 'Dot Product',
      q: `If $\\vec{a} = 2\\hat{i} + \\lambda\\hat{j} + \\hat{k}$ and $\\vec{b} = \\hat{i} - 2\\hat{j} + 4\\hat{k}$ are perpendicular, find $\\lambda$.`,
      opts: ['$1$', '$2$', '$3$', '$-3$'],
      ans: 'C',
      sol: `$\\vec{a}\\cdot\\vec{b} = 2(1) + \\lambda(-2) + 1(4) = 0 \\implies 6 - 2\\lambda = 0 \\implies \\lambda = 3.$`,
    },
    {
      chapter: '3D Geometry',
      topic: 'Direction Cosines',
      q: `A line makes equal acute angles with all three coordinate axes. The cosine of this angle is:`,
      opts: ['$\\dfrac{1}{3}$', '$\\dfrac{1}{\\sqrt{3}}$', '$\\dfrac{1}{\\sqrt{2}}$', '$\\dfrac{\\sqrt{3}}{2}$'],
      ans: 'B',
      sol: `Since $l^2 + m^2 + n^2 = 1$ and $l = m = n > 0$, we get $3l^2 = 1 \\implies l = \\frac{1}{\\sqrt{3}}.$`,
    },
    {
      chapter: 'Probability',
      topic: 'Conditional Probability',
      q: `Two fair dice are thrown simultaneously. What is the probability that the sum of the numbers obtained is $8$?`,
      opts: ['$\\dfrac{1}{9}$', '$\\dfrac{5}{36}$', '$\\dfrac{1}{6}$', '$\\dfrac{7}{36}$'],
      ans: 'B',
      sol: `Favorable outcomes for sum $8$ are $(2,6),(3,5),(4,4),(5,3),(6,2)$ — $5$ out of $36$, so $P = \\frac{5}{36}.$`,
    },
    {
      chapter: 'Sequences & Series',
      topic: 'Infinite GP',
      q: `Find the sum of the infinite geometric series $1 + \\dfrac{1}{3} + \\dfrac{1}{9} + \\dfrac{1}{27} + \\cdots$`,
      opts: ['$\\dfrac{4}{3}$', '$\\dfrac{3}{2}$', '$2$', '$3$'],
      ans: 'B',
      sol: `$S_\\infty = \\frac{a}{1 - r} = \\frac{1}{1 - 1/3} = \\frac{3}{2}.$`,
    },
    {
      chapter: 'Binomial Theorem',
      topic: 'Independent Term',
      q: `The term independent of $x$ in the expansion of $\\left(x + \\dfrac{1}{x}\\right)^6$ is:`,
      opts: ['$10$', '$15$', '$20$', '$30$'],
      ans: 'C',
      sol: `General term $T_{r+1} = \\binom{6}{r} x^{6-2r}$. Setting $6 - 2r = 0 \\implies r = 3$, giving $\\binom{6}{3} = 20.$`,
    },
    {
      chapter: 'Differential Equations',
      topic: 'Order and Degree',
      q: `What are the order and degree respectively of the differential equation $\\left(\\dfrac{d^2y}{dx^2}\\right)^3 + \\left(\\dfrac{dy}{dx}\\right)^4 + y = 0$?`,
      opts: ['Order $2$, Degree $3$', 'Order $3$, Degree $2$', 'Order $2$, Degree $4$', 'Order $4$, Degree $2$'],
      ans: 'A',
      sol: `The highest derivative is $\\frac{d^2y}{dx^2}$ (order $2$), and its exponent is $3$ (degree $3$).`,
    },
    {
      chapter: 'Straight Lines',
      topic: 'Perpendicular Distance',
      q: `What is the perpendicular distance of the point $(3, 4)$ from the line $3x + 4y - 5 = 0$?`,
      opts: ['$2$', '$3$', '$4$', '$5$'],
      ans: 'C',
      sol: `$$d = \\frac{|3(3) + 4(4) - 5|}{\\sqrt{3^2 + 4^2}} = \\frac{|9 + 16 - 5|}{5} = \\frac{20}{5} = 4.$$`,
    },
    {
      chapter: 'Circles',
      topic: 'Center and Radius',
      q: `What is the radius of the circle $x^2 + y^2 - 6x + 8y - 11 = 0$?`,
      opts: ['$4$', '$5$', '$6$', '$7$'],
      ans: 'C',
      sol: `Here $g = -3, f = 4, c = -11$. Radius $r = \\sqrt{g^2 + f^2 - c} = \\sqrt{9 + 16 + 11} = \\sqrt{36} = 6.$`,
    },
    {
      chapter: 'Permutations & Combinations',
      topic: 'Word Arrangements',
      q: `In how many distinct ways can the letters of the word $\\text{LEVEL}$ be arranged?`,
      opts: ['$15$', '$30$', '$60$', '$120$'],
      ans: 'B',
      sol: `Total letters $= 5$ with $L$ repeated twice and $E$ repeated twice: $\\frac{5!}{2!\\,2!} = \\frac{120}{4} = 30.$`,
    },
    {
      chapter: 'Trigonometry',
      topic: 'Inverse Trigonometric Functions',
      q: `What is the principal value of $\\sin^{-1}\\left(\\dfrac{\\sqrt{3}}{2}\\right) + \\cos^{-1}\\left(\\dfrac{1}{2}\\right)$?`,
      opts: ['$\\dfrac{\\pi}{3}$', '$\\dfrac{\\pi}{2}$', '$\\dfrac{2\\pi}{3}$', '$\\pi$'],
      ans: 'C',
      sol: `$\\sin^{-1}(\\sqrt{3}/2) = \\frac{\\pi}{3}$ and $\\cos^{-1}(1/2) = \\frac{\\pi}{3}$, so their sum is $\\frac{2\\pi}{3}.$`,
    },
    {
      chapter: 'Application of Derivatives',
      topic: 'Maxima & Minima',
      q: `The minimum value of the function $f(x) = x^2 - 6x + 14$ for $x \\in \\mathbb{R}$ is:`,
      opts: ['$3$', '$5$', '$8$', '$14$'],
      ans: 'B',
      sol: `Completing the square: $f(x) = (x - 3)^2 + 5 \\ge 5$. The minimum value is $5$ at $x = 3.$`,
    },
    {
      chapter: 'Statistics',
      topic: 'Variance',
      q: `The variance of the first $5$ natural numbers $\\{1, 2, 3, 4, 5\\}$ is:`,
      opts: ['$1$', '$2$', '$2.5$', '$3$'],
      ans: 'B',
      sol: `For the first $n$ natural numbers, $\\sigma^2 = \\frac{n^2 - 1}{12} = \\frac{25 - 1}{12} = 2.$`,
    },
    {
      chapter: 'Sets & Relations',
      topic: 'Cardinality',
      q: `If $n(A) = 25$, $n(B) = 20$, and $n(A \\cup B) = 37$, then $n(A \\cap B)$ equals:`,
      opts: ['$6$', '$8$', '$10$', '$12$'],
      ans: 'B',
      sol: `$n(A \\cap B) = n(A) + n(B) - n(A \\cup B) = 25 + 20 - 37 = 8.$`,
    },
    {
      chapter: 'Differentiation',
      topic: 'Chain Rule',
      q: `If $y = \\ln(\\sin x)$, then $\\dfrac{dy}{dx}$ is equal to:`,
      opts: ['$\\tan x$', '$\\cot x$', '$\\sec x$', '$-\\cot x$'],
      ans: 'B',
      sol: `$\\frac{dy}{dx} = \\frac{1}{\\sin x} \\cdot \\cos x = \\cot x.$`,
    },
  ];

  const numericals: Array<{
    chapter: string;
    topic: string;
    q: string;
    ans: string;
    sol: string;
  }> = [
    {
      chapter: 'Definite Integration',
      topic: 'Area Under Curve',
      q: `Find the exact value of $\\displaystyle \\int_0^3 (2x + 1)\\,dx$.`,
      ans: '12',
      sol: `$\\left[x^2 + x\\right]_0^3 = 9 + 3 = 12.$`,
    },
    {
      chapter: 'Matrices & Determinants',
      topic: 'Determinant Evaluation',
      q: `Evaluate the determinant $\\begin{vmatrix} 5 & 2 \\\\ 3 & 4 \\end{vmatrix}$.`,
      ans: '14',
      sol: `$5(4) - 2(3) = 20 - 6 = 14.$`,
    },
    {
      chapter: 'Permutations & Combinations',
      topic: 'Combinations',
      q: `If $\\binom{n}{2} = 28$, find the positive integer value of $n$.`,
      ans: '8',
      sol: `$\\frac{n(n - 1)}{2} = 28 \\implies n^2 - n - 56 = 0 \\implies (n - 8)(n + 7) = 0 \\implies n = 8.$`,
    },
    {
      chapter: 'Sequences & Series',
      topic: 'Arithmetic Progression',
      q: `The sum of the first $10$ terms of the AP $2, 5, 8, 11, \\dots$ is:`,
      ans: '155',
      sol: `$S_{10} = \\frac{10}{2}[2(2) + (10 - 1)(3)] = 5(4 + 27) = 155.$`,
    },
    {
      chapter: 'Straight Lines',
      topic: 'Slope of Line',
      q: `A line passes through $(1, 2)$ and $(5, 10)$. Find its slope $m$.`,
      ans: '2',
      sol: `$m = \\frac{10 - 2}{5 - 1} = \\frac{8}{4} = 2.$`,
    },
  ];

  const out: RawQuestion[] = [];
  mcqs.forEach((m, idx) => {
    const qNo = 51 + idx;
    out.push({
      id: `MAT-A-${qNo}`,
      qNo,
      subject: 'Mathematics',
      section: 'A',
      type: 'MCQ',
      chapter: m.chapter,
      topic: m.topic,
      sourceTag: 'JEE Main 2027 Pattern',
      questionHtml: m.q,
      options: [
        { key: 'A', html: m.opts[0] },
        { key: 'B', html: m.opts[1] },
        { key: 'C', html: m.opts[2] },
        { key: 'D', html: m.opts[3] },
      ],
      correctAnswer: m.ans,
      solutionHtml: m.sol,
    });
  });

  numericals.forEach((n, idx) => {
    const qNo = 71 + idx;
    out.push({
      id: `MAT-B-${qNo}`,
      qNo,
      subject: 'Mathematics',
      section: 'B',
      type: 'NUMERICAL',
      chapter: n.chapter,
      topic: n.topic,
      sourceTag: 'JEE Main 2027 Pattern',
      questionHtml: n.q,
      options: [],
      correctAnswer: n.ans,
      solutionHtml: n.sol,
    });
  });

  return out;
}

export const SAMPLE_TEST_01_RAW: RawTestPaper = {
  testId: 'JEE-2027-MOCK-01',
  title: 'JEE Main 2027 Paper 1 — Full Mock Test 01',
  durationMinutes: 180,
  markingScheme: {
    mcq: { correct: 4, wrong: -1 },
    numerical: { correct: 4, wrong: -1 },
  },
  questions: [
    ...buildPhysicsQuestions(),
    ...buildChemistryQuestions(),
    ...buildMathQuestions(),
  ],
};

export const SAMPLE_ANALYSIS_01 = {
  testId: 'JEE-2027-MOCK-01',
  title: 'Diagnostic Performance Analysis — Mock Test 01',
  predictedPercentile: '98.4 – 98.9 %ile (Est. AIR 16,500 – 21,000)',
  summary:
    'Strong command over Chemistry and Mechanics MCQs, with clean accuracy above 80% in Section A. Net score can jump by +28 marks by trimming rushed negative marks in Mathematics Calculus and revisiting skipped Physics Numericals.',
  strengths: [
    'Chemistry Section A accuracy above 85% with efficient 52s/question average pacing.',
    'Physics Electrostatics, Current Electricity, and Modern Physics solved cleanly on first visit.',
    'Zero Strict Mode violations with strong sustained focus during the first two hours.',
  ],
  weaknesses: [
    'Mathematics Section B numericals left partially unattempted due to spending >190s on Conic Sections.',
    'Three avoidable negative marks (-3) from rushing last-10-minute MCQ guesses.',
  ],
  actionPlan: [
    {
      priority: 'High',
      subject: 'Mathematics',
      chapter: 'Definite Integration & Matrices',
      recommendation:
        'Attempt Section B numericals immediately after finishing your first 12 high-confidence MCQs to avoid end-of-exam clock squeeze.',
    },
    {
      priority: 'Medium',
      subject: 'Physics',
      chapter: 'Rotational Motion & EMI',
      recommendation:
        'Drill 15 timed numerical problems on rolling kinematics and Faraday flux derivatives with a strict 120-second per question ceiling.',
    },
    {
      priority: 'Low',
      subject: 'Chemistry',
      chapter: 'Organic Reaction Mechanisms',
      recommendation:
        'Revise named reactions (Cannizzaro, Aldol) and NCERT p-block oxoacid structures weekly to maintain 90%+ accuracy.',
    },
  ],
  chapterBreakdown: [
    {
      subject: 'Physics',
      chapter: 'Current Electricity & Electrostatics',
      accuracy: 90,
      avgTimeSeconds: 78,
      note: 'High accuracy, solid diagram interpretation.',
    },
    {
      subject: 'Chemistry',
      chapter: 'Chemical Bonding & Kinetics',
      accuracy: 88,
      avgTimeSeconds: 54,
      note: 'Fast recall and zero sign errors.',
    },
    {
      subject: 'Mathematics',
      chapter: 'Calculus & Coordinate Geometry',
      accuracy: 68,
      avgTimeSeconds: 142,
      note: 'Reduce calculation time on definite integrals.',
    },
  ],
};

export function createSeedData(): {
  paper: TestPaper;
  demoAttempt: ExamAttempt;
} {
  const paper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  const now = Date.now();
  const startedAt = now - 24 * 60 * 60 * 1000 - 152 * 60 * 1000;
  const submittedAt = now - 24 * 60 * 60 * 1000;

  const states = createInitialQuestionStates(paper.questions);
  // Populate a realistic deterministic baseline attempt (~194/300, ~84.7% accuracy, 1 focus exit)
  paper.questions.forEach((q, idx) => {
    const mod = idx % 10;
    if (mod <= 6) {
      // Correct
      states[q.id] = {
        selectedAnswer: q.correctAnswer,
        status: mod === 6 ? 'answered_and_marked' : 'answered',
        activeTimeSeconds: q.subject === 'Chemistry' ? 58 : q.subject === 'Physics' ? 112 : 138,
        visitCount: mod === 6 ? 2 : 1,
        markedForReview: mod === 6,
      };
    } else if (mod === 7) {
      // Wrong
      const wrongAns =
        q.type === 'MCQ' ? (q.correctAnswer === 'A' ? 'B' : 'A') : '99';
      states[q.id] = {
        selectedAnswer: wrongAns,
        status: 'answered',
        activeTimeSeconds: 95,
        visitCount: 2,
        markedForReview: false,
      };
    } else {
      // Unattempted
      states[q.id] = {
        selectedAnswer: '',
        status: mod === 8 ? 'marked_for_review' : 'not_answered',
        activeTimeSeconds: 42,
        visitCount: 1,
        markedForReview: mod === 8,
      };
    }
  });

  const demoAttempt = evaluateExamAttempt({
    paper,
    session: {
      id: 'active',
      sessionId: 'SEED-SESSION-01',
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt,
      lastSavedAt: submittedAt,
      remainingSeconds: 180 * 60 - 152 * 60,
      durationSeconds: 180 * 60,
      currentQuestionIndex: 0,
      activeSubject: 'Physics',
      strictMode: true,
      strictExitStartedAt: null,
      focusExitCount: 1,
      focusExitEvents: [
        {
          exitedAt: startedAt + 48 * 60 * 1000,
          returnedAt: startedAt + 48 * 60 * 1000 + 8400,
          durationSeconds: 8.4,
        },
      ],
      questionStates: states,
    },
    submittedAt,
    autoSubmitted: false,
    autoSubmitReason: null,
  });

  return { paper, demoAttempt };
}
