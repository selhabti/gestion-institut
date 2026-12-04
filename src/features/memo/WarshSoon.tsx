import { BookOpen } from "lucide-react";
import { WARSH_MESSAGE } from "./adapter";

interface WarshSoonProps {
  className?: string;
}

export function WarshSoon({ className = "" }: WarshSoonProps) {
  return (
    <div
      role="status"
      data-testid="warsh-soon"
      className={`rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900 ${className}`}
    >
      <div className="flex items-start gap-3">
        <BookOpen className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="space-y-1">
          <p className="text-sm font-semibold">{WARSH_MESSAGE}</p>
          <p className="text-sm text-amber-800">
            Le suivi Hafs reste disponible. Le référentiel Warsh sera activé
            dès que ses versets seront chargés.
          </p>
        </div>
      </div>
    </div>
  );
}
