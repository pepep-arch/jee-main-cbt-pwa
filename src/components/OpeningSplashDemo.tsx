import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  BookOpenCheck,
  Check,
  CloudCog,
  FileJson2,
  Smartphone,
} from 'lucide-react';
import type { StorageMode } from '../types/exam';
import { JeeLogoMark, WaveBackdrop } from './AppBrand';

interface OpeningSplashDemoProps {
  /** True only for opening brand splash on normal app launch (never during an active exam!) */
  showSplashFirst: boolean;
  /** True when user hasn't completed first-visit onboarding OR clicked "Replay Entry Demo" */
  showEntryDemo: boolean;
  initialStorageMode: StorageMode;
  onComplete: (chosenMode: StorageMode) => void;
  onSkip: () => void;
}

const SLIDES = [
  {
    key: 'pyqs',
    icon: BookOpenCheck,
    title: 'NTA-Style CBT & Year-wise PYQs',
    subtitle: 'Full mock tests with realistic timer, question palette, KaTeX math, and official shift papers.',
  },
  {
    key: 'analysis',
    icon: BarChart3,
    title: 'Overall, Subject & Topic Analysis',
    subtitle: 'Track accuracy trends, chapter mastery bars, weak topics, and re-attempt missed questions.',
  },
  {
    key: 'offline',
    icon: FileJson2,
    title: 'Import Offline Coaching Tests',
    subtitle: 'Upload any .json offline test analysis to merge pen-and-paper mocks into your trend charts.',
  },
] as const;

