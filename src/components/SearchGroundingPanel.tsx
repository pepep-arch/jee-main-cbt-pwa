import React, { useState } from 'react';
import { ExternalLink, Globe, Loader2, Search, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWA';

interface SearchGroundingPanelProps {
  latestScore?: number | null;
}

interface GroundedSource {
  title: string;
  uri: string;
}

const PRESET_QUERIES = [
  'NTA JEE Main 2027 exam dates and Paper 1 pattern updates',
  'Expected JEE Main percentile vs marks out of 300',
  'NTA JEE Main Paper 1 Section B numerical marking rules',
];

export const SearchGroundingPanel: React.FC<SearchGroundingPanelProps> = ({ latestScore }) => {
  const isOnline = useOnlineStatus();
  const [query, setQuery] = useState(PRESET_QUERIES[0]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultText, setResultText] = useState<string | null>(null);
  const [sources, setSources] = useState<GroundedSource[]>([]);

  const handleSearch = async (searchText?: string) => {
    const q = (searchText ?? query).trim();
    if (!q || !isOnline) return;
    setQuery(q);
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/search/jee-updates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          scoreContext: typeof latestScore === 'number' ? latestScore : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to fetch live NTA search results.');
      }
      setResultText(data.text || 'No summary returned.');
      setSources(Array.isArray(data.sources) ? data.sources : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach live search service.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            NTA JEE Main 2027 Live Updates & Cutoff Lookup
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Grounded in live Google Search when online — optional utility, never required for offline mock tests.
          </p>
        </div>
        {!isOnline && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
            <WifiOff className="h-3.5 w-3.5" />
            Offline
          </span>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSearch();
        }}
        className="mt-4 flex flex-col gap-2 sm:flex-row"
      >
        <label htmlFor="nta-search-input" className="sr-only">
          Search NTA JEE Main 2027 updates or cutoffs
        </label>
        <input
          id="nta-search-input"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          disabled={!isOnline || loading}
          placeholder="Ask about JEE Main 2027 schedule, cutoffs, or syllabus changes..."
          className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 disabled:bg-slate-50 disabled:text-slate-400"
        />
        <button
          type="submit"
          disabled={!isOnline || loading || !query.trim()}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#172D6E] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          Check Live Data
        </button>
      </form>

      <div className="mt-3 flex flex-wrap gap-2">
        {PRESET_QUERIES.map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={!isOnline || loading}
            onClick={() => handleSearch(preset)}
            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-left"
          >
            {preset}
          </button>
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      {resultText && (
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
          <div className="whitespace-pre-line text-sm leading-relaxed text-slate-800">
            {resultText}
          </div>
          {sources.length > 0 && (
            <div className="mt-3 border-t border-slate-200 pt-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <Globe className="h-3.5 w-3.5 text-[#1E3A8A]" />
                Verified Web Sources
              </div>
              <ul className="space-y-1">
                {sources.slice(0, 6).map((src) => (
                  <li key={src.uri}>
                    <a
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-[#1E3A8A] underline-offset-2 hover:underline"
                    >
                      <span className="truncate max-w-[260px] sm:max-w-md">{src.title}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
