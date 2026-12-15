import { Hammer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface PlannedFeatureProps {
  /** Implementation part from docs/SPECIFICATION.md §20 that delivers this screen. */
  part: number;
  title: string;
  summary: string;
  /** What will appear here once the part is built. */
  upcoming: readonly string[];
}

/**
 * Clearly-labelled notice for a screen whose functionality arrives in a later
 * part. It has no buttons or fake data, so nothing unfinished looks working
 * (spec Appendix B).
 */
export function PlannedFeature({ part, title, summary, upcoming }: PlannedFeatureProps) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Hammer className="size-5 text-primary-text" aria-hidden="true" />
          <CardTitle>{title}</CardTitle>
          <Badge variant="outline">Part {part}</Badge>
        </div>
        <CardDescription>{summary}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="mb-2 text-sm font-semibold">Coming in Part {part}:</p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {upcoming.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted-foreground">
          No financial data is stored or shown yet.
        </p>
      </CardContent>
    </Card>
  );
}