export const OpeningSplashDemo: React.FC<OpeningSplashDemoProps> = ({
  showSplashFirst,
  showEntryDemo,
  initialStorageMode,
  onComplete,
  onSkip,
}) => {
  const [stage, setStage] = useState<'splash' | 'demo'>(showSplashFirst ? 'splash' : 'demo');
  const [slideIndex, setSlideIndex] = useState(showEntryDemo ? 3 : 0);
  const [storageMode, setStorageMode] = useState<StorageMode>(initialStorageMode);

  // Start at slide 0 on real walkthrough, allow jumping across 0..3 (3 = storage mode chooser)
  useEffect(() => {
    setSlideIndex(0);
  }, [showEntryDemo]);

  useEffect(() => {
    if (stage !== 'splash') return;
    const timer = window.setTimeout(() => {
      if (showEntryDemo) {
        setStage('demo');
      } else {
        onComplete(initialStorageMode);
      }
    }, 1550);
    return () => window.clearTimeout(timer);
  }, [stage, showEntryDemo, initialStorageMode, onComplete]);

  const totalSlides = SLIDES.length + 1;
  const isFinalSlide = slideIndex === totalSlides - 1;
  const currentSlide = !isFinalSlide ? SLIDES[slideIndex] : null;
  const SlideIcon = currentSlide?.icon;

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-5 py-10">
      <WaveBackdrop />

      <div className="relative z-10 flex w-full max-w-md flex-col items-center">
        {/* Concentric Soft-Blue Ripple Rings + Animated JEE Logo */}
        <motion.div
          initial={{ scale: 0.84, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="relative flex items-center justify-center"
        >
          <motion.div
            animate={{ scale: [1, 1.14, 1], opacity: [0.45, 0.18, 0.45] }}
            transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute h-48 w-48 rounded-full border border-dashed border-[#60A5FA]/55 bg-[#DBEAFE]/25"
            aria-hidden="true"
          />
          <motion.div
            animate={{ scale: [1, 1.07, 1], opacity: [0.7, 0.35, 0.7] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut', delay: 0.2 }}
            className="absolute h-36 w-36 rounded-full border border-[#93C5FD]/60 bg-white/60 backdrop-blur-[2px]"
            aria-hidden="true"
          />
          <div className="relative z-10">
            <JeeLogoMark size="lg" />
          </div>
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.22, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="mt-10 font-display text-3xl font-bold tracking-tight text-[#0F172A] sm:text-[32px]"
        >
          JEE CBT Practice
        </motion.h1>

        <AnimatePresence mode="wait">
          {stage === 'demo' && showEntryDemo ? (
            <motion.div
              key="entry-demo-card"
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="app-elevated-card mt-8 w-full rounded-3xl p-6 text-center"
            >
              <AnimatePresence mode="wait">
                {currentSlide && SlideIcon ? (
                  <motion.div
                    key={currentSlide.key}
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-3"
                  >
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
                      <SlideIcon className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <h2 className="font-display text-xl font-bold text-[#0F172A]">
                      {currentSlide.title}
                    </h2>
                    <p className="mx-auto max-w-xs text-sm leading-relaxed text-[#64748B]">
                      {currentSlide.subtitle}
                    </p>
                  </motion.div>
                ) : (
                  <motion.div
                    key="storage-choice"
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-4"
                  >
                    <div>
                      <h2 className="font-display text-xl font-bold text-[#0F172A]">
                        Welcome to Smarter JEE Prep
                      </h2>
                      <p className="mt-1 text-sm text-[#64748B]">
                        Choose where to save your tests and progress
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-center">
                      <button
                        type="button"
                        onClick={() => setStorageMode('local')}
                        aria-pressed={storageMode === 'local'}
                        className={`relative flex flex-col items-center rounded-2xl border-2 px-3 py-4 transition-all ${
                          storageMode === 'local'
                            ? 'border-[#2563EB] bg-[#F8FBFF]'
                            : 'border-[#E6ECF5] bg-white hover:border-[#CBD5E1]'
                        }`}
                      >
                        {storageMode === 'local' && (
                          <span className="absolute right-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#2563EB] text-white">
                            <Check className="h-3 w-3" aria-hidden="true" />
                          </span>
                        )}
                        <Smartphone
                          className={`h-7 w-7 ${
                            storageMode === 'local' ? 'text-[#2563EB]' : 'text-[#64748B]'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="mt-2.5 text-sm font-bold text-[#0F172A]">
                          Local Device
                        </span>
                        <span className="mt-0.5 text-[11px] leading-snug text-[#64748B]">
                          100% offline, no login
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setStorageMode('cloud')}
                        aria-pressed={storageMode === 'cloud'}
                        className={`relative flex flex-col items-center rounded-2xl border-2 px-3 py-4 transition-all ${
                          storageMode === 'cloud'
                            ? 'border-[#2563EB] bg-[#F8FBFF]'
                            : 'border-[#E6ECF5] bg-white hover:border-[#CBD5E1]'
                        }`}
                      >
                        {storageMode === 'cloud' && (
                          <span className="absolute right-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#2563EB] text-white">
                            <Check className="h-3 w-3" aria-hidden="true" />
                          </span>
                        )}
                        <CloudCog
                          className={`h-7 w-7 ${
                            storageMode === 'cloud' ? 'text-[#2563EB]' : 'text-[#64748B]'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="mt-2.5 text-sm font-bold text-[#0F172A]">
                          Cloud Sync
                        </span>
                        <span className="mt-0.5 text-[11px] leading-snug text-[#64748B]">
                          Sync across devices
                        </span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Pagination Dots */}
              <div className="mt-5 flex items-center justify-center gap-2" role="tablist" aria-label="Walkthrough steps">
                {Array.from({ length: totalSlides }).map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    role="tab"
                    aria-selected={idx === slideIndex}
                    aria-label={`Slide ${idx + 1}`}
                    onClick={() => setSlideIndex(idx)}
                    className={`h-2 rounded-full transition-all ${
                      idx === slideIndex ? 'w-6 bg-[#2563EB]' : 'w-2 bg-[#CBD5E1] hover:bg-[#94A3B8]'
                    }`}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (isFinalSlide) {
                    onComplete(storageMode);
                  } else {
                    setSlideIndex((prev) => Math.min(totalSlides - 1, prev + 1));
                  }
                }}
                className="mt-5 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-[#2563EB] px-5 py-3 text-sm font-semibold text-white shadow-[0_8px_20px_-6px_rgba(37,99,235,0.55)] transition-colors hover:bg-[#1E3A8A] active:scale-[0.99]"
              >
                {isFinalSlide ? 'Get Started' : 'Continue'}
              </button>

              <button
                type="button"
                onClick={onSkip}
                className="mt-3 min-h-[36px] text-sm font-medium text-[#64748B] transition-colors hover:text-[#0F172A]"
              >
                Skip Demo
              </button>
            </motion.div>
          ) : (
            <motion.p
              key="splash-caption"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="mt-3 text-xs font-medium text-[#64748B]"
            >
              Loading your practice workspace...
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
