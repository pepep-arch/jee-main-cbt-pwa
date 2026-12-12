import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  ChevronDown,
  Clock,
  FileJson2,
  FolderUp,
  LogIn,
  Mail,
  MonitorCheck,
  Sigma,
  WifiOff,
} from 'lucide-react';
import { MathContent } from './MathContent';
import { ACCESS_REQUEST_EMAIL, RequestAccessModal } from './RequestAccessModal';

interface LandingPageProps {
  onSignIn: () => void;
}

interface PreviewSample {
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
  progress: string;
  qNo: string;
  section: string;
  stem: string;
  options: ReadonlyArray<{ key: string; text: string }>;
  selectedKey: string;
}

const PREVIEW_SAMPLES: ReadonlyArray<PreviewSample> = [
  {
    subject: 'Physics',
    progress: '18/25',
    qNo: 'Q.14',
    section: 'Sec A · Single Choice MCQ',
    stem: 'A projectile is launched with speed $u = 20\\,\\text{m/s}$ at $\\theta = 60^\\circ$ to the horizontal. Taking $g = 10\\,\\text{m/s}^2$, the radius of curvature at the highest point is:',
    options: [
      { key: 'A', text: '$10\\,\\text{m}$' },
      { key: 'B', text: '$20\\,\\text{m}$' },
      { key: 'C', text: '$30\\,\\text{m}$' },
      { key: 'D', text: '$40\\,\\text{m}$' },
    ],
    selectedKey: 'A',
  },
  {
    subject: 'Chemistry',
    progress: '14/25',
    qNo: 'Q.39',
    section: 'Sec A · Single Choice MCQ',
    stem: 'For a first-order reaction with rate constant $k = 0.0693\\,\\text{min}^{-1}$, the time required for $75\\%$ completion is:',
    options: [
      { key: 'A', text: '$10\\,\\text{min}$' },
      { key: 'B', text: '$20\\,\\text{min}$' },
      { key: 'C', text: '$30\\,\\text{min}$' },
      { key: 'D', text: '$40\\,\\text{min}$' },
    ],
    selectedKey: 'B',
  },
  {
    subject: 'Mathematics',
    progress: '11/25',
    qNo: 'Q.61',
    section: 'Sec A · Single Choice MCQ',
    stem: 'The value of the definite integral $\\displaystyle \\int_0^{\\pi/2} \\frac{\\sin x}{\\sin x + \\cos x}\\,dx$ equals:',
    options: [
      { key: 'A', text: '$\\dfrac{\\pi}{2}$' },
      { key: 'B', text: '$\\dfrac{\\pi}{4}$' },
      { key: 'C', text: '$\\dfrac{\\pi}{6}$' },
      { key: 'D', text: '$1$' },
    ],
    selectedKey: 'B',
  },
];

const MINI_PALETTE: ReadonlyArray<{ num: number; status: 'answered' | 'not-answered' | 'marked' | 'not-visited' }> = [
  { num: 1, status: 'answered' },
  { num: 2, status: 'answered' },
  { num: 3, status: 'not-answered' },
  { num: 4, status: 'answered' },
  { num: 5, status: 'marked' },
  { num: 6, status: 'answered' },
  { num: 7, status: 'answered' },
  { num: 8, status: 'not-answered' },
  { num: 9, status: 'marked' },
  { num: 10, status: 'not-visited' },
  { num: 11, status: 'not-visited' },
  { num: 12, status: 'not-visited' },
];

const FEATURES = [
  {
    icon: MonitorCheck,
    title: 'Authentic NTA CBT Interface',
    description:
      'Practice with the official Question Palette statuses, Mark for Review workflow, on-screen numeric keypad for Section B, and a wall-clock 180-minute countdown timer.',
  },
  {
    icon: WifiOff,
    title: '100% Offline-First PWA',
    description:
      'Install directly on Android, iOS, or desktop. Papers, in-progress exams, and history persist in local IndexedDB with an Offline-Only Strict Mode for distraction-free mocks.',
  },
  {
    icon: Sigma,
    title: 'Crisp KaTeX Math & Zoomable Diagrams',
    description:
      'Equations, inequalities, organic structures, and inline SVG physics diagrams render cleanly across mobile and desktop with tap-to-zoom lightbox inspection.',
  },
  {
    icon: FolderUp,
    title: 'Custom JSON Paper Library',
    description:
      'Import any 75-question JEE Main Paper 1 JSON mock test in seconds, organize papers locally, and back up or restore your entire library between devices.',
  },
  {
    icon: BarChart3,
    title: 'Deep Post-Exam Telemetry',
    description:
      'Review per-question active time spent, visit counts, subject-wise accuracy trends, negative-marking impact, and step-by-step solutions immediately after submission.',
  },
  {
    icon: FileJson2,
    title: 'AI-Ready Result Export',
    description:
      'Export structured Result JSON files—lightweight telemetry or full question text and solutions—to build personalized error notebooks and spaced-repetition plans.',
  },
] as const;

