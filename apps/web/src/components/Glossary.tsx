import { glossaryFor } from "@epa/engine";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

interface Tip {
  title: string;
  body: string;
  x: number;
  y: number;
}

interface GlossaryApi {
  show(term: string, e: { clientX: number; clientY: number }, title?: string): void;
  hide(): void;
}

const Ctx = createContext<GlossaryApi>({ show() {}, hide() {} });

export function GlossaryProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const api: GlossaryApi = {
    show: useCallback((term: string, e: { clientX: number; clientY: number }, title?: string) => {
      const body = glossaryFor(term);
      if (!body) return;
      window.clearTimeout(timer.current);
      const { clientX, clientY } = e;
      timer.current = window.setTimeout(() => setTip({ title: title ?? term, body, x: clientX, y: clientY }), 350);
    }, []),
    hide: useCallback(() => {
      window.clearTimeout(timer.current);
      setTip(null);
    }, []),
  };
  return (
    <Ctx.Provider value={api}>
      {children}
      {tip && (
        <div
          className="glossary-tip"
          role="tooltip"
          style={{
            left: Math.min(tip.x + 14, window.innerWidth - 340),
            top: tip.y + 18 + 160 > window.innerHeight ? tip.y - 170 : tip.y + 18,
          }}
        >
          <strong>{tip.title}</strong>
          <p>{tip.body}</p>
        </div>
      )}
    </Ctx.Provider>
  );
}

export const useGlossary = () => useContext(Ctx);

/** Inline term with a dotted underline that explains itself on hover. */
export function Term({ term, children }: { term: string; children?: ReactNode }) {
  const g = useGlossary();
  const has = !!glossaryFor(term);
  return (
    <span
      className={has ? "term" : undefined}
      onMouseEnter={(e) => g.show(term, e)}
      onMouseMove={(e) => g.show(term, e)}
      onMouseLeave={g.hide}
      tabIndex={has ? 0 : undefined}
    >
      {children ?? term}
    </span>
  );
}
