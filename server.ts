import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getDecisionsClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const app = express();
app.use(express.json({ limit: '2mb' }));

// Lightweight live connectivity check for Strict Mode Online-Only Entry Gate
app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.json({ ok: true, serverTime: Date.now() });
});

// Gemini Decision 1 (ai.decisions.create) — Calibrated Attempt Readiness & Question Mistake Triage
app.post('/api/decisions/triage', async (req, res) => {
  const decisionsAi = getDecisionsClient();
  if (!decisionsAi) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
    });
    return;
  }

  try {
    const body = req.body as {
      mode?: 'attempt' | 'question';
      summary?: Record<string, unknown>;
      questionContext?: Record<string, unknown>;
    };

    if (!body || (body.mode !== 'attempt' && body.mode !== 'question')) {
      res.status(400).json({ error: 'Invalid triage mode. Expected "attempt" or "question".' });
      return;
    }

    if (body.mode === 'attempt') {
      if (!body.summary || typeof body.summary !== 'object') {
        res.status(400).json({ error: 'Missing attempt summary payload.' });
        return;
      }

      const readinessCriteria = [
        'Needs Foundation: Below 90/300 or low accuracy (<50%), major conceptual gaps across core chapters.',
        'Approaching Cutoff: 90 to 145/300, moderate accuracy with significant negative marking or unattempted load.',
        'NIT Competitive: 146 to 205/300, solid accuracy (>72%) and steady time management across subjects.',
        'Top Percentile (99%+): Above 205/300 with high accuracy (>82%), strong pacing, and minimal focus exits.',
      ];

      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-1',
        input: [{ type: 'text', text: JSON.stringify(body.summary) }],
        questions: {
          readiness_band: {
            type: 'score',
            instructions:
              'Evaluate the student JEE Main Paper 1 mock exam readiness based on total score (/300), subject scores, accuracy, negative marks, time usage, and focus exits.',
            criteria: readinessCriteria,
          },
          primary_bottleneck: {
            type: 'choice',
            instructions:
              'Identify the single highest-impact performance bottleneck limiting this JEE Main attempt score.',
            criteria: {
              conceptual_gaps:
                'High unattempted count or low score across core chapters indicating incomplete syllabus mastery.',
              negative_marking:
                'Excessive wrong answers reducing net score significantly despite high attempt rate.',
              time_management:
                'Uneven subject time allocation or running out of time leaving solvable questions unattempted.',
              focus_discipline:
                'Multiple focus exits or strict-mode auto-submission disrupting exam continuity.',
              balanced_strong:
                'High score and accuracy with no critical single bottleneck; ready for peak optimization.',
            },
          },
          strict_mode_ready: {
            type: 'noul',
            instructions:
              'Is the candidate demonstrating disciplined exam temperament suitable for strict exam-hall conditions (low focus exits, controlled accuracy, consistent pacing)?',
            criteria: {
              true_description: 'Zero or minimal focus exits (<= 1), stable accuracy, completed calmly.',
              false_description: 'Frequent focus exits, strict auto-termination, or erratic guessing.',
            },
          },
          subject_priority: {
            type: 'choice',
            instructions:
              'Which JEE Main subject should the student prioritize first in their next 7-day revision cycle for maximum score gain?',
            criteria: {
              Physics: 'Physics shows the lowest score, weakest accuracy, or highest negative marks.',
              Chemistry: 'Chemistry shows the lowest score or missed high-yield NCERT/direct questions.',
              Mathematics: 'Mathematics shows the lowest score, excessive time sink, or very low attempt rate.',
              Balanced: 'All three subjects are tightly balanced and should be revised equally.',
            },
          },
        },
      });

      if (!result.answers) {
        res.status(400).json({
          error: 'Decision evaluation returned no answers.',
          feedback: result.prompt_feedback ?? null,
        });
        return;
      }

      res.json({
        model: 'gemini-decision-1',
        answers: result.answers,
        readinessCriteria,
      });
      return;
    }

    // Question-level mistake triage
    if (!body.questionContext || typeof body.questionContext !== 'object') {
      res.status(400).json({ error: 'Missing questionContext payload.' });
      return;
    }

    const result = await decisionsAi.decisions.create({
      model: 'gemini-decision-1',
      input: [{ type: 'text', text: JSON.stringify(body.questionContext) }],
      questions: {
        error_category: {
          type: 'choice',
          instructions:
            'Classify the most likely root cause of the student outcome on this JEE Main question using status, activeTimeSeconds, visitCount, markedForReview, and subject/section.',
          criteria: {
            concept_gap: 'Unattempted or wrong with moderate-to-high time spent, indicating missing formula or concept.',
            rushed_silly_error: 'Wrong answer submitted very quickly (<45s) or single quick visit suggesting calculation/reading slip.',
            time_sink_trap: 'Spent excessive time (>180s) or multiple revisits without securing full marks.',
            strategic_skip: 'Unattempted quickly (<30s) suggesting intentional skip to protect time.',
            mastered_clean: 'Correctly solved within efficient time.',
          },
        },
        needs_reattempt: {
          type: 'noul',
          instructions:
            'Should this question be added to the student high-priority error notebook for immediate re-attempt?',
          criteria: {
            true_description: 'Wrong answer, high time sink, or high-yield unattempted question.',
            false_description: 'Solved cleanly and accurately in reasonable time.',
          },
        },
        difficulty_estimate: {
          type: 'score',
          instructions:
            'Rate the JEE Main difficulty level of this question from Easy to Challenging based on question text, chapter, and section.',
          criteria: [
            'Easy: Direct formula or NCERT fact recall.',
            'Moderate: Standard multi-step JEE Main problem.',
            'Tricky: Conceptual twist or multi-concept numerical.',
            'Challenging: Lengthy derivation or high-difficulty JEE Main tier.',
          ],
        },
      },
    });

    if (!result.answers) {
      res.status(400).json({
        error: 'Question triage returned no answers.',
        feedback: result.prompt_feedback ?? null,
      });
      return;
    }

    res.json({
      model: 'gemini-decision-1',
      answers: result.answers,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Decision API request failed.';
    const statusCode =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
      error: message,
    });
  }
});