const ACCESS_STEPS = [
  {
    step: '01',
    title: 'Request your username',
    description: `Email ${ACCESS_REQUEST_EMAIL} with your name and target JEE year to request invite-only access.`,
  },
  {
    step: '02',
    title: 'Receive your authorized username',
    description:
      'Once approved, your personal username is enabled and sent directly back to your email address.',
  },
  {
    step: '03',
    title: 'Set your password & start practicing',
    description:
      'Tap Sign In, create your own offline password on your device once, and start taking full NTA-pattern mocks.',
  },
] as const;

const FAQS = [
  {
    question: 'How do I install the app as an offline PWA?',
    answer:
      'Open the site in Chrome, Edge, or Safari and tap "Install App" (or "Add to Home Screen" on iOS). Once installed, the interface, KaTeX math fonts, and all imported mock papers run locally with zero internet required—even in Airplane Mode.',
  },
  {
    question: 'Which JEE Main exam format and marking scheme are supported?',
    answer:
      'It follows the official 75-question JEE Main Paper 1 format (25 questions each in Physics, Chemistry, and Mathematics: 20 Section A MCQs + 5 compulsory Section B Numericals), timed at 180 minutes with +4 / −1 marking for both MCQs and Numericals.',
  },
  {
    question: 'How do I get an authorized username to try the app?',
    answer: `Access is currently invite-only. Tap "Request Access" to email ${ACCESS_REQUEST_EMAIL} with your name and target JEE year. Once your username is added, return to this site, tap "Sign In", and set your own password locally.`,
  },
  {
    question: 'Which devices and screen sizes are supported?',
    answer:
      'The CBT engine works on desktop laptops, tablets, and phones (both portrait and landscape). On wide screens and landscape tablets, the Question Palette docks permanently on the right; on portrait phones, it opens in a responsive drawer with touch-friendly controls.',
  },
] as const;

