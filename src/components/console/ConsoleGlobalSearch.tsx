import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Search, X } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { searchConsoleWorkspaceFn } from "@/lib/console.functions";

export function ConsoleGlobalSearch() {
  const [query, setQuery] = useState("");
  const trimmed = query.trim();

  const searchQuery = useQuery({
    queryKey: ["console-global-search", trimmed],
    enabled: trimmed.length >= 2,
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return searchConsoleWorkspaceFn({ data: { query: trimmed }, headers });
    },
  });

  const hits = searchQuery.data ?? [];

  return (
    <div className="relative mt-4">
      <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2">
        <Search className="size-4 text-muted-foreground" />
        <input
          type="search"
          aria-label="Global Console Search"
          placeholder="Search prospects, clients, Company Brain, or goals…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1 bg-transparent text-xs outline-none"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setQuery("")}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {trimmed.length >= 2 && (
        <div className="mt-1.5 rounded-xl border border-border bg-card p-2 shadow-lg space-y-1">
          {searchQuery.isFetching ? (
            <p className="px-2 py-1 text-xs text-muted-foreground">Searching workspace…</p>
          ) : hits.length === 0 ? (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              No matching prospects, clients, brain entries, or goals.
            </p>
          ) : (
            hits.map((hit) => (
              <Link
                key={`${hit.kind}-${hit.id}`}
                to={hit.route}
                onClick={() => setQuery("")}
                className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs hover:bg-background"
              >
                <span>
                  <strong className="text-primary uppercase font-mono mr-2">[{hit.kind}]</strong>
                  {hit.title}
                </span>
                <span className="text-muted-foreground">{hit.subtitle}</span>
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  );
}