// Google Search Grounding (gemini-4-hydrogen + googleSearch) — Live NTA JEE Main 2027 Updates & Cutoff Benchmarks
app.post('/api/search/jee-updates', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
    });
    return;
  }

  try {
    const body = req.body as { query?: string; scoreContext?: number };
    const rawQuery = typeof body?.query === 'string' ? body.query.trim() : '';
    if (!rawQuery || rawQuery.length > 400) {
      res.status(400).json({ error: 'Please provide a search query between 1 and 400 characters.' });
      return;
    }

    const scoreNote =
      typeof body.scoreContext === 'number' && Number.isFinite(body.scoreContext)
        ? ` The student scored ${body.scoreContext} out of 300 in a recent NTA-pattern mock test.`
        : '';

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Answer the following JEE Main NTA exam query concisely with accurate, up-to-date information using Google Search grounding. Present key facts in clear short paragraphs or bullet points without markdown code fences.${scoreNote}\n\nQuery: ${rawQuery}`,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const text = response.text ?? '';
    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const sources: Array<{ title: string; uri: string }> = [];
    const seen = new Set<string>();

    for (const chunk of chunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } }).web;
      if (web?.uri && !seen.has(web.uri)) {
        seen.add(web.uri);
        sources.push({
          title: web.title || web.uri,
          uri: web.uri,
        });
      }
    }

    res.json({
      model: 'gemini-4-hydrogen',
      text,
      sources,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Search grounding request failed.';
    const statusCode =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
      error: message,
    });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Replace Vite client's WebSocket transport with a connected no-op transport when HMR/WS is disabled
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed) {
          next();
          return;
        }
        const patched = transformed.code.replace(
          /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
          'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JEE Main CBT server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