export const LandingPage: React.FC<LandingPageProps> = ({ onSignIn }) => {
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [activeSubjectIndex, setActiveSubjectIndex] = useState(0);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({
    Physics: 'A',
    Chemistry: 'B',
    Mathematics: 'B',
  });
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const activeSample = PREVIEW_SAMPLES[activeSubjectIndex];
  const currentSelected = selectedOptions[activeSample.subject] ?? activeSample.selectedKey;

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6F8] text-slate-900">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-4 sm:px-6 sm:py-3">
          {/* Brand Zone */}
          <a
            href="#top"
            className="flex min-w-0 shrink-0 items-center gap-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] sm:gap-2.5"
          >
            <img
              src="/icon.svg"
              alt="JEE Main CBT logo"
              className="h-7 w-7 shrink-0 rounded-lg shadow-xs sm:h-9 sm:w-9"
            />
            <span className="font-display text-sm font-bold tracking-tight text-[#0F2942] whitespace-nowrap sm:text-lg">
              JEE Main CBT
            </span>
          </a>

          {/* Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex"
          >
            <a
              href="#features"
              className="transition-colors hover:text-[#1E3A8A] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="transition-colors hover:text-[#1E3A8A] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#faq"
              className="transition-colors hover:text-[#1E3A8A] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              FAQ
            </a>
          </nav>

          {/* Header Actions */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setRequestModalOpen(true)}
              className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-[#0F2942] sm:px-3.5 sm:py-2 sm:text-sm whitespace-nowrap"
            >
              Request Access
            </button>
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1E3A8A] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] sm:px-4 sm:py-2 sm:text-sm whitespace-nowrap"
            >
              <LogIn className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
              Sign In
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section className="border-b border-slate-200 bg-white">
          <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:py-16">
            {/* Left Value Proposition */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="min-w-0 lg:col-span-6"
            >
              <p className="font-mono text-xs font-medium text-[#1E3A8A] tabular-nums">
                NTA Paper 1 Format · 75 Questions · 100% Offline PWA
              </p>

              <h1 className="mt-3 font-display text-3xl font-extrabold leading-[1.14] tracking-tight text-[#0F2942] [text-wrap:balance] sm:text-4xl lg:text-[2.65rem]">
                Authentic NTA-Pattern JEE Main CBT Mock Tests — Built for Serious Prep
              </h1>

              <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600">
                Take full 75-question Physics, Chemistry, and Mathematics Computer Based Tests
                completely offline. Built with a real NTA Question Palette, KaTeX math rendering,
                Offline-Only Strict Mode, and per-question time telemetry stored locally on your
                device.
              </p>

              {/* Dual CTAs */}
              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#172D6E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] focus-visible:ring-offset-2 whitespace-nowrap"
                >
                  Existing User? Sign In
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setRequestModalOpen(true)}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] focus-visible:ring-offset-2 whitespace-nowrap"
                >
                  <Mail className="h-4 w-4 text-[#1E3A8A]" aria-hidden="true" />
                  Request Access via Email
                </button>
              </div>

              {/* Quiet Unboxed Spec Metadata */}
              <dl className="mt-8 grid grid-cols-3 gap-2 border-t border-slate-200 pt-6 sm:gap-4">
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-500">Exam Format</dt>
                  <dd className="mt-0.5 font-mono text-xs font-semibold text-[#0F2942] tabular-nums sm:text-sm">
                    75 Qs · 300 Marks
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-500">Marking</dt>
                  <dd className="mt-0.5 font-mono text-xs font-semibold text-[#0F2942] tabular-nums sm:text-sm">
                    +4 / −1 · 180 min
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-500">Storage</dt>
                  <dd className="mt-0.5 font-mono text-xs font-semibold text-[#0F2942] sm:text-sm">
                    Local IndexedDB
                  </dd>
                </div>
              </dl>
            </motion.div>

            {/* Right Interactive Miniature NTA CBT Mockup */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="min-w-0 lg:col-span-6"
            >
              <div
                aria-label="Interactive NTA CBT Exam Interface preview"
                className="overflow-hidden rounded-2xl border border-slate-200 bg-[#F4F6F8] shadow-sm"
              >
                {/* Mini NTA Top Bar */}
                <div className="flex items-center justify-between gap-2 bg-[#1E3A8A] px-4 py-2.5 text-white">
                  <div className="min-w-0">
                    <p className="truncate font-display text-xs font-bold tracking-tight sm:text-sm">
                      JEE Main Paper 1 — Full Mock Test
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-2.5 py-1 font-mono text-xs font-semibold tabular-nums">
                      <Clock className="h-3.5 w-3.5 text-[#26AF8B]" aria-hidden="true" />
                      02:41:18
                    </span>
                  </div>
                </div>

                {/* Subject Tabs (Interactive) */}
                <div
                  role="tablist"
                  aria-label="Preview exam subjects"
                  className="flex items-center gap-1 border-b border-slate-200 bg-white px-3 py-2 overflow-x-auto"
                >
                  {PREVIEW_SAMPLES.map((item, idx) => {
                    const isActive = idx === activeSubjectIndex;
                    return (
                      <button
                        key={item.subject}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveSubjectIndex(idx)}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          isActive
                            ? 'bg-[#1E3A8A] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                        }`}
                      >
                        <span>{item.subject}</span>
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            isActive ? 'text-blue-100' : 'text-slate-500'
                          }`}
                        >
                          {item.progress}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Split Preview Body: Question Card + Mini Palette */}
                <div className="grid gap-3 p-3.5 sm:grid-cols-12">
                  {/* Question Column */}
                  <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 sm:col-span-8">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-[#0F2942]">{activeSample.qNo}</span>
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500">{activeSample.section}</span>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-emerald-700 tabular-nums">
                        +4 / −1
                      </span>
                    </div>

                    <div className="mt-3 text-xs leading-relaxed text-slate-800 sm:text-[13px]">
                      <MathContent html={activeSample.stem} />
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {activeSample.options.map((opt) => {
                        const checked = currentSelected === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() =>
                              setSelectedOptions((prev) => ({
                                ...prev,
                                [activeSample.subject]: opt.key,
                              }))
                            }
                            aria-pressed={checked}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                              checked
                                ? 'border-[#1E3A8A] bg-blue-50/70 text-[#0F2942]'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                                checked
                                  ? 'bg-[#1E3A8A] text-white'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {opt.key}
                            </span>
                            <span className="min-w-0 truncate">
                              <MathContent html={opt.text} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Miniature NTA Question Palette Column */}
                  <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 sm:col-span-4">
                    <div>
                      <p className="text-[11px] font-bold tracking-tight text-slate-700">
                        Question Palette
                      </p>
                      <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                        {MINI_PALETTE.map((cell) => {
                          const style =
                            cell.status === 'answered'
                              ? 'bg-[#16A34A] text-white border-[#16A34A]'
                              : cell.status === 'not-answered'
                                ? 'bg-[#DC2626] text-white border-[#DC2626]'
                                : cell.status === 'marked'
                                  ? 'bg-[#7C3AED] text-white border-[#7C3AED] rounded-full'
                                  : 'bg-slate-50 text-slate-600 border-slate-300';
                          return (
                            <span
                              key={cell.num}
                              className={`flex h-7 items-center justify-center rounded border font-mono text-[11px] font-semibold tabular-nums ${style}`}
                            >
                              {cell.num}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    {/* NTA Status Legend */}
                    <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600">
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 shrink-0 rounded-xs bg-[#16A34A]" aria-hidden="true" />
                        <span>Answered</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 shrink-0 rounded-xs bg-[#DC2626]" aria-hidden="true" />
                        <span>Not Answered</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 shrink-0 rounded-full bg-[#7C3AED]" aria-hidden="true" />
                        <span>Marked for Review</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 shrink-0 rounded-xs border border-slate-300 bg-slate-50"
                          aria-hidden="true"
                        />
                        <span>Not Visited</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Key Features Grid */}
        <section id="features" className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:py-16">
          <div className="max-w-2xl">
            <p className="font-mono text-xs font-semibold text-[#1E3A8A]">Core Capabilities</p>
            <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#0F2942] [text-wrap:balance] sm:text-3xl">
              Engineered to replicate real JEE Main exam conditions
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base">
              Every screen—from the permanent Question Palette to offline crash-safe timer recovery
              and post-exam analytics—is designed around speed, accuracy, and zero distractions.
            </p>
          </div>

          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature, index) => {
              const Icon = feature.icon;
              return (
                <motion.article
                  key={feature.title}
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.3, delay: index * 0.04 }}
                  className="flex flex-col rounded-xl border border-slate-200 bg-white p-6 transition-colors hover:border-slate-300"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#1E3A8A]/10 text-[#1E3A8A]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 font-display text-base font-bold text-[#0F2942]">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {feature.description}
                  </p>
                </motion.article>
              );
            })}
          </div>
        </section>

        {/* How Access Works (3-Step Strip) */}
        <section
          id="how-it-works"
          className="border-y border-slate-200 bg-white py-14 lg:py-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-xl">
                <p className="font-mono text-xs font-semibold text-[#1E3A8A]">How Access Works</p>
                <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#0F2942] [text-wrap:balance] sm:text-3xl">
                  Get started in three simple steps
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRequestModalOpen(true)}
                className="inline-flex w-fit items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-[#0F2942] transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <Mail className="h-4 w-4 text-[#1E3A8A]" aria-hidden="true" />
                Request Access
              </button>
            </div>

            <ol className="mt-8 grid gap-6 md:grid-cols-3">
              {ACCESS_STEPS.map((item) => (
                <li
                  key={item.step}
                  className="rounded-xl border border-slate-200 bg-[#F4F6F8] p-6"
                >
                  <span className="font-mono text-sm font-bold text-[#1E3A8A] tabular-nums">
                    Step {item.step}
                  </span>
                  <h3 className="mt-2 font-display text-base font-bold text-[#0F2942]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Compact FAQ Accordion */}
        <section id="faq" className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:py-16">
          <div className="text-center">
            <p className="font-mono text-xs font-semibold text-[#1E3A8A]">FAQ</p>
            <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#0F2942] [text-wrap:balance] sm:text-3xl">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="mt-8 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {FAQS.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div key={faq.question}>
                  <h3>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={`faq-panel-${idx}`}
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-[#0F2942] transition-colors hover:bg-slate-50 sm:px-6 sm:text-base"
                    >
                      <span>{faq.question}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-[#1E3A8A]' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </h3>
                  {isOpen && (
                    <div
                      id={`faq-panel-${idx}`}
                      className="px-5 pb-5 text-sm leading-relaxed text-slate-600 sm:px-6"
                    >
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 sm:flex-row sm:items-center sm:px-6">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <img src="/icon.svg" alt="JEE Main CBT logo" className="h-7 w-7 rounded-md" />
              <span className="font-display text-sm font-bold text-[#0F2942]">
                JEE Main CBT Mock Test App
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Invite-only offline PWA · Contact:{' '}
              <a
                href={`mailto:${ACCESS_REQUEST_EMAIL}`}
                className="font-mono text-slate-700 underline underline-offset-2 hover:text-[#1E3A8A]"
              >
                {ACCESS_REQUEST_EMAIL}
              </a>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setRequestModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              Request Access
            </button>
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] whitespace-nowrap"
            >
              Sign In
            </button>
          </div>
        </div>
      </footer>

      {requestModalOpen && (
        <RequestAccessModal
          onClose={() => setRequestModalOpen(false)}
          onGoToSignIn={onSignIn}
        />
      )}
    </div>
  );
};
