import { CareerPathCard } from "@/components/career-analysis/career-path-card";
import { FormattedText } from "@/components/shared/formatted-text";
import type { CareerAnalysisResult } from "@/types/ai";

interface Props {
  result: CareerAnalysisResult;
  analysisId: string;
  country: string;
  /** Link for each path's "Build a plan". Defaults to the personal career plan page. */
  planHref?: (pathIndex: number) => string;
}

/** The body of a career analysis: intro, analysis, market, paths, next steps. */
export function AnalysisResults({ result, analysisId, country, planHref }: Props) {
  return (
    <>
      <section className="p-6 rounded-xl border border-border bg-card space-y-3">
        <h2 className="text-lg font-semibold">Introduction</h2>
        <FormattedText text={result.intro ?? ""} />
      </section>

      <section className="p-6 rounded-xl border border-border bg-card space-y-3">
        <h2 className="text-lg font-semibold">Career Analysis</h2>
        <FormattedText text={result.analysis ?? ""} />
      </section>

      {result.geo_considerations && (
        <section className="p-6 rounded-xl border border-border bg-card space-y-3">
          <h2 className="text-lg font-semibold">Job Market in {country}</h2>
          <FormattedText text={result.geo_considerations ?? ""} />
        </section>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Recommended Career Paths</h2>
        {result.paths?.map((path, i) => (
          <CareerPathCard key={i} path={path} pathIndex={i} analysisId={analysisId} planHref={planHref?.(i)} />
        ))}
      </section>

      {result.conclusion && (
        <section className="p-6 rounded-xl border border-border bg-card space-y-3">
          <h2 className="text-lg font-semibold">Next Steps</h2>
          <FormattedText text={result.conclusion ?? ""} />
        </section>
      )}
    </>
  );
}
